'use strict';

// The default command validates both variants of each bundled project offline.
// Native commands run only in a manually dispatched, ephemeral hosted job.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createNative } = require('../src/native-projects');
const { androidProject } = require('../src/health');

async function temporary(work) {
  const root = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(root, 'mw-ci-'));
  try { return await work(dir); }
  finally {
    const stat = await fs.lstat(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink() || path.dirname(dir) !== root ||
        !/^mw-ci-[\w-]{6}$/.test(path.basename(dir)) || await fs.realpath(dir) !== dir) {
      throw Error('Unexpected temporary output location');
    }
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function generate(root, kind, blank = false) {
  const name = 'ci-' + kind + (blank ? '-blank' : '');
  const project = await createNative(root, name, kind, blank);
  assert.ok((await fs.stat(project.entry)).size > 0);
  assert.equal(path.dirname(project.dir), root);
  if (kind === 'compose') {
    assert.ok(project.hasWrapper && project.applicationId);
    const config = await androidProject(project, kind);
    assert.ok(config.gradle && config.agp && config.api, 'Missing bundled Android version declarations');
  } else if (kind === 'flutter') {
    const test = await fs.readFile(path.join(project.dir, 'test/widget_test.dart'), 'utf8');
    assert.ok(test.includes('package:' + project.packageName + '/main.dart'));
  } else {
    assert.ok(project.bundleId?.startsWith('dev.workbench.'));
    await fs.access(path.join(project.dir, 'Focus.xcodeproj/xcshareddata/xcschemes/Focus.xcscheme'));
  }
  return project;
}

function run(cwd, executable, args, capture = false) {
  const output = execFileSync(executable, args, {
    cwd, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'], encoding: 'utf8',
    timeout: 25 * 60 * 1000, windowsHide: true, maxBuffer: 8 * 1024 * 1024
  });
  return output?.trim();
}

function selectSimulator(devices) {
  const candidates = Object.entries(devices)
    .filter(([runtime]) => Number(runtime.match(/\.iOS-(\d+)/)?.[1]) >= 17)
    .flatMap(([, entries]) => entries)
    .filter(device => device.name.startsWith('iPhone') && device.isAvailable !== false && device.state === 'Shutdown' &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(device.udid));
  const selected = candidates.find(phone => phone.name === 'iPhone 16 Pro') || candidates.at(-1);
  if (!selected) throw Error('Hosted image lacks a shutdown iPhone simulator with iOS 17 or later');
  return selected;
}

async function swiftBuild(project, exec = run) {
  const { dir, bundleId } = project;
  const invoke = (args, capture) => exec(dir, 'xcrun', ['simctl', ...args], capture);
  const selected = selectSimulator(JSON.parse(invoke(['list', 'devices', 'available', '--json'], true)).devices);
  const id = selected.udid;
  if (exec === run) console.log('Simulator · ' + selected.name);
  const derived = path.join(dir, 'DerivedData');
  exec(dir, 'xcodebuild', ['-version']);
  exec(dir, 'xcodebuild', ['-project', 'Focus.xcodeproj', '-scheme', 'Focus', '-destination',
    'platform=iOS Simulator,id=' + id, '-configuration', 'Debug', '-derivedDataPath', derived, 'build']);
  const app = path.join(derived, 'Build/Products/Debug-iphonesimulator/Focus.app');
  assert.ok((await fs.stat(path.join(app, 'Focus'))).size > 0, 'No simulator executable');
  try {
    invoke(['bootstatus', id, '-b']);
    invoke(['install', id, app]);
    const launch = invoke(['launch', id, bundleId], true);
    assert.ok(launch.includes(bundleId) && /:\s*\d+$/.test(launch), 'Simulator launch failed');
    const capture = path.join(dir, 'screen.png');
    invoke(['io', id, 'screenshot', capture]);
    assert.equal((await fs.readFile(capture)).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    if (exec === run) console.log('Simulator launch and screen capture passed');
  } finally { invoke(['shutdown', id]); }
}

async function androidBuild(project, sdk, exec = run) {
  const { dir, kind } = project;
  if (kind === 'compose') {
    exec(dir, './gradlew', ['--no-daemon', ':app:testDebugUnitTest', ':app:assembleDebug']);
    const results = await fs.readdir(path.join(dir, 'app/build/test-results/testDebugUnitTest'));
    assert.ok(results.some(file => file.endsWith('FocusTest.xml')), 'No Compose test report');
  } else {
    const protectedFiles = ['lib/main.dart', 'test/widget_test.dart', 'pubspec.yaml'];
    const snapshot = () => Promise.all(protectedFiles.map(file => fs.readFile(path.join(dir, file), 'utf8')));
    const original = await snapshot();
    exec(dir, 'flutter', ['create', '--platforms=android', '--no-pub', '--project-name=' + project.packageName, '.']);
    assert.deepEqual(await snapshot(), original, 'Flutter scaffold changed sample source');
    exec(dir, 'flutter', ['pub', 'get']);
    exec(dir, 'flutter', ['test', '--no-pub']);
    exec(dir, 'flutter', ['build', 'apk', '--debug', '--no-pub']);
  }
  const apk = path.join(dir, kind === 'compose' ? 'app/build/outputs/apk/debug/app-debug.apk' : 'build/app/outputs/flutter-apk/app-debug.apk');
  const file = await fs.lstat(apk);
  assert.ok(file.isFile() && file.size > 0, 'Missing debug APK');
  const buildTools = path.join(sdk, 'build-tools', kind === 'compose' ? '35.0.0' : '36.0.0');
  exec(dir, path.join(buildTools, 'apksigner'), ['verify', '--verbose', apk]);
  const manifest = exec(dir, path.join(buildTools, 'aapt'), ['dump', 'badging', apk], true);
  assert.match(manifest, /^launchable-activity: name='/m);
  if (project.applicationId) assert.ok(manifest.includes("package: name='" + project.applicationId + "'"));
  if (exec === run) console.log(kind + ' debug APK verified · ' + file.size + ' bytes');
}

async function main(mode = 'verify') {
  if (mode === 'verify') {
    const id = '11111111-1111-1111-1111-111111111111';
    assert.equal(selectSimulator({ 'test.iOS-17-1': [{ name: 'iPhone 16 Pro', isAvailable: true, state: 'Shutdown', udid: id }] }).udid, id);
    assert.throws(() => selectSimulator({ 'test.iOS-16-2': [{ name: 'iPhone 16 Pro', state: 'Shutdown', udid: id }] }));
    await temporary(async root => {
      for (const kind of ['compose', 'flutter', 'swiftui']) {
        await generate(root, kind);
        await generate(root, kind, true);
      }
    });
    console.log('Offline generation passed for six sample and blank projects.');
    return;
  }
  const { GITHUB_ACTIONS, GITHUB_EVENT_NAME, RUNNER_ENVIRONMENT, MW_APPROVED_NATIVE, ANDROID_HOME } = process.env;
  if (GITHUB_ACTIONS !== 'true' || GITHUB_EVENT_NAME !== 'workflow_dispatch' || RUNNER_ENVIRONMENT !== 'github-hosted' ||
      !['compose', 'flutter', 'swiftui'].includes(mode) || mode !== MW_APPROVED_NATIVE) {
    throw Error('Select this native job explicitly in the manual verification workflow.');
  }
  if (mode === 'swiftui' ? process.platform !== 'darwin' : process.platform !== 'linux' || !ANDROID_HOME || !path.isAbsolute(ANDROID_HOME)) {
    throw Error('Unexpected native runner environment');
  }
  await temporary(async root => {
    const project = await generate(root, mode);
    if (mode === 'swiftui') await swiftBuild(project);
    else await androidBuild(project, ANDROID_HOME);
  });
}

module.exports = { main, temporary, generate, selectSimulator, swiftBuild, androidBuild };
if (require.main === module) main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });

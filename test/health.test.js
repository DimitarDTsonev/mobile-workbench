'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkHealth, buildReport, commands, readAndroidVersion, androidProject, atLeast } = require('../src/health');
const { changeProfiles, profilesFor, activeProfile } = require('../src/health-profiles');
const { isolatedOptions, chooseIsolation } = require('../src/health-isolation');
const { setToolPaths, toolEnvironment } = require('../src/runtime');
const en = (english, _) => english;
const bg = (_, bulgarian) => bulgarian;
const root = path.resolve('test-fixtures/health');
const command = id => path.join(root, 'bin', id);
const found = { java: command('javac'), adb: command('adb'), emulator: command('emulator') };
const project = { kind: 'compose', dir: path.resolve(__dirname, '../src/templates/compose') };

function stub(approve = true) {
  const calls = [];
  const vscode = {
    calls, ProgressLocation: { Notification: 1 }, env: {},
    workspace: { isTrusted: true, workspaceFolders: [{ uri: { scheme: 'file', fsPath: project.dir } }] },
    window: {
      async showWarningMessage(title, { modal, detail }, label) {
        assert.ok(modal);
        calls.push({ title, detail });
        return approve ? label : undefined;
      },
      showInputBox: () => 'JDK 17',
      showQuickPick: items => items[0],
      async withProgress(_, callback) {
        return callback({ report() {} }, { onCancellationRequested() { return { dispose() {} }; } });
      }
    }
  };
  return vscode;
}

test('reads wrapper and plugin versions without evaluating any project code', async () => {
  const template = await androidProject(project, 'compose');
  assert.deepEqual(template, { agp: '8.11.1', gradle: '8.13', api: '36', buildTools: undefined });
  const groovy = readAndroidVersion({
    wrapper: 'distributionUrl=https\\://example.invalid/gradle-8.11.1-all.zip',
    scripts: ['// agp = "0.1"\nid "com.android.application" version "8.9.4"', 'compileSdkVersion 35\nbuildToolsVersion "35.0.0"']
  });
  assert.deepEqual(groovy, { agp: '8.9.4', gradle: '8.11.1', api: '35', buildTools: '35.0.0' });
  assert.equal(atLeast('8.8', '8.10.2'), false);
  assert.equal(atLeast('8.11', '8.11.1'), false);
  assert.equal(atLeast('8.13', '8.13.0'), true);
});

test('cancellation and untrusted or remote workspaces never invoke compilers', async () => {
  for (const reason of ['cancel', 'trust', 'remote']) {
    const vscode = stub(reason !== 'cancel');
    if (reason === 'trust') vscode.workspace.isTrusted = false;
    if (reason === 'remote') vscode.env.remoteName = 'wsl';
    const result = await checkHealth(vscode, { found }, 'compose', project, {}, en, () => assert.fail('Unexpected probe'));
    assert.equal(result, undefined);
    assert.equal(vscode.calls.length, reason === 'cancel' ? 1 : 0);
  }
  assert.equal(commands({ found: { java: 'malicious' } }, 'compose').length, 0);
});

test('reports incompatible JDK, missing SDK and acceleration from approved commands, without exposing raw output', async () => {
  const vscode = stub();
  const probes = [];
  const result = await checkHealth(vscode, { found }, 'compose', project, {}, en, async step => {
    probes.push(step);
    return { java: 'javac 24.0.1', adb: 'Android Debug Bridge version 1.0.41\nVersion 36.0.0\nconfidential-path',
      acceleration: 'accel:\n0\nHypervisor.Framework OS X Version 13.2\naccel' }[step.id];
  });
  assert.deepEqual(probes.map(p => p.args), [['-version'], ['version'], ['-accel-check']]);
  assert.match(vscode.calls[0].detail, /emulator -accel-check/);
  const get = label => result.rows.find(r => r.label === label);
  assert.match(get('JDK').detail, /8\.14/);
  assert.deepEqual(get('JDK').fix, { path: 'jdk' });
  assert.equal(get('Acceleration').level, 'ok');
  assert.equal(get('ADB').value, '36.0.0');
  assert.equal(get('Android SDK').level, 'issue');
  assert.equal(JSON.stringify(result).includes('confidential-path'), false);
  assert.ok(result.cpu && Number(result.ram) > 0);
});

test('minimum wrapper, disk and unknown versions are explicit with no false license success', async () => {
  const rows = await buildReport({ host: { found: { ...found, androidSdk: root } }, kind: 'compose', results: { java: 'javac 17' },
    android: { gradle: '8.12', agp: '8.11.1', api: '36' }, disk: async () => 1.2, t: en });
  assert.equal(rows.find(r => r.label === 'AGP · Gradle').level, 'issue');
  assert.equal(rows.find(r => r.label === 'Free space').level, 'note');
  assert.equal(rows.find(r => r.label === 'SDK licenses').level, 'note');
  assert.deepEqual(rows.find(r => r.label === 'SDK licenses').fix, { ids: ['licenses'] });
  const swift = await buildReport({ host: { platform: 'linux', found: {} }, kind: 'swiftui', results: {}, disk: async () => 30, t: bg });
  assert.equal(swift[0].value, 'Локален преглед');
  assert.equal(swift[0].fix.tab, 'devices');
  assert.ok(swift.every(r => r.level !== 'issue'));
});

test('Flutter checks the app NDK pin without imposing sample versions on other projects or SDKs', async t => {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'workbench-ndk-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const app = path.join(dir, 'android/app');
  const sdk = path.join(dir, 'sdk');
  const file = path.join(app, 'build.gradle.kts');
  await fs.mkdir(app, { recursive: true });
  const check = async (declaration, version = '3.50.4') => {
    const active = declaration && { dir, kind: 'flutter' };
    if (active) await fs.writeFile(file, 'android {\n  ' + declaration + '\n}');
    const android = await androidProject(active, 'flutter');
    const rows = await buildReport({ host: { platform: 'linux', arch: 'x64', found: { androidSdk: sdk } }, kind: 'flutter',
      project: active, results: { flutter: 'Flutter ' + version + ' • stable' }, android, disk: async () => 40, t: en });
    return rows.find(row => row.label.startsWith('Android NDK'));
  };
  for (const script of [undefined, 'ndkVersion = flutter.ndkVersion // standard']) {
    const row = await check(script);
    assert.equal(row.label, 'Android NDK 28.2.13676358');
    assert.deepEqual(row.fix, { ids: ['ndk'] });
    assert.equal(row.level, 'note');
  }
  for (const script of ['compileSdk = 36', 'ndkVersion = libs.versions.ndk.get()', 'ndkVersion = "../etc"',
    '/*\nndkVersion = "28.2.13676358"\n*/', 'ndkVersion = "27.0.1"\nndkVersion = "28.0.1"']) {
    const row = await check(script);
    assert.equal(row.label, 'Android NDK');
    assert.equal(row.fix, undefined);
  }
  assert.equal((await check('ndkVersion = flutter.ndkVersion', '3.29.2')).fix, undefined);
  const other = await check("ndkVersion '27.0.12077973'");
  assert.equal(other.label, 'Android NDK 27.0.12077973');
  assert.deepEqual(other.fix, { path: 'androidSdk' });
  const folder = path.join(sdk, 'ndk/27.0.12077973');
  const clang = path.join(folder, 'toolchains/llvm/prebuilt/linux-x86_64/bin/clang');
  await fs.mkdir(path.dirname(clang), { recursive: true });
  await fs.writeFile(clang, 'fake');
  assert.equal((await check('ndkVersion = "27.0.12077973"')).value, 'Missing');
  await fs.writeFile(path.join(folder, 'source.properties'), 'Pkg.Revision = 27.0.12077973\n');
  const installed = await check('ndkVersion = "27.0.12077973"');
  assert.equal(installed.level, 'ok');
  assert.equal(installed.fix, undefined);
});

test('profiles require approval, ignore unrecognized paths and reject stale SDKs atomically', async () => {
  const saved = new Map();
  const state = { get: key => saved.get(key), update: (key, value) => saved.set(key, value) };
  const options = { state, kind: 'compose', host: { locations: { jdk: root } },
    plan: { paths: [{ id: 'jdk', title: 'JDK' }, { id: 'androidSdk', title: 'Android SDK' }] },
    overrides: { androidSdk: root, swift: root }, valid: path.isAbsolute, verify: async () => true, t: en };
  await changeProfiles({ ...options, vscode: stub(false), mode: 'save' });
  assert.equal(saved.size, 0);
  await changeProfiles({ ...options, vscode: stub(), mode: 'save' });
  const { key, profiles } = profilesFor(state, 'compose', options.plan.paths, path.isAbsolute);
  assert.equal(profiles.length, 1);
  saved.get(key).push({ name: 'Unknown', folders: { remote: root } });
  assert.equal(profilesFor(state, 'compose', options.plan.paths, path.isAbsolute).profiles.length, 1);
  await assert.rejects(changeProfiles({ ...options, mode: 'apply', vscode: stub(), verify: async () => false }), /SDK missing/);
  assert.equal(await changeProfiles({ ...options, mode: 'apply', vscode: stub(false) }), undefined);
  const applied = await changeProfiles({ ...options, mode: 'apply', vscode: stub() });
  assert.deepEqual(applied, { jdk: root, swift: root });
  assert.equal(activeProfile(profiles, options.plan.paths, applied), 'JDK 17');
  assert.deepEqual(await changeProfiles({ ...options, mode: 'reset', vscode: stub() }), { swift: root });
  await changeProfiles({ ...options, mode: 'remove', vscode: stub() });
  assert.equal(saved.get(key).length, 0);
});

test('temporary isolated SDKs require trusted ordinary folders and approved cache destinations, all reversible', async t => {
  const workspace = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'workbench-isolated-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  t.after(() => setToolPaths());
  const base = path.join(workspace, '.work/sdk');
  const app = stub();
  app.workspace.workspaceFolders = [{ uri: { fsPath: workspace, scheme: 'file' } }];
  for (const folder of ['jdk/bin', 'gradle', 'pub', 'user/.android', 'tmp']) await fs.mkdir(path.join(base, folder), { recursive: true });
  const executable = path.join(base, 'jdk/bin/javac.exe');
  await fs.writeFile(executable, 'test only');
  const deny = stub(false);
  deny.workspace = app.workspace;
  assert.equal(await chooseIsolation(deny, path.isAbsolute, en, 'win32'), undefined);
  assert.match(deny.calls[0].detail, /javac\.exe/);
  const isolated = await chooseIsolation(app, path.isAbsolute, en, 'win32');
  assert.equal(isolated.folders.jdk, path.join(base, 'jdk'));
  assert.deepEqual(isolated.caches, ['gradle', 'pub', 'user/.android', 'tmp']);
  setToolPaths(isolated.folders, isolated);
  if (process.platform === 'win32') {
    const env = toolEnvironment({ java: executable });
    assert.equal(env.GRADLE_USER_HOME, path.join(base, 'gradle'));
    assert.equal(env.ANDROID_USER_HOME, path.join(base, 'user', '.android'));
    assert.equal(env.PUB_CACHE, path.join(base, 'pub'));
    assert.equal(env.TEMP, path.join(base, 'tmp'));
    assert.match(env.PATH, /System32/i);
  }
  setToolPaths();
  assert.equal(toolEnvironment({}).GRADLE_USER_HOME, undefined);
  await fs.link(executable, path.join(base, 'extra.exe'));
  assert.deepEqual(await isolatedOptions(app, path.isAbsolute, 'win32'), []);
  assert.deepEqual(await isolatedOptions(app, path.isAbsolute, 'darwin'), []);
});

test('a project and SDK on a different drive still warn about a full Windows user profile volume', async () => {
  const other = path.win32.parse(os.homedir()).root.toLowerCase().startsWith('d') ? 'E:/' : 'D:/';
  const rows = await buildReport({ host: { platform:'win32', found:{} }, project:{dir:other + 'project'},
    kind:'swiftui', t:en, results:{}, disk:async dir => dir === os.homedir() ? 0.3 : 125 });
  assert.equal(rows.find(r => r.label === 'Free space').level, 'ok');
  assert.equal(rows.find(r => r.label === 'Free space · user profile').level, 'note');
});

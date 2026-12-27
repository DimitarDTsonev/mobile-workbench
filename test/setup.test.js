'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { buildPlans } = require('../src/setup-plans');

const setupFile = require.resolve('../src/setup');
const source = readFileSync(setupFile, 'utf8');
const local = createRequire(setupFile);
const tools = [{ key: 'jdk', installed: true }, { key: 'codex', installed: true }];
const root = path.resolve('test-fixtures', 'local user');
const at = (...parts) => path.join(root, ...parts);

function fixture(options = {}) {
  const { deny, remote, trust = true, platform = 'win32' } = options;
  const sdk = at('Android/Sdk');
  const files = new Set([at('Microsoft/WindowsApps/winget.exe')]);
  const folders = new Map(), created = [];
  const fakeFs = {
    async stat(name) { return { isFile: () => files.has(name) }; },
    async lstat(name) {
      if (!files.has(name) && !folders.has(name)) throw Object.assign(Error(name), { code: 'ENOENT' });
      return { isDirectory: () => folders.has(name), isFile: () => files.has(name) };
    },
    async mkdir(name, settings) {
      created.push({ name, ...settings });
      assert.equal(folders.has(name), false);
      folders.set(name, []);
    },
    async realpath(name) { return name; },
    async unlink(name) { files.delete(name); },
    async rmdir(name) { folders.delete(name); },
    async readdir(dir) { return folders.get(dir) || []; }
  };
  const prompts = [], tasks = [], links = [], extensions = [], saved = [], errors = [], selectors = [];
  const ended = new Set(), finished = new Set();
  function subscribe(collection, listener) {
    collection.add(listener);
    return { dispose() { collection.delete(listener); } };
  }
  let paths = {}, refreshes = 0;
  const sdkFiles = { androidSdk: sdk, java: at('local JDK/bin/javac') };
  const runtime = {
    locate: async () => ({ ...sdkFiles }),
    setToolPaths: value => { paths = { ...value }; },
    toolEnvironment: () => ({ ANDROID_HOME: sdk })
  };
  const vscode = {
    workspace: { isTrusted: trust },
    env: { remoteName: remote, openExternal: uri => links.push(uri) },
    Uri: { file: fsPath => ({ fsPath, scheme: 'file' }), parse: link => link },
    window: {
      showWarningMessage(title, { modal, detail }, label) {
        assert.equal(modal, true);
        prompts.push({ title, detail });
        return deny ? undefined : label;
      },
      showInformationMessage() {},
      showErrorMessage: message => errors.push(message),
      showOpenDialog() { return selectors.length ? [vscode.Uri.file(selectors.shift())] : undefined; },
      showQuickPick: items => items[1]
    },
    TaskScope: { Workspace: 2 },
    TaskRevealKind: { Always: 1 },
    Task: class {
      constructor(definition, scope, name, source, execution) {
        Object.assign(this, { definition, execution });
      }
    },
    ProcessExecution: class {
      constructor(file, args, settings) { Object.assign(this, { file, args, settings }); }
    },
    tasks: {
      onDidEndTask: listener => subscribe(ended, listener),
      onDidEndTaskProcess: listener => subscribe(finished, listener),
      executeTask(task) {
        const execution = { task };
        tasks.push(execution);
        return execution;
      }
    }
  };
  const scope = {
    process: { env: { LOCALAPPDATA: root, SystemRoot: root, PATH: at('bin') }, platform, arch: options.arch || 'x64' },
    __dirname: path.dirname(setupFile), module: {}, require(id) {
      if (id === 'vscode') return vscode;
      if (id === './runtime') return runtime;
      if (id === 'node:fs/promises') return fakeFs;
      if (id === 'node:os') return { homedir: () => root, tmpdir: () => at('tmp') };
      return local(id);
    }
  };
  vm.runInNewContext(source, scope, { filename: setupFile });
  const api = scope.module.exports;
  api.initSetup({ globalState: { get: () => options.existing, update: (key, value) => saved.push({ ...value }) } });
  return {
    ...api, sdk, files, folders, created, prompts, tasks, extensions, links, saved, errors, selectors, sdkFiles,
    selected: () => paths,
    pending: () => ended.size + finished.size,
    refreshes: () => refreshes,
    send: (key, lang = 'en') => api.runSetup(key, tools, lang, id => extensions.push(id), () => { refreshes++; }),
    async finish(exitCode, execution = tasks.at(-1)) {
      for (const listener of [...finished]) listener({ execution, exitCode });
      for (const listener of [...ended]) listener({ execution });
      await new Promise(resolve => setImmediate(resolve));
    }
  };
}

test('setup discovery only returns localized view data and never suggests AI by default', async () => {
  const f = fixture();
  const plans = await f.setupPlans(tools, 'en');
  assert.deepEqual(Object.keys(plans), ['swiftui', 'compose', 'flutter', 'expo']);
  for (const { items, note } of Object.values(plans)) {
    assert.ok(note);
    assert.equal(new Set(items.map(item => item.id)).size, items.length);
    assert.ok(items.every(item => !item.op && item.action && item.detail && item.title && item.group));
    assert.equal(items.filter(item => item.id === 'codex' || item.id === 'claude').length, 2);
    assert.ok(items.every(item => !(item.recommended && (item.ready || ['codex', 'claude'].includes(item.id)))));
  }
  assert.match(plans.swiftui.note, /Only macOS/);
  assert.deepEqual(plans.swiftui.items.filter(item => item.recommended).map(item => item.id), ['swift']);
  assert.match((await f.setupPlans(tools, 'bg')).swiftui.note, /Само macOS/);
  assert.equal(f.tasks.length + f.prompts.length + f.extensions.length + f.links.length + f.saved.length, 0);
});

test('reject unknown or duplicate IDs, untrusted sessions, denial and unexpected webview input', async () => {
  for (const options of [{ deny: true }, { remote: 'ssh-remote' }, { trust: false }]) {
    const f = fixture(options);
    await f.send({ kind: '__proto__', ids: ['cli'] });
    await f.send({ kind: 'compose', ids: ['cli', 'cli'] });
    await f.send({ kind: 'compose', ids: ['cli', 'run --yes'] });
    await f.send({ kind: 'compose', ids: [['cli']] });
    await f.send({ kind: 'swiftui', ids: ['cli'] });
    await f.send({ kind: 'swiftui', path: '__proto__' });
    assert.equal(f.prompts.length, 0);
    await f.send({ kind: 'compose', ids: ['kotlin', 'cli', 'avd', 'codex'] });
    assert.equal(f.prompts.length, options.deny ? 1 : 0);
    assert.equal(f.tasks.length + f.extensions.length + f.links.length + f.saved.length + f.pending(), 0);
  }
});

test('WinGet receives explicit package IDs from the host, with optional AI separate', async () => {
  const f = fixture();
  await f.send({ kind: 'compose', ids: ['cli', 'codex'], file: 'arbitrary.exe', args: ['--yes'] });
  assert.match(f.prompts[0].detail, /Google.AndroidCLI/);
  assert.match(f.prompts[0].detail, /charges/);
  assert.deepEqual(f.extensions, ['codex']);
  assert.deepEqual([...f.tasks[0].task.execution.args], ['install', '--id', 'Google.AndroidCLI', '--exact', '--source', 'winget']);
  assert.equal(f.isSettingUp(), true);
  await assert.rejects(f.send({ kind: 'expo', ids: ['node'] }), /current setup/);
  await f.finish(0);
  assert.equal(f.isSettingUp(), false);
  assert.equal(f.refreshes(), 1);
});

test('Android Studio batch arguments are data, SDK installs run before AVD creation and no license is auto-accepted', async () => {
  const f = fixture();
  const bin = at('Android/Sdk/cmdline-tools/12.0/bin');
  f.folders.set(at('Android/Sdk/cmdline-tools'), ['12.0']);
  f.files.add(path.join(bin, 'sdkmanager.bat')).add(path.join(bin, 'avdmanager.bat'));
  await f.send({ kind: 'compose', ids: ['avd', 'api36', 'build35', 'image', 'emulator'] });
  assert.equal(f.tasks.length, 1);
  const pkg = f.tasks[0].task.execution;
  assert.equal(pkg.settings.env.MW_FILE, path.join(bin, 'sdkmanager.bat'));
  assert.equal(pkg.settings.env.MW_ARGS,
    '--install platforms;android-36 build-tools;35.0.0 emulator system-images;android-36;google_apis;x86_64');
  assert.equal(pkg.settings.env.ANDROID_HOME, f.sdk);
  assert.equal(pkg.args.join(' ').includes(f.sdk), false);
  assert.doesNotMatch(f.prompts[0].detail, /--force|--accept|--licenses/);
  await f.finish(0, { task: { definition: { id: 'another-task' } } });
  assert.equal(f.tasks.length, 1);
  for (const installed of ['platforms/android-36/android.jar', 'build-tools/35.0.0/aapt2.exe',
    'system-images/android-36/google_apis/x86_64/system.img']) f.files.add(path.join(f.sdk, installed));
  f.sdkFiles.emulator = path.join(f.sdk, 'emulator/emulator.exe');
  await f.finish(0);
  assert.equal(f.tasks[1].task.execution.settings.env.MW_ARGS,
    'create avd -n Workbench_API_36 -k system-images;android-36;google_apis;x86_64');
  await f.finish(0);
  assert.equal(f.pending(), 0);
  assert.equal(f.errors.length, 0);
});

test('Android CLI uses the selected SDK path, discloses image downloads and stops on nonzero exit', async () => {
  const f = fixture();
  f.files.add(at('bin/android.exe'));
  await f.send({ kind: 'compose', ids: ['api36', 'adb', 'avd'] });
  assert.match(f.prompts[0].detail, /own system image/);
  assert.deepEqual([...f.tasks[0].task.execution.args], [
    '--no-metrics', '--sdk=' + f.sdk, 'sdk', 'install', 'platforms/android-36', 'platform-tools'
  ]);
  await f.finish(1);
  assert.equal(f.pending(), 0);
  assert.equal(f.tasks.length, 1);
  assert.equal(f.refreshes(), 1);
  assert.match(f.errors[0], /stopped/);
});

test('SDK folder selection requires local folder, detection and confirmation, with a reversible reset', async () => {
  const f = fixture();
  const req = { kind: 'compose', path: 'jdk', value: 'webview' };
  const dir = at('other JDK');
  f.selectors.push(dir, dir);
  await assert.rejects(f.send(req), /javac/);
  f.files.add(path.join(dir, 'bin/javac.exe'));
  await f.send(req);
  assert.deepEqual(f.selected(), { jdk: dir });
  await f.send(req);
  assert.deepEqual(f.selected(), {});
  const canceled = fixture({ deny: true });
  canceled.files.add(path.join(dir, 'bin/javac.exe'));
  canceled.selectors.push(dir);
  await canceled.send(req);
  assert.equal(canceled.saved.length, 0);
  assert.deepEqual(fixture({ existing: { swift: 'relative', studio: at('Studio'), unknown: root } }).selected(), { studio: at('Studio') });
});

test('Flutter clones only to a new directory and persists the path only on task success', async () => {
  const f = fixture({ platform: 'linux' });
  const parent = at('dev');
  const target = path.join(parent, 'flutter');
  f.files.add(at('bin/git')).add(target);
  f.selectors.push(parent, parent);
  const req = { kind: 'flutter', ids: ['flutterSDK'] };
  await assert.rejects(f.send(req), /Destination exists/);
  f.files.delete(target);
  await f.send(req);
  assert.equal(f.saved.length, 0);
  assert.deepEqual([...f.tasks[0].task.execution.args], ['clone', '--branch', 'stable', 'https://github.com/flutter/flutter.git', target]);
  f.files.add(path.join(target, 'bin/flutter'));
  await f.finish(0);
  assert.deepEqual(f.selected(), { flutter: target });
});

test('macOS uses xcodebuild for simulator support and offers arm64 Android images', async () => {
  const f = fixture({ platform: 'darwin', arch: 'arm64' });
  f.sdkFiles.xcode = at('Xcode.app/Contents/Developer/usr/bin/xcodebuild');
  f.files.add(at('bin/android'));
  const plans = await f.setupPlans(tools, 'en');
  assert.ok(plans.compose.items.find(item => item.title.includes('arm64-v8a')));
  assert.equal(plans.swiftui.paths.find(item => item.id === 'xcode').value, at('Xcode.app'));
  await f.send({ kind: 'swiftui', ids: ['simulator'] });
  assert.deepEqual([...f.tasks[0].task.execution.args], ['-downloadPlatform', 'iOS']);
  await f.finish(0);
});

test('Linux falls back to official guides when local package managers are missing', () => {
  const plans = buildPlans({ platform: 'linux', locations: {}, found: {} }, [], 'en');
  const item = id => plans.compose.items.find(entry => entry.id === id);
  assert.match(item('cli').op.url, /^https:\/\/developer\.android\.com/);
  assert.match(item('jdk').op.url, /^https:\/\/learn\.microsoft\.com/);
  assert.equal(plans.swiftui.items.some(entry => entry.id === 'cpp' || entry.id === 'simulator'), false);
});

test('Swift CLI demo compiles only the bundled source and starts the binary after success', async () => {
  const f = fixture();
  f.sdkFiles.swift = at('swift/bin/swift.exe');
  f.files.add(at('swift/bin/swiftc.exe'));
  await f.send({ kind: 'swiftui', ids: ['swiftDemo'], source: 'other.swift' }, 'bg');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.created.length, 1);
  const { name: cwd, mode } = f.created[0];
  assert.equal(mode, 0o700);
  assert.equal(path.dirname(cwd), at('tmp'));
  assert.match(path.basename(cwd), /^mobile-workbench-swift-/);
  const demo = path.join(path.dirname(setupFile), 'FocusDemo.swift');
  const executable = path.join(cwd, 'FocusDemo.exe');
  const compiler = f.tasks[0].task.execution;
  assert.equal(compiler.file, at('swift/bin/swiftc.exe'));
  assert.deepEqual([...compiler.args], [demo, '-o', executable]);
  assert.equal(compiler.settings.cwd, cwd);
  assert.ok(f.prompts[0].detail.includes(demo) && f.prompts[0].detail.includes(executable));
  assert.match(f.prompts[0].detail, /конзолен/);
  f.files.add(executable);
  await f.finish(0);
  assert.equal(f.tasks[1].task.execution.file, executable);
  assert.deepEqual([...f.tasks[1].task.execution.args], ['bg']);
  await f.finish(0);
  assert.equal(f.folders.has(cwd) || f.files.has(executable), false);
  assert.equal(f.errors.length + f.pending(), 0);
});

test('Declining the Swift CLI test creates nothing and a compiler failure never executes the output', async () => {
  for (const deny of [true, false]) {
    const f = fixture({ deny, platform: 'linux' });
    f.sdkFiles.swift = at('swift/bin/swift');
    f.files.add(at('swift/bin/swiftc'));
    await f.send({ kind: 'swiftui', ids: ['swiftDemo'] });
    await new Promise(resolve => setImmediate(resolve));
    if (deny) {
      assert.equal(f.tasks.length + f.created.length, 0);
      continue;
    }
    await f.finish(1);
    assert.equal(f.tasks.length, 1);
    assert.equal(f.folders.size + f.pending(), 0);
    assert.equal(f.errors.length, 1);
  }
});

test('prefer the bundled Android CLI and stop on missing package output even after a zero exit', async () => {
  const f = fixture();
  const bin = at('Android/Sdk/cmdline-tools/latest/bin');
  f.files.add(path.join(bin, 'android.exe')).add(path.join(bin, 'sdkmanager.bat')).add(path.join(bin, 'avdmanager.bat'));
  await f.send({ kind: 'compose', ids: ['api36', 'build35', 'avd'] });
  const task = f.tasks[0].task.execution;
  assert.equal(task.file, path.join(bin, 'android.exe'));
  assert.deepEqual([...task.args], ['--no-metrics', '--sdk=' + f.sdk, 'sdk', 'install', 'platforms/android-36', 'build-tools/35.0.0']);
  f.files.add(path.join(f.sdk, 'platforms/android-36/android.jar'));
  await f.finish(0);
  assert.equal(f.tasks.length, 1);
  assert.match(f.errors[0], /SDK check failed/);
  assert.match(f.errors[0], /build-tools\/35\.0\.0/);
  assert.doesNotMatch(f.errors[0], /android-36/);
  assert.equal(f.refreshes(), 1);
});

test('Flutter NDK is opt-in and verified with host Clang on Windows, Linux and macOS', async () => {
  for (const [platform, arch, tag] of [['win32', 'x64', 'windows-x86_64'], ['linux', 'x64', 'linux-x86_64'], ['darwin', 'arm64', 'darwin-x86_64']]) {
    const f = fixture({ platform, arch });
    const exe = platform === 'win32' ? '.exe' : '';
    const bin = path.join(f.sdk, 'cmdline-tools/latest/bin');
    const cli = path.join(bin, 'android' + exe);
    f.files.add(cli).add(path.join(bin, platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager'));
    const plans = await f.setupPlans(tools, 'en');
    const ndk = plans.flutter.items.find(item => item.id === 'ndk');
    assert.equal(ndk.recommended || ndk.ready, false);
    assert.equal(ndk.action, 'Install');
    assert.equal(plans.compose.items.some(item => item.id === 'ndk'), false);
    await f.send({ kind: 'flutter', ids: ['ndk', 'build36'], args: ['ndk/other'] });
    assert.match(f.prompts[0].detail, /several GB/);
    assert.doesNotMatch(f.prompts[0].detail, /--force|--accept|--licenses|other/);
    const task = f.tasks[0].task.execution;
    assert.equal(task.file, cli);
    assert.deepEqual([...task.args], ['--no-metrics', '--sdk=' + f.sdk, 'sdk', 'install', 'build-tools/36.0.0', 'ndk/28.2.13676358']);
    f.files.add(path.join(f.sdk, 'ndk/28.2.13676358/source.properties'));
    f.files.add(path.join(f.sdk, 'build-tools/36.0.0/aapt2' + exe));
    await f.finish(0);
    assert.match(f.errors[0], /ndk\/28\.2\.13676358/);
    assert.doesNotMatch(f.errors[0], /build-tools/);
    await f.send({ kind: 'flutter', ids: ['ndk'] }, 'bg');
    assert.match(f.prompts[1].detail, /няколко GB/);
    f.files.add(path.join(f.sdk, 'ndk/28.2.13676358/toolchains/llvm/prebuilt', tag, 'bin/clang' + exe));
    await f.finish(0);
    assert.equal(f.errors.length, 1);
    assert.equal((await f.setupPlans(tools, 'bg')).flutter.items.find(item => item.id === 'ndk').ready, true);
  }
});

test('Flutter NDK legacy installer requires review and unsupported hosts get a guide', async () => {
  for (const platform of ['win32', 'linux', 'darwin']) {
    const f = fixture({ platform });
    f.files.add(path.join(f.sdk, 'cmdline-tools/latest/bin', platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager'));
    await f.send({ kind: 'flutter', ids: ['ndk'] });
    const task = f.tasks[0].task.execution;
    if (platform === 'win32') assert.equal(task.settings.env.MW_ARGS, '--install ndk;28.2.13676358');
    else assert.deepEqual([...task.args], ['--install', 'ndk;28.2.13676358']);
    await f.finish(1);
  }
  const denied = fixture({ deny: true });
  denied.files.add(at('bin/android.exe'));
  await denied.send({ kind: 'flutter', ids: ['ndk'] });
  assert.equal(denied.prompts.length, 1);
  assert.equal(denied.tasks.length + denied.links.length, 0);
  const arm = fixture({ platform: 'linux', arch: 'arm64' });
  arm.files.add(at('bin/android'));
  await arm.send({ kind: 'flutter', ids: ['ndk'] });
  assert.equal(arm.tasks.length, 0);
  assert.deepEqual(arm.links, ['https://developer.android.com/studio/projects/install-ndk']);
});

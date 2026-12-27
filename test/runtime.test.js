'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createRequire } = require('node:module');

// Keep host SDKs, phones and processes out of these tests. The fake task host
// records the real process/argument boundaries and emits controlled exit codes.
async function fixture(t, options = {}) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-runtime-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'my app & files');
  await fs.mkdir(dir);
  const env = {
    PATH: '', SystemRoot: tmp, LOCALAPPDATA: tmp, ProgramFiles: tmp,
    ANDROID_HOME: path.join(tmp, 'android'), FLUTTER_ROOT: path.join(tmp, 'flutter'),
    GRADLE_HOME: path.join(tmp, 'gradle'), DEVELOPER_DIR: path.join(tmp, 'xcode')
  };
  async function file(full, text = '') {
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, text);
  }
  const emulator = path.join(env.ANDROID_HOME, 'emulator/emulator.exe');
  const adb = path.join(env.ANDROID_HOME, 'platform-tools/adb.exe');
  await file(emulator);
  await file(adb);
  await file(path.join(env.FLUTTER_ROOT, 'bin/flutter.bat'));
  await file(path.join(env.GRADLE_HOME, 'bin/gradle.bat'));
  await file(path.join(env.DEVELOPER_DIR, 'usr/bin/xcodebuild'));
  const tasks = [], prompts = [], probes = [], listeners = new Set(), end = new Set();
  function subscribe(collection, listener) {
    collection.add(listener);
    return { dispose() { collection.delete(listener); } };
  }
  const vscode = {
    workspace: {
      isTrusted: options.trust !== false,
      getWorkspaceFolder: () => ({ uri: { scheme: 'file', fsPath: tmp } })
    },
    Uri: { file: name => ({ fsPath: name }) },
    window: {
      showWarningMessage(question, prompt, button) {
        prompts.push(prompt.detail);
        assert.equal(prompt.modal, true);
        return options.deny ? undefined : button;
      },
      showInputBox: field => field.value,
      showQuickPick: items => options.cancel ? undefined : items[0],
      showErrorMessage: message => assert.fail(message)
    },
    Task: class {
      constructor(definition, scope, name, source, execution) {
        Object.assign(this, { definition, scope, name, source, execution });
      }
    },
    ProcessExecution: class {
      constructor(file, args, settings) {
        Object.assign(this, { file, args, settings });
      }
    },
    tasks: {
      executeTask(task) {
        tasks.push(task.execution);
        return task.execution;
      },
      onDidEndTaskProcess: listener => subscribe(listeners, listener),
      onDidEndTask: listener => subscribe(end, listener)
    }
  };
  const child = {
    execFile(file, args, config, done) {
      probes.push({ file, args, config });
      done(null, { stdout: options.output || '' });
    }
  };
  const entry = require.resolve('../src/runtime');
  const local = createRequire(entry);
  const scope = {
    module: {}, process: { env, platform: options.platform || 'win32' },
    require: id => id === 'vscode' ? vscode : id === 'node:child_process' ? child :
      id === 'node:fs/promises' && options.files ? options.files : local(id)
  };
  vm.runInNewContext(await fs.readFile(entry, 'utf8'), scope, { filename: entry });
  const project = { dir, kind: 'compose', applicationId: 'dev.workbench.app' };
  return {
    ...scope.module.exports, dir, project, env, adb, emulator, tasks, prompts, probes, file,
    async finish(exitCode, execution = tasks.at(-1)) {
      const previous = tasks.length;
      for (const listener of [...listeners]) listener({ execution, exitCode });
      for (const listener of [...end]) listener({ execution });
      if (exitCode === 0 && execution === tasks.at(-1)) {
        for (let i = 0; i < 50 && tasks.length === previous; i++) {
          await new Promise(resolve => setTimeout(resolve, 5));
        }
      }
    },
    pending: () => listeners.size + end.size
  };
}

test('discovery and adb resolution use files without executing SDKs', async t => {
  const f = await fixture(t);
  const runtime = await f.detectRuntime();
  assert.equal(runtime.platform, 'win32');
  for (const key of ['androidSdk', 'adb', 'emulator', 'gradle', 'flutter']) assert.equal(runtime[key], true);
  assert.equal(runtime.xcode, false);
  assert.equal(await f.adbPath(), f.adb);
  assert.equal(f.tasks.length + f.probes.length + f.prompts.length, 0);
});

test('unknown, untrusted, outside, and canceled actions never execute a command', async t => {
  const f = await fixture(t, { deny: true });
  await f.nativeAction(f.project, 'constructor');
  await f.nativeAction(f.project, 'run & dir');
  await f.nativeAction({ ...f.project, kind: '__proto__' }, 'run');
  assert.equal(f.prompts.length, 0);
  await f.nativeAction(f.project, 'emulator');
  await f.nativeAction(f.project, 'build');
  await assert.rejects(f.nativeAction({ ...f.project, dir: os.tmpdir() }, 'build'), /trusted/);
  assert.equal(f.prompts.length, 2);
  assert.equal(f.tasks.length + f.probes.length, 0);
  const untrusted = await fixture(t, { trust: false });
  await assert.rejects(untrusted.nativeAction(untrusted.project, 'devices'), /trusted/);
  assert.equal(untrusted.prompts.length, 0);
});

test('Android emulator only launches an AVD listed by the SDK', async t => {
  const f = await fixture(t, { output: 'Bad & cmd\r\n--bad\r\nPixel_8_API_36\r\n' });
  await f.nativeAction(f.project, 'emulator');
  assert.equal(f.probes[0].file, f.emulator);
  assert.equal(f.probes[0].args[0], '-list-avds');
  assert.equal(f.tasks[0].file, f.emulator);
  assert.deepEqual([...f.tasks[0].args], ['-avd', 'Pixel_8_API_36']);
  const empty = await fixture(t);
  await assert.rejects(empty.nativeAction(empty.project, 'emulator'), /Device Manager/);
  assert.equal(empty.tasks.length, 0);
});

test('Compose prefers project wrapper, keeps paths out of shell code and stops on build failure', async t => {
  const f = await fixture(t, { output: 'emulator-5554 device product:generic\n' });
  const wrapper = path.join(f.dir, 'gradlew.bat');
  await f.file(wrapper);
  await f.nativeAction(f.project, 'run');
  assert.equal(f.tasks.length, 1);
  assert.equal(f.tasks[0].settings.cwd, f.dir);
  assert.equal(f.tasks[0].args.join(' ').includes(f.dir), false);
  assert.equal(f.tasks[0].settings.env.MW_FILE, wrapper);
  assert.equal(f.tasks[0].settings.env.MW_ARGS, ':app:assembleDebug');
  await f.finish(1);
  assert.equal(f.tasks.length, 1);
  assert.equal(f.pending(), 0);
});

test('Compose installs and launches only on the chosen authorized Android device', async t => {
  const f = await fixture(t, { output: 'List of devices attached\nabc unauthorized\nbad offline\nemulator-5554 device product:sdk\n' });
  await f.nativeAction(f.project, 'run');
  await f.finish(0, { unrelated: true });
  assert.equal(f.tasks.length, 1);
  await f.finish(0);
  assert.equal(f.tasks[1].file, f.adb);
  assert.deepEqual([...f.tasks[1].args.slice(0, 4)], ['-s', 'emulator-5554', 'install', '-r']);
  await f.finish(0);
  assert.deepEqual([...f.tasks[2].args.slice(0, 5)], ['-s', 'emulator-5554', 'shell', 'am', 'start']);
  assert.equal(f.tasks[2].args.at(-1), f.project.applicationId);
  assert.equal(f.pending(), 0);
});

test('Flutter host setup, tests, release and packages use fixed commands', async t => {
  const f = await fixture(t);
  const project = { ...f.project, kind: 'flutter', packageName: 'focus_app' };
  await assert.rejects(f.nativeAction(project, 'build'), /flutter create/);
  await assert.rejects(f.nativeAction({ ...project, packageName: 'bad&dir' }, 'bootstrap'), /pubspec/);
  await f.nativeAction(project, 'bootstrap');
  await fs.mkdir(path.join(f.dir, 'android'));
  for (const key of ['test', 'release', 'packages', 'doctor', 'run']) await f.nativeAction(project, key);
  assert.deepEqual(f.tasks.map(task => task.settings.env.MW_ARGS), [
    'create --platforms=android,ios --project-name=focus_app .', 'test', 'build appbundle --release',
    'pub get', 'doctor -v', 'run'
  ]);
});

test('SwiftUI discloses Xcode requirement on Windows and uses xcodebuild on Mac', async t => {
  const win = await fixture(t);
  await assert.rejects(win.nativeAction({ ...win.project, kind: 'swiftui' }, 'run'), /Mac with Xcode/);
  assert.equal(win.tasks.length + win.probes.length, 0);
  const mac = await fixture(t, { platform: 'darwin' });
  await fs.mkdir(path.join(mac.dir, 'Focus.xcodeproj'));
  await mac.nativeAction({ ...mac.project, kind: 'swiftui' }, 'build');
  assert.equal(mac.tasks[0].file, path.join(mac.env.DEVELOPER_DIR, 'usr/bin/xcodebuild'));
  assert.ok(mac.tasks[0].args.includes('generic/platform=iOS Simulator'));
  assert.equal(mac.tasks[0].args.at(-1), 'build');
  await mac.nativeAction({ ...mac.project, kind: 'swiftui' }, 'test');
  assert.equal(mac.tasks[1].args.at(-1), 'analyze');
});

test('iOS run uses one selected simulator for build, boot, install and launch', async t => {
  const udid = '11111111-2222-3333-4444-555555555555';
  const f = await fixture(t, { platform: 'darwin', output: JSON.stringify({ devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-18-0': [{ name: 'iPhone 16 Pro', udid, state: 'Shutdown' }]
  } }) });
  await fs.mkdir(path.join(f.dir, 'Focus.xcodeproj'));
  await f.nativeAction({ ...f.project, kind: 'swiftui', bundleId: 'dev.workbench.app' }, 'run');
  assert.ok(f.tasks[0].args.includes('platform=iOS Simulator,id=' + udid));
  for (let i = 0; i < 4; i++) await f.finish(0);
  assert.deepEqual([...f.tasks[1].args], ['simctl', 'bootstatus', udid, '-b']);
  assert.equal(f.tasks[2].args.at(-1), udid);
  assert.deepEqual([...f.tasks[3].args.slice(0, 3)], ['simctl', 'install', udid]);
  assert.equal(path.basename(f.tasks[3].args.at(-1)), 'Focus.app');
  assert.deepEqual([...f.tasks[4].args], ['simctl', 'launch', udid, 'dev.workbench.app']);
  assert.equal(f.pending(), 0);
});

test('Windows SDK selections reach builds and ADB without modifying the parent environment', async t => {
  const f = await fixture(t);
  const original = { ...f.env };
  const dir = key => path.join(f.dir, key);
  const roots = { jdk: dir('jdk'), flutter: dir('flutter'), androidSdk: dir('SDK'), studio: dir('studio'), swift: dir('swift') };
  for (const [key, file] of Object.entries({
    jdk: 'bin/javac.exe', flutter: 'bin/flutter.bat', androidSdk: 'platform-tools/adb.exe',
    studio: 'bin/studio64.exe', swift: 'usr/bin/swift.exe'
  })) await f.file(path.join(roots[key], file));
  f.setToolPaths(roots);
  const tools = await f.locate();
  assert.equal(await f.adbPath(), path.join(roots.androidSdk, 'platform-tools/adb.exe'));
  assert.equal(tools.emulator, undefined);
  assert.equal(tools.androidStudio, path.join(roots.studio, 'bin/studio64.exe'));
  assert.equal(tools.swift, path.join(roots.swift, 'usr/bin/swift.exe'));
  await f.nativeAction(f.project, 'build');
  const env = f.tasks[0].settings.env;
  assert.equal(env.ANDROID_HOME, roots.androidSdk);
  assert.equal(env.ANDROID_SDK_ROOT, roots.androidSdk);
  assert.equal(env.JAVA_HOME, roots.jdk);
  assert.equal(env.FLUTTER_ROOT, roots.flutter);
  assert.ok(env.PATH.split(path.delimiter).includes(path.join(roots.jdk, 'bin')));
  assert.deepEqual(f.env, original);
  f.setToolPaths({ androidSdk: dir('missing') });
  assert.equal(await f.adbPath(), undefined);
  f.setToolPaths({});
  assert.equal(await f.adbPath(), f.adb);
});

test('Linux SDK homes use executable names and no command shell', async t => {
  const f = await fixture(t, { platform: 'linux' });
  await f.file(path.join(f.env.FLUTTER_ROOT, 'bin/flutter'));
  await f.file(path.join(f.dir, 'gradlew'));
  await f.file(path.join(f.dir, 'studio/bin/studio.sh'));
  f.setToolPaths({ studio: path.join(f.dir, 'studio') });
  await f.nativeAction(f.project, 'build');
  await f.nativeAction({ ...f.project, kind: 'flutter' }, 'test');
  await f.nativeAction(f.project, 'studio');
  assert.equal(f.tasks[0].file, path.join(f.dir, 'gradlew'));
  assert.equal(f.tasks[1].file, path.join(f.env.FLUTTER_ROOT, 'bin/flutter'));
  assert.equal(f.tasks[2].file, path.join(f.dir, 'studio/bin/studio.sh'));
  assert.deepEqual([...f.tasks[2].args], [f.dir]);
});

test('ordinary system JDK folders are detected without relying on PATH', async t => {
  const win = await fixture(t);
  const folder = path.join(win.env.ProgramFiles, 'Microsoft/jdk-17.0.16.8-hotspot');
  await win.file(path.join(folder, 'bin/javac.exe'));
  const jdk = await win.locate();
  assert.equal(win.toolEnvironment(jdk).JAVA_HOME, folder);
  for (const [platform, root, name, suffix] of [
    ['linux', '/usr/lib/jvm', 'java-17-openjdk-amd64', ''],
    ['darwin', '/Library/Java/JavaVirtualMachines', 'temurin-17.jdk', 'Contents/Home']
  ]) {
    const home = path.join(root, name, suffix);
    const files = {
      ...fs,
      async readdir(dir) {
        if (dir !== root) return [];
        return [name.replace('17', '21'), name].map(value => ({ name: value, isDirectory: () => true }));
      },
      async stat(file) {
        if (file === path.join(home, 'bin/javac') || file === path.join(home.replace('17', '21'), 'bin/javac')) return { isFile: () => true };
        throw Error('missing');
      }
    };
    const f = await fixture(t, { platform, files });
    const tools = await f.locate();
    assert.equal(f.toolEnvironment(tools).JAVA_HOME, home);
    assert.equal(f.probes.length, 0);
  }
});

test('a selected Xcode.app supplies DEVELOPER_DIR to discovery and to Device Hub', async t => {
  const udid = '11111111-2222-3333-4444-555555555555';
  const f = await fixture(t, { platform: 'darwin', output: JSON.stringify({ devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [{ name: 'iPhone 16 Pro', udid, state: 'Shutdown' }]
  } }) });
  const xcode = path.join(f.dir, 'Xcode 27.app');
  const home = path.join(xcode, 'Contents/Developer');
  const hub = path.join(home, 'Applications/DeviceHub.app');
  await f.file(path.join(home, 'usr/bin/xcodebuild'));
  await fs.mkdir(hub, { recursive: true });
  f.setToolPaths({ xcode });
  await f.nativeAction({ ...f.project, kind: 'swiftui' }, 'emulator');
  assert.equal(f.probes[0].config.env.DEVELOPER_DIR, home);
  assert.equal(f.tasks[0].settings.env.DEVELOPER_DIR, home);
  await f.finish(0);
  assert.ok(f.tasks[1].args.includes(hub));
});

test('Devices sees only the selected APK task completion, including failure', async t => {
  const f = await fixture(t);
  const codes = [];
  for (const code of [1, 0]) {
    const task = await f.nativeAction(f.project, 'build', value => codes.push(value));
    assert.equal(task.ended, false);
    await f.finish(1, { unrelated: true });
    assert.equal(task.ended, false);
    await f.finish(code);
    assert.equal(task.ended, true);
    assert.equal(f.pending(), 0);
  }
  assert.deepEqual(codes, [1, 0]);
});

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { contains } = require('./projects');
const { t } = require('./i18n');

const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';
const exe = name => windows ? name + '.exe' : name;
const script = name => windows ? name + '.bat' : name;
const installed = async file => !!file && !!(await fs.stat(file).catch(() => undefined))?.isFile();
const directory = async dir => !!dir && !!(await fs.stat(dir).catch(() => undefined))?.isDirectory();
const under = (root, ...parts) => root && path.isAbsolute(root) ? path.join(root, ...parts) : undefined;

// Only explicitly chosen SDK homes, persisted by the setup wizard outside the
// project. A stale selection must show as missing instead of using another SDK.
let paths = {};
let cacheSession;
function setToolPaths(selection = {}, isolated) {
  paths = {};
  cacheSession = windows && typeof isolated?.base === 'string' && path.isAbsolute(isolated.base) &&
    Array.isArray(isolated.caches) ? isolated : undefined;
  for (const key of ['swift', 'flutter', 'jdk', 'androidSdk', 'studio', 'xcode']) {
    const root = selection[key];
    if (typeof root === 'string' && path.isAbsolute(root) &&
        !/[\0\r\n]/.test(root) && !root.includes(path.delimiter)) paths[key] = path.normalize(root);
  }
}

async function first(candidates, exists = installed) {
  for (const candidate of candidates) {
    if (candidate && await exists(candidate)) return candidate;
  }
}

function fromPath(name) {
  return (process.env.PATH || '').split(path.delimiter)
    .map(dir => under(dir.replace(/^"|"$/g, ''), name));
}

function sdkRoots() {
  if (paths.androidSdk) return [paths.androidSdk];
  const { ANDROID_HOME, ANDROID_SDK_ROOT, LOCALAPPDATA } = process.env;
  return [ANDROID_HOME, ANDROID_SDK_ROOT,
    windows ? under(LOCALAPPDATA, 'Android', 'Sdk') :
      path.join(os.homedir(), mac ? 'Library/Android/sdk' : 'Android/Sdk')
  ].filter(dir => dir && path.isAbsolute(dir));
}

function sdkTool(folder, name) {
  return first([...sdkRoots().map(sdk => under(sdk, folder, exe(name))), ...(paths.androidSdk ? [] : fromPath(exe(name)))]);
}

async function adbPath() { return sdkTool('platform-tools', 'adb'); }

function javaRoots() {
  const { ProgramFiles } = process.env;
  return windows ? [under(ProgramFiles, 'Microsoft'), under(ProgramFiles, 'Java')]
    : mac ? ['/Library/Java/JavaVirtualMachines', under(os.homedir(), 'Library/Java/JavaVirtualMachines')]
      : ['/usr/lib/jvm'];
}

// An installer may have put a JDK on disk after VS Code inherited its PATH.
// Check only direct, ordinary install directories. Prefer the sample's JDK 17.
async function systemJavac() {
  for (const root of javaRoots().filter(Boolean)) {
    const dirs = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    const rank = name => /(?:^|[-_])17(?:[._-]|$)/.test(name) ? 0 : /(?:^|[-_])21(?:[._-]|$)/.test(name) ? 1 : 2;
    const homes = dirs.filter(item => item.isDirectory() && /^[\w.-]+$/.test(item.name) &&
      (windows ? /^jdk[-\d]/i.test(item.name) : mac ? /\.jdk$/i.test(item.name) : true))
      .map(item => item.name)
      .sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, 'en', { numeric: true }));
    const file = await first(homes.map(home => under(root, home, mac ? 'Contents/Home/bin' : 'bin', exe('javac'))));
    if (file) return file;
  }
}

// Inspect the filesystem only. Opening a workspace must not execute a discovered tool.
async function locate() {
  const env = process.env;
  const studio = windows ? 'bin/studio64.exe' : mac ? 'Contents/MacOS/studio' : 'bin/studio';
  const installs = paths.studio ? [paths.studio] : windows
    ? [under(env.ProgramFiles, 'Android/Android Studio'), under(env.LOCALAPPDATA, 'Programs/Android Studio')]
    : mac ? ['/Applications/Android Studio.app', under(os.homedir(), 'Applications/Android Studio.app')]
      : ['/opt/android-studio', under(os.homedir(), 'android-studio')];
  const locations = installs.map(base => under(base, studio));
  if (!windows && !mac) locations.push(...installs.map(base => under(base, 'bin/studio.sh')));
  const [androidStudio, androidSdk, adb, emulator, flutter, gradle, swift, xcode] = await Promise.all([
    first(paths.studio ? locations : [...locations, ...fromPath(path.basename(studio))]),
    first(sdkRoots(), directory), adbPath(), sdkTool('emulator', 'emulator'),
    first(paths.flutter ? [under(paths.flutter, 'bin', script('flutter'))] :
      [under(env.FLUTTER_ROOT, 'bin', script('flutter')), ...fromPath(script('flutter'))]),
    first([under(env.GRADLE_HOME, 'bin', script('gradle')), ...fromPath(script('gradle'))]),
    first(paths.swift ? ['usr/bin', 'bin'].map(dir => under(paths.swift, dir, exe('swift'))) :
      [under(paths.xcode, 'Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swift'), ...fromPath(exe('swift'))]),
    mac && first(paths.xcode ? [under(paths.xcode, 'Contents/Developer/usr/bin/xcodebuild')] :
      [under(env.DEVELOPER_DIR, 'usr/bin/xcodebuild'), '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild'])
  ]);
  const jbr = installs.map(home => under(home, mac ? 'Contents/jbr/Contents/Home' : 'jbr', 'bin', exe('javac')));
  const java = paths.jdk
    ? await first([under(paths.jdk, 'bin', exe('javac')), mac && under(paths.jdk, 'Contents/Home/bin/javac')])
    : await first([under(env.JAVA_HOME, 'bin', exe('javac')), ...jbr,
      ...fromPath(exe('javac')).filter(file => !mac || file !== '/usr/bin/javac')]) || await systemJavac();
  return { androidStudio, androidSdk, adb, emulator, flutter, gradle, swift, xcode, java };
}

// VS Code merges these overrides into the child process. Never change the OS
// environment, the user's shell profile or the extension host's process.env.
function toolEnvironment(tools) {
  const env = {};
  const dirs = new Set();
  if (cacheSession) {
    const { base, caches } = cacheSession;
    if (caches.includes('gradle')) env.GRADLE_USER_HOME = path.join(base, 'gradle');
    if (caches.includes('pub')) env.PUB_CACHE = path.join(base, 'pub');
    if (caches.includes('user/.android')) env.ANDROID_USER_HOME = path.join(base, 'user', '.android');
    if (caches.includes('tmp')) env.TEMP = env.TMP = path.join(base, 'tmp');
    const system = under(process.env.SystemRoot, 'System32');
    if (system) { dirs.add(system); dirs.add(path.join(system, 'WindowsPowerShell/v1.0')); }
  }
  if (tools.androidSdk) {
    env.ANDROID_HOME = tools.androidSdk;
    if (paths.androidSdk || process.env.ANDROID_SDK_ROOT) env.ANDROID_SDK_ROOT = tools.androidSdk;
    for (const dir of ['platform-tools', 'emulator', 'cmdline-tools/latest/bin']) {
      dirs.add(path.join(tools.androidSdk, dir));
    }
  }
  if (tools.java && (paths.jdk || /[\\/]jbr[\\/]/.test(tools.java) ||
      javaRoots().some(root => root && contains(root, tools.java)))) {
    env.JAVA_HOME = path.dirname(path.dirname(tools.java));
    dirs.add(path.dirname(tools.java));
  }
  if (tools.flutter && paths.flutter) {
    env.FLUTTER_ROOT = paths.flutter;
    dirs.add(path.dirname(tools.flutter));
  }
  if (tools.swift && paths.swift) dirs.add(path.dirname(tools.swift));
  if (tools.xcode) env.DEVELOPER_DIR = path.resolve(tools.xcode, '../../..');
  if (dirs.size) env.PATH = [...dirs, process.env.PATH].filter(Boolean).join(path.delimiter);
  return env;
}

async function detectRuntime() {
  const tools = await locate();
  return { platform: process.platform, ...Object.fromEntries(
    Object.entries(tools).map(([key, file]) => [key, Boolean(file)])
  ) };
}

async function checkFolder(vscode, dir) {
  const folder = dir && path.isAbsolute(dir) && vscode.workspace.getWorkspaceFolder(vscode.Uri.file(dir));
  if (!vscode.workspace.isTrusted || !folder || folder.uri.scheme !== 'file' ||
      !(await fs.lstat(dir)).isDirectory() ||
      !contains(await fs.realpath(folder.uri.fsPath), await fs.realpath(dir))) {
    throw Error(t('Choose a project in a trusted local workspace.', 'Избери проект в доверена локална работна папка.'));
  }
  return folder;
}

async function approve(vscode, dir, detail) {
  const label = t('Run', 'Изпълни');
  return (await vscode.window.showWarningMessage(t('Run this operation?', 'Да изпълня ли операцията?'), {
    modal: true, detail: dir + '\n\n' + detail
  }, label)) === label;
}

function command(file, ...args) { return { file, args }; }

// ProcessExecution passes each argument separately. Windows .bat entry points
// require a launcher. Use constant PowerShell code, never a project path as code.
function processExecution(vscode, step, cwd, env) {
  const { file, args } = step;
  if (windows && /\.bat$/i.test(file)) {
    if (args.some(arg => !/^[\w.,:=/-]+$/.test(arg))) throw Error(t('Invalid argument for Windows.', 'Невалиден аргумент за Windows.'));
    const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    return new vscode.ProcessExecution(shell, ['-NoLogo', '-NoProfile', '-Command',
      "$mwArgs = $env:MW_ARGS.Split(' '); & $env:MW_FILE @mwArgs; exit $LASTEXITCODE"
    ], { cwd, env: { ...env, MW_FILE: file, MW_ARGS: args.join(' ') } });
  }
  return new vscode.ProcessExecution(file, args, { cwd, env });
}

// Use native tasks so that output, cancellation and Flutter hot reload live in
// VS Code. Only advance a multi-step install when the preceding process succeeded.
async function execute(vscode, dir, steps, env, onEnd) {
  const folder = await checkFolder(vscode, dir);
  const [step, ...rest] = steps;
  const task = new vscode.Task({ type: 'mobileWorkbench', command: path.basename(step.file) }, folder,
    [path.basename(step.file), ...step.args.slice(0, 3)].join(' '), 'Mobile Workbench',
    processExecution(vscode, step, dir, env), ['$workbenchCompiler', '$workbenchKotlin']);
  const execution = await vscode.tasks.executeTask(task);
  if (!rest.length && !onEnd) return;
  const progress = { ended: false };
  function complete(code) {
    progress.ended = true;
    onEnd?.(code);
  }
  const finished = vscode.tasks.onDidEndTaskProcess(event => {
    if (event.execution !== execution) return;
    dispose();
    if (event.exitCode === 0 && rest.length) {
      void execute(vscode, dir, rest, env, onEnd).catch(error => {
        complete();
        void vscode.window.showErrorMessage(error.message);
      });
    } else complete(event.exitCode);
  });
  const stopped = vscode.tasks.onDidEndTask(event => {
    if (event.execution === execution) { dispose(); complete(); }
  });
  function dispose() { finished.dispose(); stopped.dispose(); }
  return progress;
}

async function choose(vscode, dir, step, title, parse, empty, env) {
  if (!await approve(vscode, dir, [step.file, ...step.args].join(' ') + '\n\n' + title)) return;
  const { stdout } = await promisify(execFile)(step.file, step.args, {
    windowsHide: true, timeout: 20000, cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }
  });
  const options = parse(stdout);
  if (!options.length) throw Error(empty);
  return vscode.window.showQuickPick(options, { title, ignoreFocusOut: true });
}

async function launchAndroid(vscode, dir, tools) {
  const { emulator } = tools;
  if (!emulator) throw Error(t('Add Android Emulator in Android Studio → SDK Manager.', 'Добави Android Emulator от SDK Manager в Android Studio.'));
  const target = await choose(vscode, dir, command(emulator, '-list-avds'), t('Choose an Android virtual device', 'Избери Android виртуално устройство'),
    output => output.split(/\r?\n/).map(s => s.trim()).filter(s => /^[a-zA-Z0-9_][\w.-]*$/.test(s))
      .map(label => ({ label })), t('Create a virtual device in Android Studio → Device Manager.', 'Създай виртуално устройство в Android Studio → Device Manager.'), toolEnvironment(tools));
  if (target) return [command(emulator, '-avd', target.label)];
}

async function compose(vscode, project, key, tools) {
  const { dir } = project;
  if (key === 'devices' || key === 'run') {
    if (!tools.adb) throw Error(t('Add Android SDK Platform-Tools in SDK Manager.', 'Добави Android SDK Platform-Tools от SDK Manager.'));
    if (key === 'devices') return [command(tools.adb, 'devices', '-l')];
  }
  const wrapper = path.join(dir, script('gradlew'));
  const hasWrapper = await installed(wrapper);
  if (key === 'bootstrap' && hasWrapper) throw Error(t('The Gradle Wrapper already exists. Build the project now.', 'Вече има Gradle Wrapper. Можеш да стартираш компилация.'));
  const gradle = hasWrapper ? wrapper : tools.gradle;
  if (!gradle) throw Error(t('Gradle Wrapper is missing. Install Gradle and generate a wrapper. The sample uses Gradle 8.13 and JDK 17.', 'Липсва Gradle Wrapper. Инсталирай Gradle и подготви проекта. За примерния проект избери Gradle 8.13 и JDK 17.'));
  const commands = {
    bootstrap: ['wrapper', '--gradle-version', '8.13'], doctor: ['--version'],
    build: [':app:assembleDebug'], test: [':app:testDebugUnitTest'],
    release: [':app:bundleRelease'], packages: [':app:dependencies']
  };
  if (Object.hasOwn(commands, key)) return [command(gradle, ...commands[key])];
  if (key !== 'run') return;
  const device = await choose(vscode, dir, command(tools.adb, 'devices', '-l'), t('Choose a device for the debug APK', 'Избери къде да инсталираш Debug APK'),
    output => output.split(/\r?\n/).map(line => /^([\w.:-]+)\s+device\b(.*)$/.exec(line))
      .filter(Boolean).map(match => ({ label: match[1], description: match[2].trim() })),
    t('Start an Android emulator or connect a phone with USB debugging enabled.', 'Стартирай Android Emulator или свържи Android телефон с разрешено USB debugging.'), toolEnvironment(tools));
  if (!device) return;
  const valid = value => typeof value === 'string' && /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/.test(value);
  const id = await vscode.window.showInputBox({
    title: t('Debug application ID', 'Идентификатор на приложението (applicationId за Debug)'), value: valid(project.applicationId) ? project.applicationId : '',
    validateInput: value => valid(value) ? undefined : t('Enter the applicationId from app/build.gradle(.kts).', 'Въведи applicationId от app/build.gradle(.kts).')
  });
  if (!valid(id)) return;
  const adb = (...args) => command(tools.adb, '-s', device.label, ...args);
  return [
    command(gradle, ...commands.build),
    adb('install', '-r', 'app/build/outputs/apk/debug/app-debug.apk'),
    adb('shell', 'am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', id)
  ];
}

async function flutter(vscode, project, key, tools, androidOnly) {
  if (!tools.flutter) throw Error(t('Install the Flutter SDK and select its folder in Setup or add flutter/bin to PATH and restart VS Code.', 'Инсталирай Flutter SDK и избери папката му в настройките или добави flutter/bin в PATH. Рестартирай VS Code.'));
  const cli = (...args) => command(tools.flutter, ...args);
  if (key === 'bootstrap') {
    const name = project.packageName || (await fs.readFile(path.join(project.dir, 'pubspec.yaml'), 'utf8'))
      .match(/^name:\s*([a-z][a-z0-9_]*)\b/m)?.[1];
    if (!name || !/^[a-z][a-z0-9_]*$/.test(name)) throw Error(t('Check the name field in pubspec.yaml.', 'Провери полето name в pubspec.yaml.'));
    return [cli('create', '--platforms=android,ios', '--project-name=' + name, '.')];
  }
  const commands = {
    doctor: ['doctor', '-v'], devices: ['devices'], test: ['test'], packages: ['pub', 'get'],
    build: ['build', 'apk', '--debug'], run: ['run'], release: ['build', 'appbundle', '--release']
  };
  if (!Object.hasOwn(commands, key)) return;
  if (key === 'build' || key === 'release' || key === 'run') {
    let platform = 'android';
    if (mac && key !== 'run' && !androidOnly) {
      platform = await vscode.window.showQuickPick(['android', 'ios'], { title: t('Flutter target', 'Платформа за Flutter') });
      if (!platform) return;
    }
    if (!await directory(path.join(project.dir, platform)) &&
        !(mac && key === 'run' && await directory(path.join(project.dir, 'ios')))) {
      throw Error(t('Run flutter create first to add Android and iOS folders.', 'Първо подготви проекта с flutter create, за да добавиш папките за Android и iOS.'));
    }
    if (platform === 'ios') return [key === 'release' ? cli('build', 'ipa', '--release') : cli('build', 'ios', '--simulator')];
  }
  return [cli(...commands[key])];
}

async function simulator(vscode, dir, tools) {
  const env = toolEnvironment(tools);
  const selected = await choose(vscode, dir, command('/usr/bin/xcrun', 'simctl', 'list', 'devices', 'available', '--json'),
    t('Choose an iOS simulator', 'Избери симулатор за iOS'), output => Object.entries(JSON.parse(output).devices)
      .filter(([runtime]) => runtime.includes('.iOS-'))
      .flatMap(([runtime, entries]) => entries
        .filter(device => /^[a-f0-9-]{36}$/i.test(device.udid))
        .map(device => ({ label: device.name, description: runtime.split('.').pop() + ' · ' + device.state, id: device.udid }))),
    t('Download an iOS Simulator runtime in Xcode settings.', 'Добави среда за iOS Simulator от настройките на Xcode.'), env);
  if (!selected) return;
  const sim = (...args) => command('/usr/bin/xcrun', 'simctl', ...args);
  const app = await first(['DeviceHub.app', 'Simulator.app']
    .map(name => path.join(env.DEVELOPER_DIR, 'Applications', name)), directory);
  return {
    id: selected.id, sim,
    boot: [sim('bootstatus', selected.id, '-b'),
      command('/usr/bin/open', '-a', app || 'Simulator', '--args', '-CurrentDeviceUDID', selected.id)]
  };
}

async function swiftui(vscode, project, key, tools) {
  if (!mac || !tools.xcode) {
    throw Error(t('SwiftUI builds and iOS Simulator require a Mac with Xcode. On Windows and Linux you can edit the code and preview its layout.', 'SwiftUI, iOS Simulator и компилацията за iPhone изискват Mac с Xcode. На Windows и Linux можеш да редактираш кода и да използваш схематичния преглед.'));
  }
  const { dir } = project;
  if (key === 'devices') return [command('/usr/bin/xcrun', 'xctrace', 'list', 'devices')];
  if (key === 'doctor') return [command(tools.xcode, '-version')];
  if (key === 'emulator') return (await simulator(vscode, dir, tools))?.boot;
  const projects = (await fs.readdir(dir, { withFileTypes: true }))
    .filter(item => item.isDirectory() && /\.(xcodeproj|xcworkspace)$/.test(item.name))
    .map(item => item.name);
  if (!projects.length) throw Error(t('Open the folder containing an .xcodeproj or .xcworkspace.', 'Отвори папката, която съдържа .xcodeproj или .xcworkspace.'));
  const name = projects.length > 1 ? await vscode.window.showQuickPick(projects, { title: t('Xcode project', 'Проект за Xcode') }) : projects[0];
  if (!name) return;
  const full = path.join(dir, name);
  if (key === 'xcode') return [command('/usr/bin/open', '-a', paths.xcode || 'Xcode', full)];
  const scheme = await vscode.window.showInputBox({
    title: t('Xcode app scheme', 'Схема на приложението в Xcode'),
    value: path.basename(name, path.extname(name)),
    validateInput: s => /^[\p{L}\d_][\p{L}\d_ .-]*$/u.test(s) ? undefined : t('Enter a scheme name.', 'Въведи името на схемата.')
  });
  if (!scheme) return;
  const build = (...args) => command(tools.xcode, name.endsWith('.xcodeproj') ? '-project' : '-workspace', full, '-scheme', scheme, ...args);
  if (key === 'packages') return [build('-resolvePackageDependencies')];
  if (key === 'release') return [build('-destination', 'generic/platform=iOS', '-configuration', 'Release', 'archive')];
  if (key === 'build') return [build('-destination', 'generic/platform=iOS Simulator', '-configuration', 'Debug', 'build')];
  if (key === 'test') {
    const operation = await vscode.window.showQuickPick([
      { label: t('Static analysis', 'Статичен анализ'), description: t('xcodebuild analyze · Works with the sample', 'xcodebuild analyze · Включен в примерния проект'), action: 'analyze' },
      { label: t('Run tests', 'Изпълни тестове'), description: t('xcodebuild test · Requires a test target in the scheme', 'xcodebuild test · Изисква тестова цел в схемата'), action: 'test' }
    ], { title: t('Xcode checks', 'Проверка с Xcode') });
    if (!operation) return;
    if (operation.action === 'analyze') return [build('-destination', 'generic/platform=iOS Simulator', 'analyze')];
  }
  const target = await simulator(vscode, dir, tools);
  if (!target) return;
  const destination = 'platform=iOS Simulator,id=' + target.id;
  if (key === 'test') return [build('-destination', destination, 'test')];
  const bundle = await vscode.window.showInputBox({
    title: t('Bundle identifier for iOS Simulator', 'Bundle Identifier за iOS Simulator'), value: project.bundleId || '',
    validateInput: value => /^[\w-]+(?:\.[\w-]+)+$/.test(value) ? undefined : t('Check the bundle identifier in Xcode.', 'Провери Bundle Identifier в Xcode.')
  });
  if (!bundle) return;
  const derived = path.join(dir, 'build', 'Simulator');
  const application = path.join(derived, 'Build/Products/Debug-iphonesimulator', scheme + '.app');
  return [
    build('-destination', destination, '-derivedDataPath', derived, '-configuration', 'Debug', 'build'),
    ...target.boot, target.sim('install', target.id, application), target.sim('launch', target.id, bundle)
  ];
}

const allowed = {
  swiftui: ['build', 'test', 'run', 'doctor', 'devices', 'emulator', 'xcode', 'release', 'packages'],
  compose: ['build', 'test', 'run', 'doctor', 'devices', 'emulator', 'studio', 'bootstrap', 'release', 'packages'],
  flutter: ['build', 'test', 'run', 'doctor', 'devices', 'emulator', 'studio', 'bootstrap', 'release', 'packages']
};

async function nativeAction(project, key, onEnd) {
  if (typeof project?.kind !== 'string' || !Object.hasOwn(allowed, project.kind) || !allowed[project.kind].includes(key)) return;
  const vscode = require('vscode');
  const { dir, kind } = project;
  await checkFolder(vscode, dir);
  const tools = await locate();
  let steps;
  if (kind === 'swiftui') {
    steps = await swiftui(vscode, project, key, tools);
  } else if (key === 'emulator') {
    steps = await launchAndroid(vscode, dir, tools);
  } else if (key === 'studio') {
    if (!tools.androidStudio) throw Error(t('Install Android Studio or select its location in Setup.', 'Инсталирай Android Studio или избери папката му в настройките.'));
    steps = [command(tools.androidStudio, dir)];
  } else {
    steps = await (kind === 'compose' ? compose : flutter)(vscode, project, key, tools, !!onEnd);
  }
  if (!steps?.length) return;
  const effects = {
    bootstrap: t('This will generate files in your project. Review any local changes before continuing.', 'Инструментът ще създаде файлове в проекта. Провери състоянието му преди продължаване.'),
    run: t('This will install the app on the chosen device and may replace a previous version.', 'Приложението ще се инсталира на избраното устройство и може да замени предишна версия.'),
    release: t('This will create a local package or archive. Configure signing before distribution.', 'Ще се създаде локален пакет или архив. За разпространение ще трябва да настроиш подписването.')
  };
  const detail = [
    steps.map(step => [step.file, ...step.args].map(s => /\s/.test(s) ? JSON.stringify(s) : s).join(' ')).join('\n'),
    effects[key], t('These tools may execute project code and download dependencies.', 'Инструментите могат да изпълняват код от проекта и да изтеглят зависимости.')
  ].filter(Boolean).join('\n\n');
  if (!await approve(vscode, dir, detail)) return;
  return execute(vscode, dir, steps, toolEnvironment(tools), onEnd);
}

module.exports = { detectRuntime, adbPath, nativeAction, setToolPaths, locate, toolEnvironment };

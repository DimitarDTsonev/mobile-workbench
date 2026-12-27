'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { locate, setToolPaths, toolEnvironment } = require('./runtime');
const { buildPlans, flutterNdk, hasNdk } = require('./setup-plans');
const { profilesFor, activeProfile, changeProfiles } = require('./health-profiles');
const { checkHealth } = require('./health');
const reports = new Map();
const { isolatedOptions, chooseIsolation } = require('./health-isolation');
let isolation, normalPaths;
function releaseIsolation() {
  if (!isolation) return;
  overrides = normalPaths;
  isolation = normalPaths = undefined;
  reports.clear();
  setToolPaths(overrides);
}

const storage = 'mobileWorkbench.sdkFolders.v1';
const demoSource = path.join(__dirname, 'FocusDemo.swift');
const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';
const exe = name => windows ? name + '.exe' : name;
const script = name => windows ? name + '.bat' : name;
const home = os.homedir();
const folder = (root, ...parts) => root && path.isAbsolute(root) ? path.join(root, ...parts) : undefined;
const stat = file => file && fs.stat(file).catch(() => undefined);
const file = async name => !!(await stat(name))?.isFile();
const dirs = async dir => dir ? fs.readdir(dir).catch(() => []) : [];
const say = lang => (en, bg) => lang === 'bg' ? bg : en;
const valid = dir => typeof dir === 'string' && path.isAbsolute(dir) && !dir.includes('${') &&
  !/[\0\r\n]/.test(dir) && !dir.includes(path.delimiter) && (!windows || !/^[\\/]{2}|[%!^&|<>"]/.test(dir));

let state, overrides = {}, running = false;
function initSetup(context) {
  state = context.globalState;
  isolation = normalPaths = undefined;
  if (context.subscriptions) {
    const { workspace } = require('vscode');
    context.subscriptions.push(workspace.onDidChangeWorkspaceFolders(releaseIsolation));
  }
  reports.clear();
  overrides = {};
  const from = state.get(storage, {});
  for (const id of ['jdk', 'flutter', 'androidSdk', 'xcode', 'studio', 'swift']) {
    if (valid(from?.[id])) overrides[id] = from[id];
  }
  setToolPaths(overrides);
}
async function remember(id, dir) {
  const values = { ...overrides };
  if (dir) values[id] = dir;
  else delete values[id];
  await applyPaths(values);
}

async function applyPaths(values) {
  if (!isolation) await state.update(storage, values);
  reports.clear();
  overrides = values;
  setToolPaths(values, isolation);
}

const probes = {
  jdk: ['bin/' + exe('javac'), ...(mac ? ['Contents/Home/bin/javac'] : [])],
  flutter: ['bin/' + script('flutter')],
  studio: windows ? ['bin/studio64.exe'] : mac ? ['Contents/MacOS/studio'] : ['bin/studio', 'bin/studio.sh'],
  xcode: ['Contents/Developer/usr/bin/xcodebuild'],
  swift: ['usr/bin/' + exe('swift'), 'bin/' + exe('swift')]
};

async function existing(files) {
  for (const candidate of files) if (await file(candidate)) return candidate;
}
function onPath(name) {
  return existing((process.env.PATH || '').split(path.delimiter)
    .map(dir => dir.replace(/^"|"$/g, '')).filter(valid).map(dir => path.join(dir, exe(name))));
}
async function sdkCommand(root, name, filename = script(name)) {
  const tools = folder(root, 'cmdline-tools');
  const versions = (await dirs(tools)).filter(ver => /^\d+(\.\d+)*$/.test(ver))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return existing(['latest', ...versions].map(ver => folder(tools, ver, 'bin', filename)));
}
async function hasAVD() {
  const env = process.env;
  const roots = [env.ANDROID_AVD_HOME, folder(env.ANDROID_USER_HOME, 'avd'), path.join(home, '.android/avd')];
  for (const root of roots.filter(valid)) {
    if ((await dirs(root)).some(name => name.endsWith('.ini'))) return true;
  }
  return false;
}

async function hasSimulator() {
  if (!mac) return false;
  const volumes = '/Library/Developer/CoreSimulator/Volumes';
  const profiles = 'Library/Developer/CoreSimulator/Profiles/Runtimes';
  const candidates = ['/' + profiles, ...((await dirs(volumes)).filter(name => /^iOS[_-]/.test(name))
    .map(name => path.join(volumes, name, profiles)))];
  for (const root of candidates) {
    if ((await dirs(root)).some(name => /^iOS .+\.simruntime$/.test(name))) return true;
  }
  return false;
}

async function hasCpp() {
  if (!windows || !await file(folder(process.env['ProgramFiles(x86)'], 'Windows Kits/10/Include/10.0.22621.0/um/Windows.h'))) return false;
  const base = folder(process.env.ProgramFiles, 'Microsoft Visual Studio/2022');
  for (const edition of await dirs(base)) {
    const versions = folder(base, edition, 'VC/Tools/MSVC');
    for (const version of await dirs(versions)) {
      if (await file(folder(versions, version, 'bin/Hostx64/x64/cl.exe'))) return true;
    }
  }
  return false;
}

// Discovery does not invoke SDKs, installers, package registries or shell profiles.
async function inspect() {
  const { ANDROID_HOME, ANDROID_SDK_ROOT, LOCALAPPDATA } = process.env;
  const tools = await locate();
  const sdk = [overrides.androidSdk, tools.androidSdk, ANDROID_HOME, ANDROID_SDK_ROOT,
    windows ? folder(LOCALAPPDATA, 'Android/Sdk') : path.join(home, mac ? 'Library/Android/sdk' : 'Android/Sdk')].find(valid);
  const abi = process.arch === 'x64' ? 'x86_64' : mac && process.arch === 'arm64' ? 'arm64-v8a' : undefined;
  const alias = windows && folder(LOCALAPPDATA, 'Microsoft/WindowsApps/winget.exe');
  const [swiftc, sdkmanager, avdmanager, android, git, pod, brew, apt, winget, avd, simulator, cpp, api36, build35, build36, ndk, cmake, image] =
    await Promise.all([
      !mac && tools.swift && existing([path.join(path.dirname(tools.swift), exe('swiftc'))]),
      sdkCommand(sdk, 'sdkmanager'), sdkCommand(sdk, 'avdmanager'), onPath('android'), onPath('git'),
      mac && onPath('pod'), mac && existing(['/opt/homebrew/bin/brew', '/usr/local/bin/brew']),
      process.platform === 'linux' && file('/usr/bin/sudo').then(ok => ok && file('/usr/bin/apt-get')),
      alias && fs.lstat(alias).then(info => !info.isDirectory() && alias).catch(() => undefined),
      hasAVD(), hasSimulator(), hasCpp(),
      file(folder(sdk, 'platforms/android-36/android.jar')),
      file(folder(sdk, 'build-tools/35.0.0', exe('aapt2'))),
      file(folder(sdk, 'build-tools/36.0.0', exe('aapt2'))),
      hasNdk(sdk, process.platform, process.arch, flutterNdk, file),
      file(folder(sdk, 'cmake/3.22.1/bin', exe('cmake'))),
      abi && file(folder(sdk, 'system-images/android-36/google_apis', abi, 'system.img'))
    ]);
  const [node, npx] = await Promise.all([onPath('node'), windows ?
    existing((process.env.PATH || '').split(path.delimiter).map(dir => dir.replace(/^"|"$/g, '')).filter(valid).map(dir => path.join(dir, 'npx.cmd'))) : onPath('npx')]);
  // Avoid the historical Android SDK tools/android launcher.
  const bundledCli = await sdkCommand(sdk, 'android', exe('android'));
  const cli = bundledCli || (android && path.basename(path.dirname(android)) !== 'tools' ? android :
    windows ? await existing([
      folder(LOCALAPPDATA, 'Microsoft/WinGet/Links/android.exe'),
      folder(LOCALAPPDATA, 'AndroidCLI/android.exe')
    ]) : undefined);
  const root = (name, up = 2) => name && path.resolve(name, ...Array(up).fill('..'));
  const locations = {
    androidSdk: tools.androidSdk, flutter: root(tools.flutter), jdk: root(tools.java), swift: root(tools.swift),
    studio: root(tools.androidStudio, mac ? 3 : 2), xcode: root(tools.xcode, 5), ...overrides
  };
  return {
    platform: process.platform, arch: process.arch, sdk, abi, sdkmanager, avdmanager, cli, brew, apt, winget, locations,
    found: { ...tools, node, npx, swiftc, git, pod, avd, simulator, cpp, api36, build35, build36, image, commandLine: sdkmanager, ndk, cmake }
  };
}

function reportKey(lang, host, project) {
  return JSON.stringify([lang, project?.dir, project?.kind, project?.sample, host.locations, host.found]);
}

async function setupPlans(tools, lang, project) {
  const host = await inspect();
  const plans = buildPlans(host, tools, lang);
  const isolated = !!isolation || windows && !!(await isolatedOptions(require('vscode'), valid, process.platform)).length;
  for (const [kind, plan] of Object.entries(plans)) {
    const { profiles } = profilesFor(state, kind, plan.paths, valid);
    const cached = reports.get(kind);
    plan.health = {
      isolated, usingIsolated: !!isolation,
      active: activeProfile(profiles, plan.paths, overrides), count: profiles.length,
      assigned: plan.paths.some(p => overrides[p.id]),
      report: cached && cached.key === reportKey(lang, host, project) ? cached.report : undefined
    };
    plan.items = plan.items.map(({ op, ...view }) => view);
  }
  return plans;
}

async function approved(vscode, title, detail, action) {
  return (await vscode.window.showWarningMessage(title, { modal: true, detail }, action)) === action;
}
async function pickFolder(vscode, title) {
  const selected = await vscode.window.showOpenDialog({
    title, canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: vscode.Uri.file(home)
  });
  return selected?.[0]?.scheme === 'file' ? selected[0].fsPath : undefined;
}
async function verifyFolder(id, dir) {
  if (!valid(dir)) return false;
  if (id === 'androidSdk') {
    const contents = await dirs(dir);
    return contents.some(name => ['cmdline-tools', 'platform-tools', 'platforms', 'build-tools', 'emulator'].includes(name));
  }
  return !!await existing(probes[id].map(name => path.join(dir, name)));
}

async function configurePath(vscode, { id, title }, t) {
  const choose = t('Choose folder', 'Избери папка');
  const reset = t('Use automatic detection', 'Автоматично откриване');
  if (overrides[id]) {
    const action = await vscode.window.showQuickPick([choose, reset], { title, placeHolder: overrides[id] });
    if (!action) return;
    if (action === reset) return remember(id);
  }
  const dir = await pickFolder(vscode, title);
  if (!dir) return;
  if (!valid(dir)) throw Error(t('Choose a local folder without shell separators.', 'Избери локална папка без разделители за команди.'));
  if (!await verifyFolder(id, dir)) {
    if (id === 'androidSdk') throw Error(t('Select the Android SDK root containing cmdline-tools or platforms.', 'Избери корена на Android SDK с cmdline-tools или platforms.'));
    throw Error(t('Expected file in this folder', 'Очакван файл в тази папка') + ' · ' + probes[id].join(' / '));
  }
  if (await approved(vscode, title, dir + '\n\n' +
    t('Only use a trusted installation. Mobile Workbench will run tools from this folder across local projects. System PATH stays unchanged.',
      'Използвай само доверена инсталация. Mobile Workbench ще стартира инструменти от тази папка за всички локални проекти. Системният PATH се запазва.'),
  t('Save folder', 'Запази папката'))) await remember(id, dir);
}

async function prepare(vscode, selected, t, lang) {
  const ops = [], links = new Set();
  for (const { id, op } of selected) {
    if (op.url) {
      if (links.has(op.url)) continue;
      links.add(op.url);
    }
    if (op.compiler) {
      const cwd = path.join(os.tmpdir(), 'mobile-workbench-swift-' + crypto.randomUUID());
      const output = path.join(cwd, exe('FocusDemo'));
      const run = { file: output, args: [lang === 'bg' ? 'bg' : 'en'] };
      ops.push({ file: op.compiler, args: [demoSource, '-o', output], demo: { cwd, run } });
    } else if (op.clone) {
      const parent = await pickFolder(vscode, t('Choose a parent folder for a new flutter directory', 'Избери къде да се създаде папка flutter'));
      if (!parent) return;
      if (!valid(parent) || (windows && /\s/.test(parent))) {
        throw Error(t('Choose a local path without special characters or spaces.', 'Избери локален път без специални знаци и интервали.'));
      }
      const target = path.join(parent, 'flutter');
      if (await fs.lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error; })) {
        throw Error(t('Destination exists. Select another folder or configure the SDK path.', 'Папката съществува. Избери друга или настрой пътя до SDK.') + '\n' + target);
      }
      ops.push({ file: op.clone, args: ['clone', '--branch', 'stable', 'https://github.com/flutter/flutter.git', target], flutter: target });
    } else {
      const batch = op.sdkPackage && ops.find(step => step.sdkPackage);
      if (batch) {
        batch.args.push(op.args.at(-1));
        batch.expected.push(id);
      } else ops.push(op.sdkPackage ? { ...op, expected: [id] } : op);
    }
  }
  return ops;
}

function launch(vscode, step, settings) {
  const { file, args } = step;
  let processTask;
  if (windows && /\.bat$/i.test(file)) {
    // All .bat arguments are fixed SDK component IDs or switches. A constant
    // launcher keeps separators such as ';' out of PowerShell source code.
    if (!valid(file) || args.some(arg => !/^[\w.,;=/-]+$/.test(arg))) throw Error('SDK · ' + file);
    const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    processTask = new vscode.ProcessExecution(shell, ['-NoLogo', '-NoProfile', '-Command',
      "$a = $env:MW_ARGS.Split(' '); & $env:MW_FILE @a; exit $LASTEXITCODE"
    ], { ...settings, env: { ...settings.env, MW_FILE: file, MW_ARGS: args.join(' ') } });
  } else processTask = new vscode.ProcessExecution(file, args, settings);
  const id = crypto.randomUUID();
  const task = new vscode.Task({ type: 'mobileWorkbenchSetup', id }, vscode.TaskScope.Workspace,
    [path.basename(file), ...args.slice(0, 3)].join(' '), 'Mobile Workbench', processTask, []);
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, focus: true };
  return new Promise((resolve, reject) => {
    let execution;
    const finish = (event, code) => {
      if (event.execution !== execution && event.execution.task.definition.id !== id) return;
      cleanup();
      resolve(code);
    };
    const processEnd = vscode.tasks.onDidEndTaskProcess(event => finish(event, event.exitCode));
    const taskEnd = vscode.tasks.onDidEndTask(event => finish(event));
    function cleanup() { processEnd.dispose(); taskEnd.dispose(); }
    Promise.resolve().then(() => vscode.tasks.executeTask(task)).then(value => {
      execution = value;
    }, error => { cleanup(); reject(error); });
  });
}

// Only the packaged Swift sample can use this route. Never execute a binary
// from a project folder. Use a fresh private directory and remove only our
// output, leaving any unexpected files for the user to inspect.
async function swiftDemo(vscode, step, t) {
  const { cwd, run } = step.demo;
  const expected = path.join(await fs.realpath(os.tmpdir()), path.basename(cwd));
  const isolated = async () => (await fs.lstat(cwd)).isDirectory() && await fs.realpath(cwd) === expected;
  const settings = { cwd, env: { PATH: [path.dirname(step.file), process.env.PATH].filter(Boolean).join(path.delimiter) } };
  const failure = t('Unable to verify the temporary Swift demo output.', 'Неуспешна проверка на временния конзолен пример.');
  if (!valid(cwd) || !valid(step.file) || !valid(demoSource)) throw Error(failure);
  await fs.mkdir(cwd, { mode: 0o700 });
  try {
    if (!await isolated()) throw Error(failure);
    const result = await launch(vscode, step, settings);
    if (result !== 0) return result;
    if (!vscode.workspace.isTrusted) return;
    if (!await isolated() || !(await fs.lstat(run.file)).isFile()) throw Error(failure);
    return await launch(vscode, run, settings);
  } finally {
    if (await isolated()) {
      await fs.unlink(run.file).catch(error => { if (error.code !== 'ENOENT') throw error; });
      await fs.rmdir(cwd).catch(() => {
        void vscode.window.showWarningMessage(t('Temporary compiler files remain in ', 'Останаха временни файлове в ') + cwd);
      });
    }
  }
}

async function execute(vscode, steps, host, t) {
  const env = toolEnvironment(host.found);
  for (const step of steps) {
    if (!vscode.workspace.isTrusted) return;
    const scoped = step.file === host.sdkmanager || step.file === host.avdmanager ||
      step.file === host.cli || step.file === host.found.flutter || step.file === host.found.xcode || step.file === '/usr/bin/xcrun';
    const result = step.demo ? await swiftDemo(vscode, step, t) :
      await launch(vscode, step, { cwd: home, env: scoped ? env : {} });
    if (result !== 0) {
      throw Error(path.basename(step.file) + ' · ' +
        t('Setup stopped. Check the task terminal and retry the remaining steps.',
          'Настройката спря. Провери терминала на задачата и опитай отново с оставащите стъпки.'));
    }
    if (step.expected) {
      // Some legacy SDK launchers exit successfully even when package arguments
      // were split or a requested package could not be installed.
      const current = await inspect();
      const missing = step.expected.filter(id => !current.found[id]);
      if (missing.length) {
        const ids = step.args.slice(-step.expected.length).filter((_, index) => missing.includes(step.expected[index]));
        throw Error(t('SDK check failed. Review the terminal, SDK directory and licenses before retrying.',
          'Неуспешна проверка на SDK. Провери терминала, папката на SDK и лицензите преди нов опит.') + '\n' +
          host.sdk + '\n' + ids.join(', '));
      }
    }
    if (step.flutter) {
      if (!await file(path.join(step.flutter, probes.flutter[0]))) throw Error('Flutter SDK · ' + step.flutter);
      await remember('flutter', step.flutter);
    }
  }
  void vscode.window.showInformationMessage(steps.length === 1 && steps[0].demo ?
    t('Focus console checks passed. See the timer and task summary in the terminal.',
      'Конзолният тест на Focus мина успешно. Виж таймера и задачите в терминала.') :
    t('Setup commands finished. Refresh the checklist. Restart VS Code after system PATH changes.',
      'Командите за настройка приключиха. Опресни списъка. При системна промяна на PATH рестартирай VS Code.'));
}

async function runSetup(request, tools, lang, openTool, refresh, project) {
  const vscode = require('vscode');
  const t = say(lang);
  if (!vscode.workspace.isTrusted || vscode.env.remoteName || !['swiftui', 'compose', 'flutter', 'expo'].includes(request?.kind)) return;
  if (running) throw Error(t('Finish or stop the current setup task first.', 'Първо завърши или спри текущата настройка.'));
  if (request.health === 'isolate' && !request.ids && !request.path && windows && !isolation) {
    const choice = await chooseIsolation(vscode, valid, t, process.platform);
    if (!choice) return;
    normalPaths = overrides;
    isolation = choice;
    return applyPaths({ ...normalPaths, ...choice.folders });
  }
  if (request.health === 'detach' && !request.ids && !request.path) return releaseIsolation();
  if (isolation && request.health && request.health !== 'check') return;
  const host = await inspect();
  const plan = buildPlans(host, tools, lang)[request.kind];
  if (request.health !== undefined) {
    if (request.ids || request.path || !['check', 'save', 'apply', 'reset', 'remove'].includes(request.health)) return;
    if (request.health === 'check') {
      const report = await checkHealth(vscode, host, request.kind, project, toolEnvironment(host.found), t);
      if (report) reports.set(request.kind, { key: reportKey(lang, host, project), report });
    } else {
      const values = await changeProfiles({ vscode, state, host, plan, kind: request.kind, mode: request.health,
        overrides, valid, verify: verifyFolder, t });
      if (values) await applyPaths(values);
    }
    return;
  }
  if (request.path) {
    if (isolation) throw Error(t('Stop using isolated SDKs before changing global paths.', 'Изключи изолираните SDK преди промяна на глобалните пътища.'));
    const entry = plan.paths.find(item => item.id === request.path);
    if (entry) return configurePath(vscode, entry, t);
    return;
  }
  const { ids } = request;
  if (!Array.isArray(ids) || !ids.length || ids.length > plan.items.length) return;
  const selected = plan.items.filter(item => ids.includes(item.id));
  if (selected.length !== ids.length) return;
  const ops = await prepare(vscode, selected, t, lang);
  if (!ops) return;
  const steps = ops.filter(op => op.file);
  const describe = step => step.url || (step.tool ? 'VS Code · ' + step.extension :
    [step.file, ...step.args].map(arg => /[\s;"]/.test(arg) ? '"' + arg.replaceAll('"', '\\"') + '"' : arg).join(' '));
  const detail = [
    selected.map(item => item.title).join(' · '),
    ...ops.flatMap(op => op.demo ? [describe(op), describe(op.demo.run)] : [describe(op)]),
    selected.find(item => item.op.compiler)?.detail,
    selected.find(item => item.id === 'ndk' && item.op.file)?.detail,
    selected.find(item => item.id === 'avd' && item.op.file)?.detail,
    steps.some(step => !step.demo) && t('These commands may download dependencies, change system tools or request administrator access. Review licenses in the terminal. Stop the task to cancel remaining commands.',
      'Командите могат да теглят зависимости, да променят системни инструменти или да поискат администраторски достъп. Прегледай лицензите в терминала. Спирането на задачата отменя оставащите команди.'),
    steps.some(step => step.flutter) && t('Save the new Flutter SDK folder for Mobile Workbench after cloning.', 'Запази папката на Flutter SDK за Mobile Workbench след клонирането.'),
    selected.some(item => ['codex', 'claude'].includes(item.id)) && t('Sign in only in the provider’s extension. AI services may send code to their provider and incur charges.',
      'Влез само от разширението на доставчика. AI услугите могат да изпращат код към него и да водят до такси.')
  ].filter(Boolean).join('\n\n');
  if (!await approved(vscode, t('Review the selected setup steps', 'Прегледай избраните стъпки'), detail,
    steps.length ? t('Run selected steps', 'Изпълни избраните стъпки') : t('Continue', 'Продължи'))) return;
  for (const op of ops) {
    if (op.tool) await openTool(op.tool);
    if (op.url) await vscode.env.openExternal(vscode.Uri.parse(op.url));
  }
  if (!steps.length) return;
  reports.clear();
  running = true;
  // Long downloads run in native, cancellable VS Code tasks. Keep the webview
  // responsive and refresh discovery even if an earlier installer failed.
  void execute(vscode, steps, host, t).finally(async () => {
    running = false;
    await refresh?.();
  }).catch(error => vscode.window.showErrorMessage('Mobile Workbench · ' + error.message));
}

module.exports = { initSetup, setupPlans, runSetup, isSettingUp: () => running };

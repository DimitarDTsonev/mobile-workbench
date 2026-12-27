'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { contains, validateFolder } = require('./projects');
const { flutterNdk, hasNdk, ndkTag } = require('./setup-plans');

// Official matrices and the assumptions used below are documented in docs/environment.md.
const minimumGradle = new Map([
  ['8.0','8.0'], ['8.1','8.0'], ['8.2','8.2'], ['8.3','8.4'], ['8.4','8.6'],
  ['8.5','8.7'], ['8.6','8.7'], ['8.7','8.9'], ['8.8','8.10.2'], ['8.9','8.11.1'],
  ['8.10','8.11.1'], ['8.11','8.13'], ['8.12','8.13'], ['8.13','8.13'],
  ['9.0','9.1.0'], ['9.1','9.3.1'], ['9.2','9.4.1'], ['9.3','9.5.0'], ['9.4','9.6.0'], ['9.5','9.6.0']
]);
const runtimeGradle = new Map([
  [17,'7.3'], [18,'7.5'], [19,'7.6'], [20,'8.3'], [21,'8.5'], [22,'8.8'], [23,'8.10'],
  [24,'8.14'], [25,'9.1'], [26,'9.4'], [27,'9.8']
]);

function atLeast(version, minimum) {
  const values = version.split('.').map(Number);
  for (const [index, n] of minimum.split('.').map(Number).entries()) {
    const current = values[index] ?? 0;
    if (current !== n) return current > n;
  }
  return true;
}

function readAndroidVersion(input) {
  const gradle = input.wrapper?.match(/^\s*distributionUrl\s*=\s*[^\r\n]*\/gradle-([\d]+(?:\.[\d]+){1,2})-(?:bin|all)\.zip\s*$/m)?.[1];
  const text = input.scripts.map(s => s.replace(/^\s*(?:\/\/|#).*$/gm, '')).join('\n');
  const agp = text.match(/(?:["']com\.android\.(?:application|library)["']\s*\)?\s*version\s*\(?\s*["']|com\.android\.tools\.build:gradle:|^\s*agp\s*=\s*["'])(\d+\.\d+(?:\.\d+)?)["']/m)?.[1];
  const api = text.match(/\bcompileSdk(?:Version)?\s*(?:=|\()?\s*(\d{2,3})\b/)?.[1];
  const buildTools = text.match(/\bbuildToolsVersion\s*(?:=|\()?\s*["'](\d+\.\d+\.\d+)["']/)?.[1];
  return { gradle, agp, api, buildTools };
}

async function safeText(root, relative) {
  try {
    let file = root;
    for (const part of relative.split('/')) {
      file = path.join(file, part);
      if ((await fs.lstat(file)).isSymbolicLink()) return '';
    }
    const meta = await fs.lstat(file);
    if (!meta.isFile() || meta.size > 256 * 1024 || meta.nlink !== 1 || !contains(await fs.realpath(root), await fs.realpath(file))) return '';
    return await fs.readFile(file, 'utf8');
  } catch { return ''; }
}

// Read only conventional Gradle declarations. Never evaluate build scripts or run a wrapper.
async function androidProject(project, kind) {
  if (!project) return kind === 'compose' ? { gradle: '8.13', agp: '8.11.1', api: '36', buildTools: '35.0.0', sample: true } : {};
  const prefix = kind === 'flutter' ? 'android/' : '';
  const names = ['build.gradle', 'settings.gradle', 'app/build.gradle'].flatMap(n => [n + '.kts', n]);
  const scripts = await Promise.all([...names, 'gradle/libs.versions.toml'].map(name => safeText(project.dir, prefix + name)));
  const wrapper = await safeText(project.dir, prefix + 'gradle/wrapper/gradle-wrapper.properties');
  const config = readAndroidVersion({ wrapper, scripts });
  if (kind === 'flutter') {
    // Restrict NDK inference to a single, unambiguous declaration in the app module.
    const app = scripts.filter((source, i) => source && names[i]?.startsWith('app/'));
    if (app.length === 1) {
      const source = app[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');
      const lines = source.split(/\r?\n/).filter(line => /^\s*ndkVersion\b/.test(line));
      const match = lines.length === 1 &&
        lines[0].match(/^\s*ndkVersion\s*(?:[=(]\s*)?(?:["'](\d{1,3}\.\d{1,3}\.\d{1,10})["']|(flutter\.ndkVersion))\s*\)?\s*;?\s*$/);
      if (match) config.ndk = match[1] || match[2];
    }
  }
  return config;
}

function commands(host, kind) {
  const tools = host.found;
  const list = [];
  const add = (file, id, ...args) => {
    if (typeof file === 'string' && path.isAbsolute(file) && !/[\x00-\x1f]/.test(file)) list.push({ id, file, args });
  };
  if (kind === 'compose' || kind === 'flutter') {
    add(tools.java, 'java', '-version');
    add(tools.adb, 'adb', 'version');
    add(tools.emulator, 'acceleration', '-accel-check');
  }
  if (kind === 'flutter') {
    add(tools.git, 'git', '--version');
    add(tools.flutter, 'flutter', '--version');
  }
  if (kind === 'swiftui') add(tools.swift, 'swift', '--version');
  if (kind === 'expo') add(tools.node, 'node', '--version');
  if (host.platform === 'darwin' && ['flutter', 'swiftui'].includes(kind)) {
    add(tools.xcode, 'xcode', '-version');
    add(tools.xcode, 'firstLaunch', '-checkFirstLaunchStatus');
  }
  return list;
}

function checkCommand({ file, args }, environment, signal) {
  const env = { ...process.env, ...environment, CI: 'true', FLUTTER_SUPPRESS_ANALYTICS: 'true' };
  const options = { cwd: os.homedir(), env, windowsHide: true, timeout: 12000, maxBuffer: 128 * 1024, signal };
  if (process.platform === 'win32' && /\.bat$/i.test(file)) {
    if (!process.env.SystemRoot || /[%!^&|<>"]/.test(file) || args.length !== 1 || args[0] !== '--version') return;
    env.MW_HEALTH_FILE = file;
    file = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '& $env:MW_HEALTH_FILE --version; exit $LASTEXITCODE'];
  }
  return new Promise(resolve => {
    const child = execFile(file, args, options, (error, stdout, stderr) => {
      resolve(error ? undefined : (stdout + '\n' + stderr).trim());
    });
    child.stdin?.end();
  });
}

function versions(results) {
  const match = (key, re) => results[key]?.match(re)?.[1];
  return {
    java: match('java', /\bjavac\s+(\d+(?:\.\d+){0,3})/i),
    swift: match('swift', /\bswift version\s+(\d+(?:\.\d+){0,3})/i),
    xcode: match('xcode', /\bXcode\s+(\d+(?:\.\d+){0,3})/),
    flutter: match('flutter', /\bFlutter\s+(\d+(?:\.\d+){1,3})/),
    git: match('git', /\bgit version\s+(\d+(?:\.\d+){1,3})/),
    node: match('node', /^v(\d+(?:\.\d+){1,3})\b/m),
    adb: match('adb', /^Version\s+(\d+(?:\.\d+){1,3})\b/im) || match('adb', /Bridge version\s+(\d+(?:\.\d+){1,3})/i)
  };
}

async function diskInfo(root) {
  try {
    const volume = await fs.statfs(root);
    return volume.bavail * volume.bsize / 1024 ** 3;
  } catch { return undefined; }
}

const present = async file => !!(await fs.stat(file).catch(() => undefined))?.isFile();

async function buildReport({ host, kind, project, t, results, android, disk = diskInfo }) {
  const rows = [];
  const row = (label, value, level, detail = '', fix) => rows.push({ label, value, level, detail, fix });
  const found = host.found;
  const ver = versions(results);
  const mac = host.platform === 'darwin';
  const unavailable = t('Unavailable', 'Недостъпно');
  const missing = t('Missing', 'Липсва');
  const unknown = t('Check manually', 'Провери ръчно');
  const retry = t('The version check failed. Verify the selected tool and check again.',
    'Версията не се прочете. Провери избрания инструмент и опитай отново.');
  const detected = t('Detected', 'Открито');
  const pathFix = id => ({ path: id });
  const setup = id => ({ ids: [id] });
  const version = (label, key, repair, change, optional = false) => {
    if (ver[key]) row(label, ver[key], 'ok');
    else row(label, found[key] ? unavailable : missing, optional ? 'note' : 'issue', found[key] ? retry :
      optional ? t('Optional for this workflow.', 'По избор за тази задача.') :
        t('Review the setup step, then check again.', 'Прегледай настройката и провери отново.'),
    found[key] && change ? pathFix(change) : setup(repair));
  };
  const isAndroid = kind === 'compose' || kind === 'flutter';
  if (kind === 'swiftui' && !mac) {
    row('SwiftUI', t('Local preview', 'Локален преглед'), 'note',
      t('Try supported SwiftUI controls here. Use Devices for an iPhone build on a Mac runner.',
        'Пробвай поддържаните SwiftUI контроли тук. От „Устройства“ стартирай компилация за iPhone на отдалечен Mac.'), { tab: 'devices' });
    version('Swift CLI', 'swift', 'swiftSDK', 'swift', true);
    if (host.platform === 'win32' && found.swift && !found.cpp) row('MSVC · Windows SDK', unknown, 'note',
      t('Check the C++ toolchain before trying the console demo.', 'Провери инструментите за C++ преди конзолния тест.'), setup('cpp'));
  }
  if (mac && (kind === 'swiftui' || kind === 'flutter')) {
    version('Xcode', 'xcode', 'xcode', 'xcode');
    if (found.xcode && results.firstLaunch === undefined) row('Xcode', unknown, 'issue',
      t('Open Xcode, finish setup and review pending licenses.', 'Отвори Xcode, завърши настройката и прегледай лицензите.'), setup('xcode'));
    if (kind === 'swiftui' && found.swift) version('Swift', 'swift', 'xcode', 'swift');
    if (!found.simulator) row('iOS Simulator', missing, 'note', t('Add a runtime to test on a virtual iPhone.',
      'Добави среда за тестване с виртуален iPhone.'), setup('simulator'));
    if (kind === 'flutter' && !found.pod) row('CocoaPods', missing, 'note',
      t('Some Flutter plugins need CocoaPods.', 'Някои пакети за Flutter изискват CocoaPods.'), setup('pods'));
  }
  if (kind === 'expo') {
    version('Node.js', 'node', 'node');
    if (found.node && !found.npx) row('npx', missing, 'issue', t('Check npm and your PATH before opening the Expo CLI.',
      'Провери npm и PATH преди Expo CLI.'), setup('node'));
  }
  if (kind === 'flutter') {
    version('Git', 'git', 'git');
    version('Flutter', 'flutter', 'flutterSDK', 'flutter');
    if (found.flutter) row('Flutter Doctor', unknown, 'note', t('Check the JDK used by Flutter, SDKs, devices and permissions.',
      'Провери JDK, който използва Flutter, SDK, устройствата и правата.'), setup('flutterSDK'));
  }
  if (isAndroid) {
    const { gradle, agp, api, buildTools } = android;
    const series = agp?.split('.').slice(0, 2).join('.');
    const minGradle = minimumGradle.get(series);
    const java = Number(ver.java?.split('.')[0]);
    const minJavaGradle = runtimeGradle.get(java);
    if (!ver.java) version('JDK', 'java', 'jdk', 'jdk');
    else if (minGradle && java < 17) row('JDK', ver.java, 'issue',
      t('Choose JDK 17 for this Android Gradle Plugin.', 'Избери JDK 17 за тази версия на Android Gradle Plugin.'), pathFix('jdk'));
    else if (gradle && minJavaGradle && !atLeast(gradle, minJavaGradle)) row('JDK', ver.java, 'issue',
      t('This Java runtime needs Gradle ', 'Тази Java изисква Gradle ') + minJavaGradle +
      t(' or later. Select a compatible JDK.', ' или по-нова версия. Избери съвместим JDK.'), pathFix('jdk'));
    else if (java > 27 || !minGradle || !gradle) row('JDK', ver.java, 'note',
      t('Confirm compatibility with your Gradle version.', 'Провери съвместимостта с твоята версия на Gradle.'), pathFix('jdk'));
    else row('JDK', ver.java, 'ok');
    if (!minGradle || !gradle) row('AGP · Gradle', [agp, gradle].filter(Boolean).join(' · ') || unknown, 'note',
      t('Check versions in your build files. Dynamic declarations and custom wrappers require manual review.',
        'Провери версиите във файловете за компилация. Динамични стойности и нестандартни конфигурации изискват ръчен преглед.'));
    else {
      const compatible = atLeast(gradle, minGradle);
      row('AGP · Gradle', agp + ' · ' + gradle, compatible ? 'ok' : 'issue',
        t('Minimum wrapper version ', 'Минимална версия на Gradle Wrapper ') + minGradle +
        (compatible ? '' : t('. Update gradle-wrapper.properties and its checksum.', '. Обнови gradle-wrapper.properties и контролната сума.')));
    }
    const sdk = found.androidSdk;
    if (!sdk) row('Android SDK', missing, 'issue',
      t('Choose an SDK folder or use the setup steps to install it.', 'Избери папка на SDK или използвай стъпките за инсталация.'), pathFix('androidSdk'));
    else {
      const expected = api || '36';
      const fallback = kind === 'compose' ? '35.0.0' : '36.0.0';
      const build = buildTools || (series === '8.11' ? '35.0.0' : fallback);
      const platform = await present(path.join(sdk, 'platforms', 'android-' + expected, 'android.jar'));
      const compiler = await present(path.join(sdk, 'build-tools', build, host.platform === 'win32' ? 'aapt2.exe' : 'aapt2'));
      const hint = t('Workbench preset. Verify the project requirement.', 'Предложение на Workbench. Провери изискванията на проекта.');
      const platformFix = expected === '36' ? setup('api36') : pathFix('androidSdk');
      row('Android API ' + expected, platform ? detected : missing, !api ? 'note' : platform ? 'ok' : 'issue',
        !api ? hint : platform ? '' : t('Install the SDK platform or choose a different SDK.', 'Добави платформата или избери друго SDK.'),
        platform ? undefined : platformFix);
      const buildKnown = !!buildTools || series === '8.11';
      row('Build Tools ' + build, compiler ? detected : missing, !buildKnown ? 'note' : compiler ? 'ok' : 'issue',
        !buildKnown ? hint : compiler ? '' : t('Add the required Build Tools in SDK Manager.', 'Добави нужните Build Tools чрез SDK Manager.'),
        compiler ? undefined : (build === fallback ? setup(kind === 'compose' ? 'build35' : 'build36') : pathFix('androidSdk')));
      if (kind === 'flutter') {
        const usesDefault = !project || android.ndk === 'flutter.ndkVersion';
        const revision = usesDefault ? (ver.flutter === '3.50.4' ? flutterNdk : undefined) : android.ndk;
        if (!revision) row('Android NDK', unknown, 'note',
          t('Check ndkVersion in android/app and the Flutter SDK. Native plugins may have additional requirements.',
            'Провери ndkVersion в android/app и във Flutter SDK. Нативните пакети може да имат допълнителни изисквания.'));
        else {
          const supported = ndkTag(host.platform, host.arch, revision);
          const installed = await hasNdk(sdk, host.platform, host.arch, revision, present);
          const preset = revision === flutterNdk;
          const detail = !supported ? t('Check host support for this NDK release.', 'Провери дали тази версия на NDK поддържа системата.') :
            installed ? t('Found source.properties and Clang.', 'Открити са source.properties и Clang.') :
            preset ? t('Install before building for Android if Gradle cannot download it.', 'Инсталирай преди компилация за Android, ако Gradle не успява да го изтегли.') :
            t('In SDK Manager, choose SDK Tools → Show Package Details and install this NDK version.',
              'В SDK Manager избери SDK Tools → Show Package Details и инсталирай тази версия на NDK.');
          row('Android NDK ' + revision, !supported ? unknown : installed ? detected : missing,
            installed ? 'ok' : 'note', detail,
            installed || !supported ? undefined : preset ? setup('ndk') : pathFix('androidSdk'));
        }
      }
      if (series === '8.11' && Number(api) > 36) row('compileSdk', api, 'issue',
        t('AGP 8.11 supports API levels through 36. Review the project plugin version.', 'AGP 8.11 поддържа до API 36. Провери версията на плъгина.'));
      const evidence = await fs.stat(path.join(sdk, 'licenses/android-sdk-license')).catch(() => undefined);
      const record = evidence?.isFile() && evidence.size > 0;
      row(t('SDK licenses', 'Лицензи за SDK'), record ? t('Local record', 'Локален запис') : unknown, 'note',
        t('Only the SDK manager can confirm pending terms. Review them interactively.',
          'Провери оставащите условия в SDK Manager и отговори в терминала.'), setup('licenses'));
    }
    version('ADB', 'adb', 'adb', 'androidSdk', true);
    if (found.emulator) {
      const ready = /\baccel:\s*0(?:\s|$)/i.test(results.acceleration || '');
      row(t('Acceleration', 'Ускорение'), ready ? detected : unknown, ready ? 'ok' : 'note',
        ready ? '' : t('Check virtualization or test on a USB phone.', 'Провери виртуализацията или използвай телефон през USB.'),
        ready ? undefined : setup('acceleration'));
    } else row('Android Emulator', missing, 'note', t('Optional when using a physical phone.', 'По избор при физически телефон.'), setup('emulator'));
  }
  const locations = [[project?.dir || os.homedir(), t('Free space', 'Свободно място')]];
  if (isAndroid && found.androidSdk) locations.push([found.androidSdk, t('Free space · SDK', 'Свободно място · SDK')]);
  if (host.platform === 'win32' && project?.dir) {
    // Tooling may still write to the user's home drive with SDKs on another volume.
    const home = os.homedir();
    const volume = dir => path.win32.parse(dir).root.toLowerCase();
    if (locations.every(([dir]) => volume(dir) !== volume(home))) {
      locations.push([home, t('Free space · user profile', 'Свободно място · потребителски профил')]);
    }
  }
  for (const [dir, label] of locations) {
    const available = await disk(dir);
    const low = available < 8;
    row(label, Number.isFinite(available) ? available.toFixed(1) + ' GiB' : unknown, low || !Number.isFinite(available) ? 'note' : 'ok',
      low ? t('Less than 8 GiB free. Allow extra space for SDK images and build caches.',
        'Свободни са под 8 GiB. Осигури място за образите и кеша при компилация.') : '');
  }
  return rows;
}

async function checkHealth(vscode, host, kind, active, env, t, run = checkCommand) {
  const project = active?.kind === kind && !active.sample && !active.loose ? active : undefined;
  const steps = commands(host, kind);
  const android = ['compose', 'flutter'].includes(kind);
  const detail = [
    project?.dir || os.homedir(),
    project?.dir && host.platform === 'win32' && os.homedir(),
    t('Read available disk space', 'Проверка на свободното място') +
      (android ? t(', SDK license file status and Gradle declarations. No build scripts or license prompts.', ', записи за лицензи на SDK и настройки на Gradle. Без скриптове за компилация и без приемане на лицензи.') : '.'),
    kind === 'flutter' && t('Check the Android NDK version declared by the app and look for the matching compiler.',
      'Проверка на зададената в приложението версия на Android NDK и на съответния компилатор.'),
    ...steps.map(step => [step.file, ...step.args].join(' ')),
    steps.length && t('Run only tools you trust. SDKs may initialize files or download dependencies.',
      'Изпълнявай само доверени инструменти. SDK могат да създават файлове или да свалят зависимости.')
  ].filter(Boolean).join('\n\n');
  const confirm = t('Check now', 'Провери сега');
  const trusted = () => vscode.workspace.isTrusted && !vscode.env.remoteName;
  if (!trusted() || await vscode.window.showWarningMessage(t('Check the development environment?', 'Да проверя ли средата за разработка?'),
    { modal: true, detail }, confirm) !== confirm || !trusted()) return;
  if (project) {
    const roots = (vscode.workspace.workspaceFolders || []).filter(w => w.uri.scheme === 'file').map(w => w.uri.fsPath);
    await validateFolder(project.dir, roots);
  }
  const progress = { location: vscode.ProgressLocation.Notification, cancellable: true, title: t('Environment check', 'Проверка на средата') };
  return vscode.window.withProgress(progress, async (reporter, token) => {
    const stop = new AbortController();
    const listener = token.onCancellationRequested(() => stop.abort());
    try {
      const results = {};
      for (const step of steps) {
        if (token.isCancellationRequested || !trusted()) return;
        reporter.report({ message: path.basename(step.file) });
        results[step.id] = await run(step, env, stop.signal);
      }
      if (token.isCancellationRequested || !trusted()) return;
      const config = android && await androidProject(project, kind);
      const rows = await buildReport({ host, kind, project, t, results, android: config });
      if (!token.isCancellationRequested && trusted()) return { rows, at: Date.now(), cpu: os.arch(), ram: (os.totalmem() / 1024 ** 3).toFixed(1) };
    } finally { listener.dispose(); }
  });
}

module.exports = { checkHealth, buildReport, commands, readAndroidVersion, androidProject, atLeast };

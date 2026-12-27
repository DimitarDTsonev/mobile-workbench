'use strict';

// The webview gets labels and IDs only. Rebuild the plan in the extension host
// before approval so a message cannot introduce a package, URL or executable.
const path = require('node:path');
const catalog = require('./catalog');

const urls = {
  cli: 'https://developer.android.com/tools/agents/android-cli/download',
  sdk: 'https://developer.android.com/tools/sdkmanager',
  ndk: 'https://developer.android.com/studio/projects/install-ndk',
  virtual: 'https://developer.android.com/studio/run/managing-avds',
  accel: 'https://developer.android.com/studio/run/emulator-acceleration',
  swift: 'https://www.swift.org/install/windows/',
  swiftLinux: 'https://www.swift.org/install/linux/',
  xcode: 'https://apps.apple.com/app/xcode/id497799835',
  ios: 'https://developer.apple.com/xcode/system-requirements/',
  device: 'https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device',
  pods: 'https://guides.cocoapods.org/using/getting-started.html',
  flutter: 'https://docs.flutter.dev/install/with-vs-code',
  git: 'https://git-scm.com/downloads',
  expo: 'https://docs.expo.dev/get-started/start-developing/'
};
// Frozen sample preset. Never construct installation arguments from Gradle or webview data.
const flutterNdk = '28.2.13676358';
const packageIds = {
  api36: 'platforms;android-36', build35: 'build-tools;35.0.0', build36: 'build-tools;36.0.0',
  adb: 'platform-tools', emulator: 'emulator', commandLine: 'cmdline-tools;latest',
  ndk: 'ndk;' + flutterNdk, cmake: 'cmake;3.22.1'
};

// macOS universal binaries use the x86_64 tag on Apple Silicon too.
// The first native Linux ARM64 host toolchain is r31.
function ndkTag(platform, arch, revision) {
  if (platform === 'darwin') return 'darwin-x86_64';
  if (platform === 'win32') return 'windows-x86_64';
  if (platform === 'linux' && arch === 'arm64') return parseInt(revision, 10) >= 31 ? 'linux-arm64' : undefined;
  if (platform === 'linux') return 'linux-x86_64';
}

async function hasNdk(sdk, platform, arch, revision, file) {
  const tag = ndkTag(platform, arch, revision);
  if (!tag || !sdk || !path.isAbsolute(sdk) || !/^\d{1,3}\.\d{1,3}\.\d{1,10}$/.test(revision)) return false;
  const dir = path.join(sdk, 'ndk', revision);
  return await file(path.join(dir, 'source.properties')) &&
    file(path.join(dir, 'toolchains/llvm/prebuilt', tag, 'bin', platform === 'win32' ? 'clang.exe' : 'clang'));
}
function command(file, ...args) { return { file, args }; }
function guide(url) { return { url }; }

function buildPlans(host, tools, lang) {
  const t = (en, bg) => lang === 'bg' ? bg : en;
  const install = t('Install', 'Инсталирай');
  const open = t('Open', 'Отвори');
  const check = t('Check', 'Провери');
  const build = t('Build tools', 'Компилация');
  const device = t('Device testing', 'Устройства');
  const editor = t('Editor', 'Редактор');
  const ai = t('Optional AI', 'AI по избор');
  const mac = host.platform === 'darwin';
  const windows = host.platform === 'win32';
  const { winget, brew, apt, cli, sdkmanager, avdmanager, sdk, abi, found, locations } = host;
  const byKey = new Map(tools.map(tool => [tool.key, tool]));
  const sources = new Map(catalog.tools.map(tool => [tool.key, tool]));
  const win = (id, ...args) => winget && command(winget, 'install', '--id', id, '--exact', '--source', 'winget', ...args);
  const homebrew = (...args) => brew && command(brew, 'install', ...args);
  const debian = (...packages) => apt && command('/usr/bin/sudo', '/usr/bin/apt-get', 'install', ...packages);
  function item(id, group, title, detail, ready, recommended, op, label = install) {
    const action = op.url ? t('Guide ↗', 'Указания ↗') : label;
    return { id, group, title, detail, ready: Boolean(ready), recommended: Boolean(recommended && !ready), action, op };
  }
  function tool(id, group, recommended, override, detail) {
    const meta = sources.get(id);
    const status = byKey.get(id);
    const ready = !!(status?.installed || found[meta.runtime]);
    const verify = id === 'jdk' || id === 'swiftSDK';
    const installed = found[meta.runtime] && (verify ? command(found[meta.runtime], '-version') :
      id === 'studio' && command(found[meta.runtime]));
    const op = meta.id ? { tool: id, extension: meta.id } : ready ? installed || guide(meta.link) :
      override || (meta.winget && win(meta.winget)) || guide(meta.link);
    return item(id, group, status?.title || meta.title, detail || status?.info || meta.info, ready, recommended, op,
      ready ? verify ? check : open : op.file === winget && winget ? 'WinGet' : install);
  }
  const agents = [tool('codex', ai, false), tool('claude', ai, false)];
  function plan(note, items, ids) {
    return { note, items: [...items, ...agents], paths: ids.map(id => ({
      id, title: { jdk: 'JDK · JAVA_HOME', swift: 'Swift', flutter: 'Flutter · FLUTTER_ROOT',
        studio: 'Android Studio', androidSdk: 'Android SDK · ANDROID_HOME', xcode: 'Xcode.app' }[id],
      value: locations[id] || t('Auto-detect', 'Автоматично')
    })) };
  }
  const xcode = [
    item('xcode', 'iOS', 'Xcode · SwiftUI', t('Install from the Mac App Store. Open Xcode to review licenses and install first-launch components.',
      'Инсталирай от Mac App Store. Отвори Xcode за преглед на лицензите и началните компоненти.'), found.xcode, true,
      found.xcode ? command('/usr/bin/open', locations.xcode) : guide(urls.xcode), open),
    item('simulator', 'iOS', 'iOS Simulator', t('After opening Xcode once, download the iOS platform and simulator runtime. Allow several GB.',
      'След първото стартиране на Xcode изтегли платформата и симулатора за iOS. Предвиди няколко GB.'), found.simulator,
      found.xcode, !found.xcode ? guide(urls.ios) : found.simulator ? command('/usr/bin/xcrun', 'simctl', 'list', 'runtimes') :
        command(found.xcode, '-downloadPlatform', 'iOS'), found.simulator ? check : install),
    item('device', device, 'iPhone · Signing', t('Connect by USB, trust the Mac and enable Developer Mode. Pick your team in Signing & Capabilities.',
      'Свържи с USB, довери се на Mac и включи Developer Mode. Избери екип в Signing & Capabilities.'), false, false, guide(urls.device))
  ];
  const apple = [
    tool('swift', editor, true),
    ...mac ? xcode : [
      ...windows ? [item('cpp', build, 'Visual Studio 2022 · C++ & Windows SDK',
        t('For non-UI Swift packages. Existing installations can be modified in Visual Studio Installer. Check Community license eligibility.',
          'За Swift пакети без интерфейс. За вече инсталиран Visual Studio използвай Visual Studio Installer. Провери лиценза за Community.'),
        found.cpp, false, !found.cpp && win('Microsoft.VisualStudio.2022.Community', '--custom',
          '--add Microsoft.VisualStudio.Component.Windows11SDK.22621 --add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 --add Microsoft.VisualStudio.Component.VC.Tools.ARM64') || guide(urls.swift))] : [],
      tool('swiftSDK', build, false, !windows && guide(urls.swiftLinux),
        t('Optional compiler for Swift packages. It cannot build SwiftUI or iPhone apps on this computer.',
          'Компилатор по избор за Swift пакети. На този компютър не компилира SwiftUI и приложения за iPhone.')),
      item('swiftDemo', build, 'Focus · Swift CLI', found.swiftc ?
        t('Compile and run the timer and task checks in the terminal. Console only, without SwiftUI or an iOS build.',
          'Компилирай и тествай таймера и задачите в терминала. Само конзолен пример без SwiftUI и iOS компилация.') :
        t('Install the Swift toolchain and refresh to test the Focus timer in the terminal. Console only.',
          'Инсталирай Swift Toolchain и опресни за тест на таймера на Focus в терминала. Само конзолен пример.'),
        false, false, found.swiftc ? { compiler: found.swiftc } : guide(windows ? urls.swift : urls.swiftLinux),
        t('Run test', 'Тествай')),
      item('mac', 'iOS', 'Xcode · macOS', t('Use a Mac to run the simulator or prepare a manual macOS workflow from Release.',
        'Използвай Mac за симулатора или подготви ръчен тест под macOS от „Издаване“.'), false, false, guide(urls.ios))
    ]
  ];

  // API 36 is the sample compileSdk. AGP 8.11 defaults to Build Tools 35.0.0.
  // Prefer existing Android Studio packages. The standalone Android CLI also
  // supports a clean installation before the SDK directory exists.
  const cliArgs = ['--no-metrics', '--sdk=' + sdk];
  const driver = (sdkmanager && found.java) || (cli && sdk);
  function sdkItem(id, title, detail, recommended, group = 'Android SDK', pkg = packageIds[id]) {
    const op = found[id] || !driver ? guide(id === 'ndk' ? urls.ndk : urls.sdk) : cli && sdk ?
      command(cli, ...cliArgs, 'sdk', 'install', pkg.replaceAll(';', '/')) : command(sdkmanager, '--install', pkg);
    if (op.file) op.sdkPackage = true;
    return item(id, group, title, detail, found[id], recommended && driver, op);
  }
  const android = [
    tool('jdk', build, true, homebrew('--cask', 'temurin@17') || debian('openjdk-17-jdk'),
      t('JDK 17 is recommended for the Android sample. Check the detected version before building.',
        'JDK 17 се препоръчва за примера за Android. Провери версията на открития JDK преди компилация.')),
    tool('studio', build, !cli && !sdkmanager && !winget, homebrew('--cask', 'android-studio'),
      t('Optional IDE. Run its setup wizard, then open Tools → SDK Manager → SDK Tools for Android SDK Command-line Tools.',
        'Среда по избор. Завърши началната настройка и избери Android SDK Command-line Tools в Tools → SDK Manager → SDK Tools.')),
    item('cli', build, 'Android CLI', t('Lightweight alternative to Android Studio for SDK and emulator setup. Restart VS Code after installation.',
      'Лека алтернатива на Android Studio за SDK и емулатор. Рестартирай VS Code след инсталацията.'), cli, !sdkmanager && !!winget,
      (!cli && win('Google.AndroidCLI')) || guide(urls.cli)),
    sdkItem('commandLine', 'Command-line Tools', t('Provides sdkmanager, license review and avdmanager. Install from Android Studio or with Android CLI.',
      'Включва sdkmanager, лицензи и avdmanager. Инсталирай от Android Studio или с Android CLI.'), true),
    sdkItem('api36', 'Android 16 · API 36', t('SDK platform used to compile the sample.', 'Платформа за компилиране на примера.'), true)
  ];
  const testing = [
    sdkItem('adb', 'Platform-Tools · ADB', t('Discover USB devices and connect to a running emulator.',
      'Засича USB устройства и свързва работещ емулатор.'), true),
    item('licenses', 'Android SDK', t('SDK licenses', 'Лицензи за SDK'),
      t('Read each license and choose your answer in the terminal.', 'Прочети всеки лиценз и отговори в терминала.'), false, false,
      sdkmanager && found.java ? command(sdkmanager, '--licenses') : guide(urls.sdk), t('Review', 'Преглед')),
    sdkItem('emulator', 'Android Emulator', t('Run a virtual Android phone on this computer.',
      'Стартирай виртуален Android телефон на този компютър.'), !!abi, device),
    item('acceleration', device, t('Hardware acceleration', 'Хардуерно ускорение'),
      t('Check virtualization support. Enable WHPX on Windows, KVM on Linux or Hypervisor on macOS.',
        'Провери виртуализацията. Използвай WHPX под Windows, KVM под Linux или Hypervisor под macOS.'), false, false,
      found.emulator ? command(found.emulator, '-accel-check') : guide(urls.accel), check)
  ];
  if (abi) {
    const image = 'system-images;android-36;google_apis;' + abi;
    testing.push(sdkItem('image', 'Google APIs · API 36 · ' + abi,
      t('System image for a virtual phone. Allow several GB.', 'Системен образ за виртуален телефон. Предвиди няколко GB.'),
      !!avdmanager && !found.avd, device, image));
    const create = avdmanager && found.java ? command(avdmanager, 'create', 'avd', '-n', 'Workbench_API_36', '-k', image) :
      cli && sdk ? command(cli, ...cliArgs, 'emulator', 'create', 'medium_phone') : undefined;
    testing.push(item('avd', device, t('Virtual phone', 'Виртуален телефон'), create?.file === cli && cli ?
      t('Android CLI creates a medium phone and may download its own system image and emulator.',
        'Android CLI създава среден телефон и може да изтегли собствен системен образ и емулатор.') :
      t('Creates Workbench_API_36 using the image above. In the terminal press Enter for default hardware.',
        'Създава Workbench_API_36 с този образ. В терминала натисни Enter за стандартен хардуер.'),
      found.avd, !!create, found.avd ? guide(urls.virtual) : create || guide(urls.virtual), t('Create', 'Създай')));
  }
  const androidPaths = ['jdk', 'androidSdk', 'studio'];
  const git = item('git', build, 'Git', t('Required by Flutter and useful for version control.',
    'Необходим за Flutter и полезен за контрол на версиите.'), found.git, true,
    found.git ? guide(urls.git) : win('Git.Git') || homebrew('git') || debian('git') || guide(urls.git));
  const flutter = [
    tool('flutter', editor, true), tool('dart', editor, false),
    git,
    ...host.platform === 'linux' ? [item('linux', build, 'curl · unzip · xz · zip · GLU',
      t('System tools and graphics library for Flutter on Linux.', 'Системни инструменти и графична библиотека за Flutter под Linux.'),
      false, false, debian('curl', 'unzip', 'xz-utils', 'zip', 'libglu1-mesa') || guide(urls.flutter))] : [],
    item('flutterSDK', build, 'Flutter SDK · Dart', found.flutter ?
      t('Run Flutter Doctor to check SDKs, devices and permissions.', 'Провери SDK, устройствата и правата чрез Flutter Doctor.') :
      brew ? t('Install the stable Flutter SDK with Homebrew.', 'Инсталирай стабилното издание на Flutter SDK чрез Homebrew.') :
      found.git ? t('Clone the stable release with Git into a new flutter folder. Workbench will remember the SDK path.',
        'Клонирай стабилната версия с Git в нова папка flutter. Workbench ще запази пътя до SDK.') :
      t('Set up Git first, then refresh to download the SDK.', 'Първо настрой Git и опресни списъка за изтегляне на SDK.'), found.flutter,
      !!(found.git || brew), found.flutter ? command(found.flutter, 'doctor', '-v') :
        homebrew('--cask', 'flutter') || (found.git ? { clone: found.git } : guide(urls.flutter)), found.flutter ? check : install),
    ...android,
    sdkItem('build36', 'Build-Tools · 36.0.0', t('For Android builds. Verify project-specific versions with Flutter Doctor.',
      'За Android компилации. Провери изискванията на проекта с Flutter Doctor.'), true),
    ndkTag(host.platform, host.arch, flutterNdk) ?
      sdkItem('ndk', 'Android NDK · ' + flutterNdk, t('Optional preinstall for Flutter 3.50.4 on Android. Allow several GB. Check ndkVersion in existing projects.',
        'По избор за Flutter 3.50.4 на Android. Предвиди няколко GB. За съществуващ проект провери ndkVersion.'), false) :
      item('ndk', 'Android SDK', 'Android NDK', t('This preset has no native compiler for this host. Review supported versions.',
        'Този пакет няма компилатор за тази система. Провери поддържаните версии.'), false, false, guide(urls.ndk)),
    sdkItem('cmake', 'CMake · 3.22.1', t('For plugins that build C or C++ code. Check the version in the plugin build file.',
      'За пакети с код на C или C++. Провери нужната версия във файла за компилация на пакета.'), false),
    ...testing,
    ...mac ? [...xcode, item('pods', 'iOS', 'CocoaPods',
      t('Used by some native Flutter plugins.', 'Необходим за част от нативните пакети във Flutter.'), found.pod, false,
      !found.pod && homebrew('cocoapods') || guide(urls.pods))] : []
  ];
  return {
    swiftui: plan(mac ? t('Xcode includes Swift and SwiftUI. Finish first launch, refresh, then add an iOS runtime.',
      'Xcode включва Swift и SwiftUI. Завърши първото стартиране, опресни и добави среда за iOS.') :
      t('Choose Run locally in Studio to try supported SwiftUI interactions without installing an SDK. Only macOS with Xcode can compile SwiftUI for iOS.',
        'В студиото избери „Стартирай локално“ за поддържаните действия в SwiftUI без допълнителен SDK. Само macOS с Xcode компилира SwiftUI за iOS.'),
      apple, mac ? ['xcode', 'swift'] : ['swift']),
    compose: plan(t('Set up a JDK and Android CLI or Studio first, then refresh to install SDK packages. The sample includes Gradle Wrapper, Compose and Material 3.',
      'Първо настрой JDK и Android CLI или Studio, после опресни за пакетите на SDK. Примерът включва Gradle Wrapper, Compose и Material 3.'),
      [tool('kotlin', editor, true), ...android,
        sdkItem('build35', 'Build-Tools · 35.0.0', t('Default for the sample’s Android Gradle Plugin 8.11.', 'Версия по подразбиране за Android Gradle Plugin 8.11.'), true),
        ...testing], androidPaths),
    flutter: plan(t('Set up Git and Flutter, refresh, then choose your target tools. Add platform folders before building the sample. Local iOS builds require macOS.',
      'Настрой Git и Flutter, опресни и избери инструменти за платформата. Добави платформените папки преди компилация. За локална iOS компилация е нужна macOS.'),
      flutter, ['flutter', ...androidPaths, ...mac ? ['xcode'] : []]),
    expo: plan(t('Create an Expo project, sign in and start Expo Go. On iPhone, use the same Expo account as the CLI. This route runs React Native apps.',
      'Създай Expo проект, влез и стартирай Expo Go. На iPhone използвай същия Expo профил като в терминала. Така се тестват React Native приложения.'),
      [tool('node', build, true), tool('expo', editor, true), tool('lint', editor, false),
        item('go', device, 'Expo Go', t('Install on the phone and scan the QR code from the terminal.',
          'Инсталирай на телефона и сканирай QR кода от терминала.'), false, false, guide(urls.expo))], [])
  };
}

module.exports = { buildPlans, flutterNdk, hasNdk, ndkTag };

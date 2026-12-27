'use strict';
const { t } = require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const windows = process.platform === 'win32';

// Only identifiers cross the webview boundary. Never execute commands provided by a project or a webview.
const swiftInstall = windows ? 'https://www.swift.org/install/windows/' : 'https://www.swift.org/install/';
const localizedTools = () => [
  {
    key: 'swift', title: t('Swift for VS Code', 'Swift за VS Code'), type: 'iOS', glyph: 'Sw', id: 'swiftlang.swift-vscode',
    before: t('.swift file', 'Файл .swift'), after: t('Completion and navigation', 'Подсказки и навигация'),
    info: t('Adds language support. Install Swift for full diagnostics. Xcode project support is limited.', 'Добавя езикова поддръжка. За пълна диагностика е нужен Swift. Поддръжката на Xcode проекти е ограничена.')
  },
  {
    key: 'swiftSDK', title: 'Swift Toolchain', type: 'iOS', glyph: 'S', runtime: 'swift',
    winget: 'Swift.Toolchain', link: swiftInstall,
    before: t('Source code', 'Изходен код'), after: 'swift · swift test',
    info: t('Compiles Swift packages. On Windows, set up C++ and the Windows SDK first. SwiftUI and iOS Simulator require Xcode on macOS.', 'Компилатор за Swift пакети. Под Windows първо настрой C++ и Windows SDK по инструкциите на Swift. За SwiftUI и iOS Simulator е нужен Xcode на macOS.')
  },
  {
    key: 'kotlin', title: t('Kotlin by JetBrains', 'Kotlin от JetBrains'), type: 'Android', glyph: 'Kt', id: 'jetbrains.kotlin-server',
    before: t('.kt file', 'Файл .kt'), after: t('Symbols and diagnostics', 'Символи и диагностика'),
    info: t('Adds Kotlin highlighting, completion and navigation. Android Gradle Plugin support may be limited.', 'Подсветка, допълване и навигация в Kotlin. Поддръжката на Android Gradle Plugin може да е ограничена.')
  },
  {
    key: 'studio', title: 'Android Studio', type: 'Android', glyph: 'A', runtime: 'androidStudio',
    winget: 'Google.AndroidStudio', link: 'https://developer.android.com/studio',
    before: t('Code preview', 'Скица от кода'), after: t('SDK and emulator', 'SDK и емулатор'),
    info: t('Open SDK Manager to install the Android SDK and emulator. Create a virtual device in Device Manager. Components download separately.', 'След инсталацията отвори SDK Manager за Android SDK и Emulator. В Device Manager създай виртуално устройство. Компонентите се изтеглят отделно.')
  },
  {
    key: 'jdk', title: 'Java JDK', type: 'Android', glyph: 'J', runtime: 'java',
    winget: 'Microsoft.OpenJDK.17', link: 'https://learn.microsoft.com/java/openjdk/download',
    before: t('Gradle scripts', 'Gradle скриптове'), after: t('JDK for Gradle', 'JDK за Gradle'),
    info: t('WinGet offers Microsoft OpenJDK 17. Check existing versions with javac -version and verify Gradle compatibility.', 'Инсталаторът предлага Microsoft OpenJDK 17. За наличен JDK провери версията с javac -version и съвместимостта с Gradle.')
  },
  {
    key: 'gradle', title: 'Gradle', type: 'Android', glyph: 'G', runtime: 'gradle',
    link: 'https://gradle.org/releases/',
    before: 'build.gradle.kts', after: 'gradle wrapper',
    info: t('The Compose sample includes Gradle Wrapper 8.13. Only projects without a wrapper need a separate Gradle installation.', 'Шаблонът с Compose включва Gradle Wrapper 8.13. Отделна инсталация е нужна само за проекти без Wrapper.')
  },
  {
    key: 'flutterSDK', title: 'Flutter SDK', type: 'Flutter', glyph: 'F', runtime: 'flutter',
    link: 'https://docs.flutter.dev/install/with-vs-code',
    before: t('Source code', 'Изходен код'), after: 'flutter · dart · pub',
    info: t('After installing the Flutter extension, choose Flutter: New Project → Download SDK. Add bin to PATH and restart VS Code.', 'След инсталация на разширението Flutter избери Flutter: New Project → Download SDK. Добави bin към PATH и рестартирай VS Code.')
  },
  {
    key: 'dart', title: 'Dart', type: 'Flutter', glyph: 'Da', id: 'Dart-Code.dart-code',
    before: t('.dart file', 'Файл .dart'), after: t('Analyzer and debugger', 'Анализатор и дебъгер'),
    info: t('Adds analysis, navigation and formatting for Dart. Also included with the Flutter extension.', 'Добавя езиков анализ, навигация и форматиране за Dart. Включва се и при добавяне на разширението Flutter.')
  },
  {
    key: 'node', title: 'Node.js LTS', type: t('System tool', 'Системен пакет'), glyph: 'JS',
    winget: 'OpenJS.NodeJS.LTS', runtime: 'node',
    before: t('HTML, CSS and JS', 'HTML, CSS и JS'), after: 'npm · npx',
    info: t('Adds terminal commands for packages, tests and Expo. The app design stays the same.', 'Добавя команди в терминала за пакети, тестове и Expo. Самият дизайн на приложението остава същият.'),
    link: 'https://nodejs.org/en/download'
  },
  {
    key: 'expo', title: 'Expo Tools', type: 'React Native', glyph: 'EX',
    before: 'app.json', after: t('▸ Field suggestions', '▸ Подсказки за полета'),
    info: t('Adds configuration suggestions and diagnostic commands for Expo projects. Install Expo Go separately on the phone.', 'Добавя подсказки за конфигурацията и команди за диагностика на Expo проекти. Expo Go се инсталира отделно на телефона.'),
    id: 'expo.vscode-expo-tools'
  },
  {
    key: 'codex', title: 'Codex', type: t('AI agent', 'AI агент'), glyph: '>_',
    before: t('Editor', 'Редактор'), after: t('Editor  │  Codex', 'Редактор  │  Codex'),
    info: t('Opens a panel to work on code, review changes and run tests. Sign-in required. Code may be sent to the provider and charges may apply.', 'Отваря панел за задачи по кода, преглед на промени и тестове. Изисква вход. Възможни са такси и изпращане на код към услугата.'),
    id: 'openai.chatgpt', command: 'chatgpt.openSidebar'
  },
  {
    key: 'claude', title: 'Claude Code', type: t('AI agent', 'AI агент'), glyph: '✳',
    before: t('Editor', 'Редактор'), after: t('Editor  │  Claude', 'Редактор  │  Claude'),
    info: t('Adds project chat and a review of proposed edits. Sign-in required. Code may be sent to the provider and charges may apply.', 'Добавя разговор за проекта и преглед на предложените редакции. Изисква вход. Възможни са такси и изпращане на код към услугата.'),
    id: 'anthropic.claude-code', command: 'claude-vscode.sidebar.open'
  },
  {
    key: 'lint', title: 'ESLint', type: t('Code quality', 'Качество на кода'), glyph: '✓',
    before: 'const x = 1', after: t('⚠ x is unused', '⚠ x не се използва'),
    info: t('Shows issues inline and in Problems. Requires a local ESLint installation and project rules.', 'Показва проблеми под редовете и в Problems. Изисква инсталиран ESLint и настроени правила в проекта.'),
    id: 'dbaeumer.vscode-eslint'
  },
  {
    key: 'flutter', title: t('Flutter for VS Code', 'Flutter за VS Code'), type: 'Flutter', glyph: 'Fl',
    before: 'main.dart', after: '▷ Run  ·  Hot Reload',
    info: t('Adds Dart tools, a device picker and debugging. Set up the Flutter SDK separately.', 'Добавя инструменти за Dart, избор на устройство и отстраняване на грешки. Flutter SDK се настройва отделно.'),
    id: 'Dart-Code.flutter'
  }
];

const links = {
  altWindows: 'https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows',
  altMac: 'https://faq.altstore.io/altstore-classic/how-to-install-altstore-macos',
  altApps: 'https://faq.altstore.io/altstore-classic/your-altstore',
  testFlight: 'https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/',
  swift: swiftInstall,
  xcode: 'https://developer.apple.com/xcode/system-requirements/',
  iosCloud: 'https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow',
  appleDeploy: 'https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases',
  android: 'https://developer.android.com/studio/run/managing-avds',
  signing: 'https://developer.android.com/studio/publish/app-signing',
  flutterPublish: 'https://docs.flutter.dev/deployment/android',
  swiftui: 'https://swiftpackageindex.com/',
  compose: 'https://central.sonatype.com/',
  pub: 'https://pub.dev/',
  go: 'https://apps.apple.com/bg/app/expo-go/id982107779',
  expoGuide: 'https://docs.expo.dev/get-started/start-developing/',
  ios: 'https://docs.expo.dev/submit/ios/',
  apple: 'https://developer.apple.com/programs/enroll/',
  upload: 'https://developers.cloudflare.com/pages/get-started/direct-upload/',
  pages: 'https://dash.cloudflare.com/',
  flutter: 'https://docs.flutter.dev/get-started/install'
};

const expoCommands = {
  login: 'expo login', go: 'expo start --go', web: 'expo start --web --localhost',
  check: 'expo-doctor@latest', configure: 'eas-cli@latest build:configure',
  ios: 'eas-cli@latest build --platform ios', android: 'eas-cli@latest build --platform android',
  submit: 'eas-cli@latest submit --platform ios', play: 'eas-cli@latest submit --platform android'
};

async function executable(name) {
  // Check PATH without running binaries discovered in the workspace.
  for (const raw of (process.env.PATH || '').split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, name);
    if ((await fs.stat(candidate).catch(() => undefined))?.isFile()) return candidate;
  }
}

async function environment() {
  const [node, npx] = await Promise.all([
    executable(windows ? 'node.exe' : 'node'),
    executable(windows ? 'npx.cmd' : 'npx')
  ]);
  // The Windows App Installer alias is a reparse point. stat() may return EACCES
  // even when cmd.exe can launch it. Inspect the alias itself without following it.
  const alias = windows && process.env.LOCALAPPDATA &&
    path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe');
  const winget = alias && await fs.lstat(alias).catch(() => undefined);
  return { node: Boolean(node && npx), winget: Boolean(winget && !winget.isDirectory()) };
}

module.exports = { get tools() { return localizedTools(); }, links, expoCommands, environment };

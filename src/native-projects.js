'use strict';
const { t } = require('./i18n');

const fs = require('node:fs/promises');
const path = require('node:path');
const { newProjectPath } = require('./projects');

const templates = {
  swiftui: [
    'Focus/FocusApp.swift', 'Focus/ContentView.swift', 'Focus.xcodeproj/project.pbxproj',
    'Focus.xcodeproj/xcshareddata/xcschemes/Focus.xcscheme'
  ],
  compose: [
    'gradlew', 'gradlew.bat', 'gradle/wrapper/gradle-wrapper.jar',
    'gradle/wrapper/gradle-wrapper.properties', 'gradle/wrapper/LICENSE.txt',
    'settings.gradle.kts', 'build.gradle.kts', 'gradle.properties', 'app/build.gradle.kts',
    'app/src/main/AndroidManifest.xml', 'MainActivity.kt', 'FocusTest.kt'
  ],
  flutter: ['pubspec.yaml', 'lib/main.dart', 'test/widget_test.dart']
};

function requireKind(kind) {
  if (!Object.hasOwn(templates, kind)) throw Error(t('Choose SwiftUI, Jetpack Compose or Flutter.', 'Избери SwiftUI, Jetpack Compose или Flutter.'));
}

async function createNative(base, name, kind, blank = false) {
  requireKind(kind);
  if (!(await fs.lstat(base)).isDirectory()) throw Error(t('Select a regular workspace directory.', 'Избери обикновена работна папка.'));
  const dir = await newProjectPath(path.resolve(base), name);
  const slug = name.replaceAll('-', '_');
  const androidId = 'dev.workbench.app' + slug;
  const target = {
    'gitignore.txt': '.gitignore',
    'MainActivity.kt': 'app/src/main/java/' + androidId.replaceAll('.', '/') + '/MainActivity.kt',
    'FocusTest.kt': 'app/src/test/java/' + androidId.replaceAll('.', '/') + '/FocusTest.kt'
  };
  // Read only explicitly bundled files, then claim the name atomically.
  const files = await Promise.all([...templates[kind], 'gitignore.txt'].map(async source => {
    const simple = blank && ['Focus/ContentView.swift', 'MainActivity.kt', 'FocusTest.kt', 'lib/main.dart', 'test/widget_test.dart'].includes(source);
    const data = await fs.readFile(path.join(__dirname, 'templates', simple ? 'blank' : kind, source));
    if (source.startsWith('gradle/') || source.startsWith('gradlew')) return { relative: source, content: data };
    let text = data.toString('utf8');
    if (blank) text = text.replaceAll('CFBundleDisplayName = "Focus"', 'CFBundleDisplayName = "' + name + '"')
      .replace('android:label="Focus"', 'android:label="' + name + '"')
      .replace('A mobile timer and daily task list.', 'A new Flutter app.');
    return {
      relative: target[source] || source,
      content: text.replaceAll('dev.workbench.appfocus', androidId)
        .replaceAll('dev.workbench.app-focus', 'dev.workbench.app-' + name)
        .replaceAll('focus_app', 'app_' + slug)
    };
  }));
  await fs.mkdir(dir);
  const created = new Set([dir]);
  for (const { relative, content } of files) {
    let dest = dir;
    for (const part of relative.split('/').slice(0, -1)) {
      dest = path.join(dest, part);
      if (!created.has(dest)) {
        await fs.mkdir(dest);
        created.add(dest);
      }
    }
    await fs.writeFile(path.join(dir, relative), content, { flag: 'wx', mode: relative === 'gradlew' ? 0o755 : 0o644 });
  }
  return inspectNative(dir, kind);
}

// Inspect ordinary, single-link files without executing build scripts or following
// symlinks. The extension separately checks the selection against trusted roots.
async function regular(root, relative, directory = false) {
  let resolved = root;
  const parts = relative.split('/');
  for (const [index, part] of parts.entries()) {
    resolved = path.join(resolved, part);
    const info = await fs.lstat(resolved).catch(() => undefined);
    if (!info) return;
    if (directory || index < parts.length - 1) {
      if (!info.isDirectory()) return;
    } else if (!info.isFile() || info.nlink !== 1) return;
  }
  return resolved;
}

// Prefer the conventional entry point. In a custom layout, fall back to another
// view in the selected code tree, never to the build output or a dependency.
async function findScreen(root, preferred, extension) {
  const queue = [root];
  let fallback;
  const skip = /^(?:build|DerivedData|Pods|Carthage|node_modules|target|.*Tests?|.*\.xcodeproj|.*\.xcworkspace)$/i;
  while (queue.length) {
    const folder = queue.shift();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const item of entries) {
      if (item.name.startsWith('.') || item.isSymbolicLink()) continue;
      if (item.isDirectory() && !skip.test(item.name)) {
        queue.push(path.join(folder, item.name));
      } else if (item.isFile() && item.name.endsWith(extension)) {
        const candidate = await regular(folder, item.name);
        if (!candidate) continue;
        if (item.name === preferred) return candidate;
        if (!fallback || /(?:View\.swift|Screen\.kt)$/.test(item.name)) fallback = candidate;
      }
    }
  }
  return fallback;
}

async function inspectNative(folder, kind) {
  requireKind(kind);
  const dir = path.resolve(folder);
  if (!(await fs.lstat(dir)).isDirectory()) throw Error(t('Select a regular project folder.', 'Избери обикновена папка с проекта.'));
  const project = { dir, kind, name: path.basename(dir) };

  if (kind === 'flutter') {
    const pubspec = await regular(dir, 'pubspec.yaml');
    const entry = await regular(dir, 'lib/main.dart');
    if (!pubspec || !entry) throw Error(t('Select a Flutter folder containing pubspec.yaml and lib/main.dart.', 'Избери Flutter папка с pubspec.yaml и lib/main.dart.'));
    const manifest = await fs.readFile(pubspec, 'utf8');
    const packageName = /^name:\s*['"]?([a-z][a-z0-9_]*)['"]?\s*(?:#.*)?$/m.exec(manifest)?.[1];
    if (!packageName || !/^\s+flutter\s*:/m.test(manifest)) throw Error(t('Check the name and flutter dependency in pubspec.yaml.', 'Провери името и зависимостта flutter в pubspec.yaml.'));
    return { ...project, entry, packageName };
  }

  if (kind === 'compose') {
    const gradle = await regular(dir, 'app/build.gradle.kts') || await regular(dir, 'app/build.gradle');
    if (!gradle) throw Error(t('Select the Android project with app/build.gradle or app/build.gradle.kts.', 'Избери корена на Android проект с app/build.gradle или app/build.gradle.kts.'));
    const root = await regular(dir, 'app/src/main', true);
    const entry = root && await findScreen(root, 'MainActivity.kt', '.kt');
    if (!entry) throw Error(t('No Kotlin file in app/src/main.', 'Липсва Kotlin файл в app/src/main.'));
    const script = await fs.readFile(gradle, 'utf8');
    const applicationId = /^\s*applicationId\s*=?\s*['"]([a-zA-Z][\w.]*)['"]/m.exec(script)?.[1];
    const wrapper = await regular(dir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
    return { ...project, entry, applicationId, hasWrapper: !!wrapper };
  }

  const items = await fs.readdir(dir, { withFileTypes: true });
  const container = items.find(item => item.isDirectory() && item.name.endsWith('.xcodeproj'))
    || items.find(item => item.isDirectory() && item.name.endsWith('.xcworkspace'));
  if (!container) throw Error(t('Select the folder containing .xcodeproj or .xcworkspace.', 'Избери папката, която съдържа .xcodeproj или .xcworkspace.'));
  const xcode = container.name.endsWith('.xcodeproj');
  const metadata = await regular(dir, container.name + (xcode ? '/project.pbxproj' : '/contents.xcworkspacedata'));
  if (!metadata) throw Error(t('Missing Xcode project metadata.', 'Липсва основният конфигурационен файл на Xcode.'));
  const entry = await findScreen(dir, 'ContentView.swift', '.swift');
  if (!entry) throw Error(t('No Swift file in the selected folder.', 'Не откривам Swift файл в избраната папка.'));
  const settings = await fs.readFile(metadata, 'utf8');
  const bundleId = /PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([A-Za-z0-9.-]+)"?\s*;/.exec(settings)?.[1];
  return { ...project, entry, bundleId };
}

module.exports = { createNative, inspectNative };

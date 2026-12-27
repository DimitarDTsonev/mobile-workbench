'use strict';
const { t } = require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const { contains } = require('./projects');

const formats = {
  compose: {
    files: ['app/build.gradle.kts', 'app/build.gradle'],
    registry: 'https://central.sonatype.com/',
    name: 'Maven Central',
    example: 'com.example:module:1.0.0',
    pattern: /^([A-Za-z0-9_][\w.-]*:[A-Za-z0-9_][\w.-]*):([0-9][\w.-]*)$/
  },
  flutter: {
    files: ['pubspec.yaml'],
    registry: 'https://pub.dev/',
    name: 'pub.dev',
    example: 'http: ^1.2.0',
    pattern: /^([a-z][a-z0-9_]*): *(\^?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?)$/
  },
  swiftui: {
    files: ['Package.swift'],
    registry: 'https://swiftpackageindex.com/',
    name: 'Swift Package Index'
  }
};

// Suggested versions target the bundled demo projects. Never fetch metadata or
// change a manifest merely because the user opened a list of suggestions.
function presets(kind) {
  const app = t('Navigation and state', 'Навигация и състояние');
  const images = t('Network and graphics', 'Мрежа и графика');
  const groups = {
    compose: [
      [app, [
        ['Navigation Compose', 'androidx.navigation:navigation-compose:2.9.5', t('Routes between screens', 'Преходи между екрани')],
        ['ViewModel', 'androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4', t('Keep state through rotation', 'Запази състоянието при завъртане')],
        ['DataStore', 'androidx.datastore:datastore-preferences:1.1.7', t('Local preferences', 'Локални настройки')]
      ]],
      [images, [
        ['Retrofit', 'com.squareup.retrofit2:retrofit:3.0.0', t('HTTP APIs', 'Заявки по HTTP')],
        ['Coil Compose', 'io.coil-kt.coil3:coil-compose:3.3.0', t('Display and cache images', 'Показване и кеширане на изображения')],
        ['Coil Network', 'io.coil-kt.coil3:coil-network-okhttp:3.3.0', t('Load URLs with Coil and OkHttp', 'Изображения от адрес с Coil и OkHttp')]
      ]]
    ],
    flutter: [
      [app, [
        ['go_router', 'go_router: ^14.8.1', t('Routes and deep links', 'Навигация и директни връзки')],
        ['provider', 'provider: ^6.1.5', t('Shared widget state', 'Споделено състояние')],
        ['shared_preferences', 'shared_preferences: ^2.5.3', t('Local preferences', 'Локални настройки')],
        ['intl', 'intl: ^0.20.2', t('Format dates and numbers', 'Формати за дати и числа')]
      ]],
      [images, [
        ['http', 'http: ^1.3.0', t('HTTP requests', 'Заявки по HTTP')],
        ['cached_network_image', 'cached_network_image: ^3.4.1', t('Cache images from URLs', 'Кеширане на изображения от адрес')],
        ['flutter_svg', 'flutter_svg: ^2.0.17', t('Display vector graphics', 'Показване на векторна графика')]
      ]]
    ]
  };
  return (groups[kind] || []).map(([label, items]) => ({
    id: 'preset', label, detail: items.map(item => item[0]).join(' · '),
    libraries: items.map(([name, value, description]) => ({ label: name, description, detail: value, value }))
  }));
}

function swiftPackages() {
  return [
    ['Alamofire', 'Alamofire/Alamofire', t('HTTP requests', 'Заявки по HTTP')],
    ['Kingfisher', 'onevcat/Kingfisher', t('Download and cache images', 'Изтегляне и кеширане на изображения')],
    ['Lottie', 'airbnb/lottie-spm', t('Vector animations', 'Векторни анимации')],
    ['Swift Collections', 'apple/swift-collections', t('Additional data structures', 'Допълнителни структури от данни')]
  ].map(([label, repo, description]) => ({ label, description, id: 'swift', detail: 'https://github.com/' + repo + '.git' }));
}

async function swiftGuide(vscode, item) {
  const copy = t('Copy URL', 'Копирай адреса');
  const visit = t('View repository', 'Отвори хранилището');
  const answer = await vscode.window.showInformationMessage(item.label, {
    modal: true, detail: item.detail + '\n\n' + t(
      'On your Mac, in Xcode choose File → Add Package Dependencies… Paste this URL, review the version and license, select your app target, then confirm Add Package. Workbench will only copy or open the link.',
      'На Mac в Xcode избери File → Add Package Dependencies… Постави адреса, провери версията и лиценза, избери целта на приложението и потвърди с Add Package. Разширението само копира или отваря връзката.')
  }, copy, visit);
  if (answer === copy) return vscode.env.clipboard.writeText(item.detail);
  if (answer === visit) return vscode.env.openExternal(vscode.Uri.parse(item.detail.slice(0, -4)));
}

function declared(kind, source, id) {
  const escaped = id.replaceAll('.', '\\.');
  const duplicate = kind === 'flutter'
    ? new RegExp('^ +["\']?' + escaped + '["\']? *:', 'm')
    : new RegExp('["\']' + escaped + '[:"\']');
  return duplicate.test(source);
}

// Edit only direct declarations in a single ordinary dependencies block.
// Version catalogs, computed coordinates and custom YAML stay in the editor.
function dependencyEdit(kind, source, value) {
  if (!['compose', 'flutter'].includes(kind)) throw Error(t('Unsupported format.', 'Неподдържан формат.'));
  const parsed = formats[kind].pattern.exec(value);
  if (!parsed) throw Error(t('Check the package name and version.', 'Провери името и версията на пакета.'));
  const [, id, version] = parsed;
  const flutter = kind === 'flutter';
  if (declared(kind, source, id)) throw Error(t('This package is already declared. Edit the existing declaration.', 'Пакетът вече присъства. Редактирай съществуващата декларация.'));
  const block = flutter ? /^dependencies: *(?:#[^\r\n]*)?\r?\n/gm : /^dependencies\s*\{[ \t]*(?:\/\/[^\r\n]*)?\r?\n/gm;
  const matches = [...source.matchAll(block)];
  if (matches.length !== 1) throw Error(t('A single dependencies block could not be identified. Add this package manually.', 'Не откривам еднозначен блок dependencies. Добави зависимостта ръчно.'));
  const offset = matches[0].index + matches[0][0].length;
  const indent = source.slice(offset).match(/^[ \t]+(?=\S)/)?.[0] || (flutter ? '  ' : '    ');
  const line = flutter ? id + ': ' + version : 'implementation("' + id + ':' + version + '")';
  return { offset, text: indent + line + (source.includes('\r\n') ? '\r\n' : '\n') };
}

async function manifest(vscode, dir, files) {
  const workspace = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(dir));
  if (!vscode.workspace.isTrusted || workspace?.uri.scheme !== 'file' ||
      !contains(await fs.realpath(workspace.uri.fsPath), await fs.realpath(dir)) ||
      !(await fs.lstat(dir)).isDirectory()) throw Error(t('Select a project in a trusted workspace.', 'Избери проект в доверена работна папка.'));
  for (const relative of files) {
    const file = path.join(dir, relative);
    const parent = path.dirname(file);
    if (!(await fs.lstat(parent).catch(() => undefined))?.isDirectory()) continue;
    const stat = await fs.lstat(file).catch(() => undefined);
    if (stat?.isFile() && stat.nlink === 1) return file;
  }
}

async function editDependencies(project, libraryId) {
  const { dir, kind } = project;
  const vscode = require('vscode');
  if (!Object.hasOwn(formats, kind)) return;
  const { window, workspace, Uri } = vscode;
  const format = formats[kind];
  const selected = libraryId === undefined ? undefined :
    require('./release-libraries').libraryCatalog(kind).find(item => item.id === libraryId);
  if (libraryId !== undefined && !selected?.value && !selected?.repo) return;
  const file = await manifest(vscode, dir, format.files);
  const options = [];
  if (kind === 'swiftui') {
    options.push(...swiftPackages());
    options.push({ label: t('Add in Xcode', 'Добавяне в Xcode'), detail: t('On a Mac, open your project and choose File → Add Package Dependencies…', 'На Mac отвори проекта и избери File → Add Package Dependencies…'), id: 'help' });
  } else {
    if (!file) throw Error(t('A regular dependency file was not found in this project.', 'Не откривам обикновен файл с зависимости в проекта.'));
    options.push(...presets(kind));
    options.push({ label: t('Add a package and version', 'Добави пакет и версия'), detail: t('Review a change in the editor', 'Преглед на промяната в редактора'), id: 'add' });
  }
  if (file) options.push({ label: t('Open ', 'Отвори ') + path.basename(file), id: 'open' });
  options.push({ label: t('Search ', 'Търси в ') + format.name, id: 'search' });
  const choice = selected ? { id: selected.repo ? 'swift' : 'library', label: selected.label, detail: selected.repo } :
    await window.showQuickPick(options, { title: t('Project packages', 'Пакети за проекта') });
  if (!choice) return;
  if (choice.id === 'swift') return swiftGuide(vscode, choice);
  if (choice.id === 'search') return vscode.env.openExternal(Uri.parse(format.registry));
  if (choice.id === 'help') {
    return vscode.env.openExternal(Uri.parse('https://developer.apple.com/documentation/xcode/adding-package-dependencies-to-your-app'));
  }
  if (!file || file !== await manifest(vscode, dir, format.files)) throw Error(t('The configuration file changed.', 'Конфигурационният файл се промени.'));
  const document = await workspace.openTextDocument(Uri.file(file));
  const editor = await window.showTextDocument(document, { preview: false });
  let values;
  if (choice.id === 'library') {
    values = [selected.value];
  } else if (choice.id === 'preset') {
    const source = document.getText();
    const available = choice.libraries.filter(item => !declared(kind, source, format.pattern.exec(item.value)[1]));
    if (!available.length) return window.showInformationMessage(t('All these packages are already declared.', 'Всички пакети от този списък са декларирани.'));
    const picked = await window.showQuickPick(available.map(item => ({ ...item, picked: true })), {
      title: choice.label, canPickMany: true,
      placeHolder: t('Select libraries to add. Existing declarations are hidden.', 'Избери библиотеки за добавяне. Съществуващите са скрити.')
    });
    if (!picked?.length) return;
    values = picked.map(item => item.value);
  } else if (choice.id === 'add') {
    const value = await window.showInputBox({
      title: kind === 'compose' ? t('Gradle group, artifact and version', 'Група, библиотека и версия за Gradle') : t('Flutter package and version', 'Flutter пакет и версия'),
      placeHolder: format.example, validateInput: s => format.pattern.test(s) ? undefined : t('Example • ', 'Пример • ') + format.example
    });
    if (!value) return;
    values = [value];
  } else return;
  const version = document.version;
  const source = document.getText();
  const edits = values.map(value => dependencyEdit(kind, source, value));
  const offset = edits[0].offset;
  const text = edits.map(edit => edit.text).join('');
  const draft = workspace.getConfiguration('files', document.uri).get('autoSave', 'off') !== 'off';
  const label = draft ? t('Show draft', 'Покажи чернова') : t('Insert', 'Вмъкни');
  const save = kind === 'compose' ? t('Save and review build', 'Запиши и прегледай компилацията') :
    t('Save and review pub get', 'Запиши и прегледай pub get');
  const buttons = draft || document.isDirty ? [label] : [label, save];
  const reminder = selected ? [selected.license, selected.note, selected.url].join('\n') : choice.id === 'preset' ? t(
    'Check version compatibility and licenses. Android network requests require INTERNET permission in the app manifest. No permissions are added.',
    'Провери съвместимостта и лицензите. За мрежови заявки в Android е нужно разрешение INTERNET в манифеста. Не се добавят разрешения.') : '';
  const result = await window.showInformationMessage(t('Change to ', 'Промяна в ') + path.basename(file), {
    modal: true, detail: [text.trim(), reminder, draft
      ? t('Auto Save is on. A separate draft will open and the original file will stay unchanged.', 'Автоматичният запис е включен. Отварям отделна чернова и запазвам оригинала.')
      : t('Insert leaves the change unsaved. Workbench asks separately before running a command. Other tools may sync dependencies on save.',
        'Вмъкни оставя промяната незаписана. Разширението ще поиска отделно съгласие за команда. Други инструменти могат да синхронизират пакетите при запис.')
    ].filter(Boolean).join('\n\n')
  }, ...buttons);
  if (!buttons.includes(result)) return;
  if (file !== await manifest(vscode, dir, format.files) || version !== document.version || document.isClosed) {
    throw Error(t('The file changed. Try again.', 'Файлът се промени. Опитай отново.'));
  }
  if (draft) {
    const copy = await workspace.openTextDocument({
      language: document.languageId, content: source.slice(0, offset) + text + source.slice(offset)
    });
    return window.showTextDocument(copy, { preview: false });
  }
  const inserted = await editor.edit(builder => builder.insert(document.positionAt(offset), text));
  if (!inserted) throw Error(t('The edit was not applied. Try again.', 'Редакцията не беше приложена. Опитай отново.'));
  const start = document.positionAt(offset);
  editor.revealRange(new vscode.Range(start, document.positionAt(offset + text.length)));
  if (result === save && document.getText() === source.slice(0, offset) + text + source.slice(offset) &&
      file === await manifest(vscode, dir, format.files) && await document.save()) {
    return require('./runtime').nativeAction(project, kind === 'compose' ? 'build' : 'packages');
  }
}

module.exports = { editDependencies, dependencyEdit, presets, swiftPackages };

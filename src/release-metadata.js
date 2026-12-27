'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { contains, validateFolder } = require('./projects');
const { t } = require('./i18n');

const supported = project => ['compose', 'flutter', 'swiftui'].includes(project?.kind);
const recordKey = project => 'workbench.outputs.v1.' + crypto.createHash('sha256')
  .update(project.kind + ':' + path.resolve(project.dir)).digest('hex');
const validRelative = name => typeof name === 'string' && name.split('/').every(part =>
  part && !part.startsWith('.') && !/[\\:\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(part));
async function safeFile(root, rel, directory = false) {
  if (!validRelative(rel) || !(await fs.lstat(root).catch(() => undefined))?.isDirectory()) return;
  let target = root;
  const parts = rel.split('/');
  for (const [i, part] of parts.entries()) {
    target = path.join(target, part);
    const info = await fs.lstat(target).catch(() => undefined);
    if (!info || (directory || i !== parts.length - 1 ? !info.isDirectory() : !info.isFile() || info.nlink !== 1)) return;
  }
  if (contains(await fs.realpath(root), await fs.realpath(target))) return target;
}

// Read only well-known release settings. Values such as keystore passwords,
// signing team identifiers and user-entered permission descriptions stay local.
async function textFile(dir, rel) {
  const full = rel && await safeFile(dir, rel);
  if (!full) return '';
  const before = await fs.lstat(full);
  if (!before.isFile() || before.nlink !== 1 || before.size > 1024 * 1024) return '';
  const handle = await fs.open(full, 'r');
  try {
    const stat = await handle.stat();
    if (stat.ino !== before.ino || stat.dev !== before.dev || stat.size !== before.size ||
        !stat.isFile() || stat.nlink !== 1) return '';
    const data = Buffer.alloc(stat.size);
    const result = await handle.read(data, 0, stat.size, 0);
    return result.bytesRead === stat.size ? data.toString('utf8') : '';
  } finally { await handle.close(); }
}

async function settingsFiles(project) {
  const { dir, kind } = project;
  const result = {};
  if (kind === 'flutter') result.pub = 'pubspec.yaml';
  if (kind !== 'swiftui') {
    const prefix = kind === 'flutter' ? 'android/' : '';
    for (const file of ['app/build.gradle.kts', 'app/build.gradle']) {
      if (await safeFile(dir, prefix + file)) { result.gradle = prefix + file; break; }
    }
    const manifest = prefix + 'app/src/main/AndroidManifest.xml';
    if (await safeFile(dir, manifest)) result.manifest = manifest;
  }
  if (kind !== 'compose') {
    const names = kind === 'flutter' ? ['ios/Runner.xcodeproj'] :
      (await fs.readdir(dir, { withFileTypes: true })).filter(item => item.isDirectory() && item.name.endsWith('.xcodeproj')).map(item => item.name);
    if (names.length === 1 && await safeFile(dir, names[0] + '/project.pbxproj')) {
      result.xcode = names[0] + '/project.pbxproj';
      const plist = names[0].slice(0, -'.xcodeproj'.length) + '/Info.plist';
      if (await safeFile(dir, plist)) result.plist = plist;
    }
  }
  return result;
}

const fields = {
  androidId: { name: 'applicationId', file: 'gradle', valid: /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/ },
  androidName: { name: 'versionName', file: 'gradle', valid: /^\d+\.\d+(?:\.\d+)?$/ },
  androidCode: { name: 'versionCode', file: 'gradle', valid: /^[1-9]\d{0,9}$/ },
  iosId: { name: 'PRODUCT_BUNDLE_IDENTIFIER', file: 'xcode', valid: /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/ },
  iosName: { name: 'MARKETING_VERSION', file: 'xcode', valid: /^\d+\.\d+(?:\.\d+)?$/ },
  iosCode: { name: 'CURRENT_PROJECT_VERSION', file: 'xcode', valid: /^[1-9]\d{0,8}$/ },
  flutterVersion: { name: 'version', file: 'pub', valid: /^\d+\.\d+\.\d+\+[1-9]\d{0,8}$/ }
};
function validValue(id, value) {
  return typeof value === 'string' && value.length <= 130 && Object.hasOwn(fields, id) &&
    fields[id].valid.test(value) && (id !== 'androidCode' || Number(value) <= 2100000000);
}

// A replacement is offered only for a single literal, or identical iOS
// Debug/Release literals in one target. Flavors, expressions and test IDs
// are left for the IDE. Relative offsets preserve comments and CRLF.
function inspectField(id, source) {
  if (!Object.hasOwn(fields, id)) return;
  const { name, file } = fields[id];
  const spec = file === 'pub' ? '^(version:[ \\t]*)([\\d.+]+)[ \\t]*(?:#.*)?\\r?$' :
    file === 'gradle' ? '^([ \\t]*' + name + '[ \\t]*(?:=[ \\t]*)?)(["\']?)([\\w.-]+)\\2[ \\t]*(?://.*)?\\r?$' :
      '^([ \\t]*' + name + '[ \\t]*=[ \\t]*)("?)' + '([\\w.-]+)\\2[ \\t]*;[ \\t]*\\r?$';
  const matches = [...source.matchAll(new RegExp(spec, 'gm'))];
  if (!matches.length) return;
  const declarations = [...source.matchAll(new RegExp(file === 'pub' ? '^version[ \\t]*:' : '^[ \\t]*' + name + '\\b', 'gm'))];
  if (file === 'xcode') {
    // The generated Flutter test bundle is derived from the app identifier
    // and must be reviewed separately when more than one target is present.
    if (matches.length > 3 || (source.match(/\bisa\s*=\s*PBXNativeTarget\s*;/g) || []).length > 1) return;
  } else if (matches.length !== 1) return;
  if (declarations.length !== matches.length) return;
  const values = matches.map(match => file === 'pub' ? match[2] : match[3]);
  if (!values.every(value => validValue(id, value) && value === values[0])) return;
  if (file === 'gradle' && id !== 'androidCode' && !matches[0][2]) return;
  return { value: values[0], offsets: matches.map(match => match.index + match[1].length + (file === 'pub' ? 0 : match[2].length)) };
}

function changeField(id, source, value) {
  const current = inspectField(id, source);
  if (!current || !validValue(id, value)) throw Error(t('Use the native editor for this setting.', 'Промени настройката в редактора за платформата.'));
  let updated = source;
  for (const offset of current.offsets.slice().reverse()) {
    updated = updated.slice(0, offset) + value + updated.slice(offset + current.value.length);
  }
  return updated;
}

function summarize(project, files, source) {
  const rows = [], checks = [];
  const { gradle = '', manifest = '', xcode = '', plist = '' } = source;
  const permissions = [];
  const placeholder = /^(?:dev\.workbench|com\.example|org\.example)\./i;
  for (const [id, field] of Object.entries(fields)) {
    if (project.kind === 'flutter' && !['androidId', 'iosId', 'flutterVersion'].includes(id)) continue;
    if (!files[field.file]) continue;
    const meta = inspectField(id, source[field.file] || '');
    rows.push({ id, label: field.name, value: meta?.value, file: field.file,
      placeholder: id.endsWith('Id') && placeholder.test(meta?.value || '') });
  }
  const include = (label, found, hint, file) => checks.push({ label, detected: !!found, hint, file: files[file] ? file : undefined });
  if (project.kind !== 'swiftui') {
    const xml = manifest.replace(/<!--[\s\S]*?-->/g, '');
    for (const match of xml.matchAll(/<uses-permission(?:-sdk-\d+)?\b[^>]*?\bandroid:name\s*=\s*["']([a-zA-Z][\w.]{1,149})["']/g)) permissions.push(match[1]);
    include('Android · Gradle', gradle && xml, t('Review the app module and merged manifest.', 'Провери модула app и обединения манифест.'), 'gradle');
    include('Android · ' + t('Icon', 'Икона'), /\bandroid:icon\s*=\s*["']@/.test(xml), t('Check launcher icon resources and masks.', 'Провери ресурсите за иконата и формите ѝ.'), 'manifest');
    include('Android · ' + t('Launch theme', 'Тема при стартиране'), /(?:Splash|LaunchTheme)/i.test(xml), t('Test the cold start on Android 12+.', 'Тествай първоначалното стартиране на Android 12+.'), 'manifest');
    const debugKey = /\bsigningConfig\b[^\r\n]*\bdebug\b/i.test(gradle);
    include('Android · ' + t('Signing', 'Подписване'), !debugKey && /\bsigningConfig\b[^\r\n]*\brelease\b/i.test(gradle),
      debugKey ? t('Debug signing referenced. Configure a release key before distribution.', 'Открит е тестов подпис. Задай ключ за разпространение.') :
        t('Verify the release signing configuration and the final AAB.', 'Провери подписването за Release и крайния AAB.'), 'gradle');
  }
  if (project.kind !== 'compose') {
    for (const match of (xcode + '\n' + plist).matchAll(/\bNS[A-Za-z0-9]{1,80}UsageDescription\b|INFOPLIST_KEY_(NS[A-Za-z0-9]{1,80}UsageDescription)\b/g)) permissions.push(match[1] || match[0]);
    include('iOS · Xcode', xcode, t('Review your app target, scheme and deployment version.', 'Провери целта, схемата и минималната версия на iOS.'), 'xcode');
    include('iOS · ' + t('Icon', 'Икона'), /ASSETCATALOG_COMPILER_APPICON_NAME\s*=/.test(xcode), t('Check the icon set in the built app.', 'Провери иконите в готовото приложение.'), 'xcode');
    include('iOS · ' + t('Launch screen', 'Начален екран'), /UILaunch(?:Screen|StoryboardName)/.test(xcode + plist), t('Check the launch screen on an iPhone.', 'Провери началния екран на iPhone.'), files.plist ? 'plist' : 'xcode');
    include('iOS · ' + t('Signing', 'Подписване'), /DEVELOPMENT_TEAM\s*=\s*"?[A-Za-z0-9]+"?\s*;/.test(xcode),
      t('Verify team, profile and signature in Xcode. Device cloud IPAs are unsigned.', 'Провери екипа, профила и подписа в Xcode. Облачните IPA за тест са неподписани.'), 'xcode');
  }
  return { rows, checks, files, permissions: [...new Set(permissions)].slice(0, 64) };
}

async function review(project) {
  const files = await settingsFiles(project);
  const source = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key, rel]) =>
    [key, await textFile(project.dir, rel)])));
  return summarize(project, files, source);
}

async function trusted(project, vscode) {
  if (!supported(project) || project.sample || project.loose || vscode.env.remoteName || !vscode.workspace.isTrusted) {
    throw Error(t('Select a local project in a trusted workspace.', 'Избери локален проект в доверена работна папка.'));
  }
  const roots = (vscode.workspace.workspaceFolders || []).filter(w => w.uri.scheme === 'file').map(w => w.uri.fsPath);
  await validateFolder(project.dir, roots);
}

async function editSetting(project, id, vscode) {
  await trusted(project, vscode);
  const field = Object.hasOwn(fields, id) && fields[id];
  if (!field || (project.kind === 'flutter' && !['androidId', 'iosId', 'flutterVersion'].includes(id))) return;
  const rel = (await settingsFiles(project))[field.file];
  if (!rel) return;
  const source = await textFile(project.dir, rel);
  const current = inspectField(id, source);
  if (!current) throw Error(t('Review expressions or multiple targets in the editor.', 'Провери изразите или различните цели в редактора.'));
  const { window, workspace, Uri } = vscode;
  const selected = await window.showInputBox({
    title: field.name + ' · ' + rel, value: current.value,
    prompt: id === 'flutterVersion' ? '1.2.3+4' : id.endsWith('Id') ?
      t('A new ID can create a separate app. Review service and signing settings.', 'Новият идентификатор може да създаде отделно приложение. Провери услугите и подписването.') :
      t('Use a numeric version or build number.', 'Използвай числова версия или номер на компилация.'),
    validateInput: value => validValue(id, value) ? undefined : t('Check the format. Example · ', 'Провери формата. Пример · ') + current.value
  });
  if (!selected || selected === current.value) return;
  const updated = changeField(id, source, selected);
  const uri = Uri.file(path.join(project.dir, rel));
  const document = await workspace.openTextDocument(uri);
  const version = document.version;
  const draft = workspace.getConfiguration('files', uri).get('autoSave', 'off') !== 'off' || document.isDirty;
  const label = draft ? t('Show draft', 'Покажи чернова') : t('Edit in VS Code', 'Редактирай във VS Code');
  if (await window.showInformationMessage(field.name, { modal: true, detail: [
    rel, current.value + ' → ' + selected + ' · ' + current.offsets.length + t(' occurrences', ' срещания'),
    id === 'androidId' ? t('Only applicationId changes. Namespace and service settings stay unchanged.', 'Променя се само applicationId. Пространството от имена и услугите остават непроменени.') : '',
    draft ? t('Auto Save or unsaved edits detected. The draft uses the last saved file.', 'Има автоматичен запис или незаписани промени. Черновата ползва последния записан файл.') :
      t('Review the edit, save the file, then refresh Release.', 'Провери редакцията, запази файла и обнови „Публикуване“.')
  ].filter(Boolean).join('\n\n') }, label) !== label) return;
  await trusted(project, vscode);
  const changed = () => Error(t('Settings changed. Refresh and retry.', 'Настройките се промениха. Обнови и опитай отново.'));
  if (source !== await textFile(project.dir, rel) || document.version !== version || document.isClosed) throw changed();
  if (draft) {
    const copy = await workspace.openTextDocument({ language: document.languageId, content: updated });
    await window.showTextDocument(copy, { preview: false });
    return;
  }
  const editor = await window.showTextDocument(document, { preview: false });
  if (document.isDirty || document.version !== version || document.getText() !== source ||
      workspace.getConfiguration('files', uri).get('autoSave', 'off') !== 'off') throw changed();
  const result = await editor.edit(builder => {
    for (const offset of current.offsets) builder.replace(new vscode.Range(document.positionAt(offset),
      document.positionAt(offset + current.value.length)), selected);
  });
  if (!result) throw changed();
  editor.revealRange(new vscode.Range(document.positionAt(current.offsets[0]), document.positionAt(current.offsets[0] + selected.length)));
}

module.exports = {
  supported, trusted, safeFile, textFile, review, recordKey, settingsFiles, inspectField, changeField, validValue, editSetting
};

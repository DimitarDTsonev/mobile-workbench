'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { t } = require('./i18n');
const { libraryCatalog } = require('./release-libraries');
const { supported, trusted, safeFile, review, recordKey, settingsFiles, editSetting } = require('./release-metadata');
const { prepareArtwork } = require('./release-artwork');
const routes = {
  testflight: 'https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/',
  appstore: 'https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/overview-of-submitting-for-review/',
  iosSigning: 'https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases',
  play: 'https://support.google.com/googleplay/android-developer/answer/9845334',
  androidSigning: 'https://developer.android.com/studio/publish/app-signing',
  androidPermissions: 'https://developer.android.com/guide/topics/permissions/overview',
  iosPrivacy: 'https://developer.apple.com/app-store/app-privacy-details/',
  iosArtwork: 'https://developer.apple.com/documentation/xcode/configuring-your-app-icon',
  flutterAndroid: 'https://docs.flutter.dev/deployment/android',
  flutterIos: 'https://docs.flutter.dev/deployment/ios'
};
const conventional = {
  compose: ['app/build/outputs/apk', 'app/build/outputs/bundle'],
  swiftui: ['build'],
  flutter: ['build/app/outputs/flutter-apk', 'build/app/outputs/bundle', 'build/ios/ipa', 'build/ios/archive']
};
function describe(rel, stat) {
  const format = path.extname(rel).slice(1).toLowerCase();
  if (!['ipa', 'apk', 'aab', 'xcarchive'].includes(format)) return;
  if (format === 'xcarchive' ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1 || !stat.size) return;
  const id = crypto.createHash('sha256').update(JSON.stringify([rel, stat.dev, stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size])).digest('hex');
  return { id, rel, format, bytes: stat.isFile() ? stat.size : undefined, time: Math.floor(stat.mtimeMs) };
}
async function scanOutputs(project) {
  if (!supported(project)) return [];
  let remaining = 1200;
  const found = [];
  async function visit(relative, depth) {
    if (depth > 5 || remaining <= 0) return;
    const directory = await safeFile(project.dir, relative, true);
    if (!directory) return;
    const folder = await fs.opendir(directory);
    for await (const entry of folder) {
      if (--remaining < 0) break;
      if (entry.name.startsWith('.') || entry.isSymbolicLink() || /^(intermediates|DerivedData|Simulator|Pods|node_modules)$/i.test(entry.name)) continue;
      const rel = relative + '/' + entry.name;
      if (entry.isDirectory() && !/\.xcarchive$/i.test(entry.name)) {
        await visit(rel, depth + 1);
      } else if (/\.(ipa|apk|aab|xcarchive)$/i.test(entry.name)) {
        const file = await safeFile(project.dir, rel, entry.isDirectory());
        if (!file) continue;
        const info = describe(rel, await fs.lstat(file));
        if (info) found.push(info);
      }
    }
  }
  for (const dir of conventional[project.kind]) await visit(dir, 0);
  return found.sort((a, b) => b.time - a.time).slice(0, 20);
}
const isId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function history(project, context) {
  const list = context.workspaceState.get(recordKey(project), []);
  return Array.isArray(list) ? list.filter(row => row && isId(row.id) && typeof row.rel === 'string' &&
    conventional[project.kind].some(dir => row.rel.startsWith(dir + '/')) && Number.isFinite(row.time)).slice(0, 20) : [];
}
async function updateHistory(project, context) {
  const current = await scanOutputs(project);
  const known = history(project, context);
  const rows = new Map(current.map(item => [item.id, item]));
  for (const item of known) if (!rows.has(item.id)) rows.set(item.id, { ...item, stale: true });
  await context.workspaceState.update(recordKey(project), [...rows.values()].slice(0, 20));
  return current.length;
}

async function resolveOutput(project, context, id) {
  const row = history(project, context).find(entry => entry.id === id && !entry.stale);
  const file = row && await safeFile(project.dir, row.rel, row.format === 'xcarchive');
  if (!file || describe(row.rel, await fs.lstat(file))?.id !== id) {
    throw Error(t('Output changed. Scan again before using it.', 'Резултатът е променен. Сканирай отново преди употреба.'));
  }
  return { file, format: row.format };
}

async function releaseState(project, context) {
  if (!supported(project)) return;
  const result = { libraries: libraryCatalog(project.kind), outputs: [] };
  if (project.sample || project.loose) return result;
  result.outputs = history(project, context);
  // Failure to inspect optional release files must never prevent Studio startup.
  try { result.review = await review(project); }
  catch { result.warning = t('Unable to read the saved configuration. Check access and refresh.', 'Запазената конфигурация не е достъпна. Провери достъпа и обнови.'); }
  return result;
}

async function releaseAction(project, key, context, vscode = require('vscode')) {
  if (!supported(project) || !key || typeof key !== 'object' || !vscode.workspace.isTrusted || vscode.env.remoteName) return;
  const { action, id } = key;
  if (action === 'guide' && typeof id === 'string' && Object.hasOwn(routes, id)) {
    await vscode.env.openExternal(vscode.Uri.parse(routes[id]));
    return;
  }
  if (action === 'libraryGuide') {
    const item = libraryCatalog(project.kind).find(row => row.id === id);
    if (item) await vscode.env.openExternal(vscode.Uri.parse(item.url));
    return;
  }
  if (!['addLibrary', 'edit', 'open', 'artwork', 'scan', 'clear', 'reveal', 'use'].includes(action)) return;
  await trusted(project, vscode);
  switch (action) {
    case 'addLibrary':
      if (libraryCatalog(project.kind).some(row => row.id === id)) await require('./dependencies').editDependencies(project, id);
      break;
    case 'edit':
      if (typeof id === 'string') await editSetting(project, id, vscode);
      break;
    case 'open': {
      const files = await settingsFiles(project);
      if (typeof id !== 'string' || !Object.hasOwn(files, id)) return;
      const file = await safeFile(project.dir, files[id]);
      if (file) await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
      break;
    }
    case 'artwork':
      await prepareArtwork(project, vscode);
      break;
    case 'scan': {
      const count = await updateHistory(project, context);
      if (!count) void vscode.window.showInformationMessage(t('No package or archive found in standard build folders.',
        'Не са открити пакети или архиви в стандартните папки за компилация.'));
      break;
    }
    case 'clear':
      await context.workspaceState.update(recordKey(project), undefined);
      break;
    case 'reveal':
    case 'use': {
      if (!isId(id)) return;
      const { file, format } = await resolveOutput(project, context, id);
      if (action === 'reveal') await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
      else if (['apk', 'ipa'].includes(format)) return { packageFile: file, platform: format === 'apk' ? 'android' : 'ios' };
      break;
    }
  }
}

module.exports = { releaseState, releaseAction, scanOutputs, updateHistory, history, resolveOutput, routes };

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { contains } = require('./projects');

const installs = {
  jdk: ['jdk/bin/javac.exe', 'jdk/bin/java.exe'],
  androidSdk: ['android/cmdline-tools/latest/bin/android.exe', 'android/cmdline-tools/latest/bin/sdkmanager.bat',
    'android/platform-tools/adb.exe', 'android/emulator/emulator.exe', 'android/cmdline-tools/latest/bin/avdmanager.bat'],
  flutter: ['flutter/bin/flutter.bat']
};

const cachePaths = ['gradle', 'pub', 'user/.android', 'tmp'];

async function ordinary(root, relative, directory) {
  let target = root;
  for (const component of relative.split('/')) {
    if (!component) continue;
    target = path.join(target, component);
    const info = await fs.lstat(target).catch(() => undefined);
    if (!info || info.isSymbolicLink()) return;
    if (target === path.join(root, relative)) {
      if (!(directory ? info.isDirectory() : info.isFile() && info.nlink === 1)) return;
    } else if (!info.isDirectory()) return;
  }
  const real = await fs.realpath(target).catch(() => undefined);
  if (real && contains(root, real) && !path.relative(target, real)) return target;
}

// Session-only by design. Never persist executable directories inside a user
// project as global paths or run anything found by this passive discovery.
async function isolatedOptions(vscode, valid, platform = process.platform) {
  if (platform !== 'win32' || !vscode.workspace.isTrusted || vscode.env.remoteName) return [];
  const options = [];
  for (const folder of vscode.workspace.workspaceFolders || []) {
    if (folder.uri.scheme !== 'file' || !valid(folder.uri.fsPath)) continue;
    const root = folder.uri.fsPath;
    if (!(await fs.lstat(root).catch(() => undefined))?.isDirectory()) continue;
    const base = await ordinary(root, '.work/sdk', true);
    if (!base) continue;
    const folders = {}, executables = [], caches = [];
    for (const [id, names] of Object.entries(installs)) {
      const binaries = await Promise.all(names.map(name => ordinary(base, name, false)));
      if (id === 'jdk' ? !binaries[0] : !binaries.some(Boolean)) continue;
      const dir = id === 'androidSdk' ? 'android' : id;
      folders[id] = path.join(base, dir);
      executables.push(...binaries.filter(Boolean));
    }
    if (!executables.length) continue;
    for (const part of cachePaths) {
      if (await ordinary(base, part, true)) caches.push(part);
    }
    options.push({ base, folders, executables, caches });
  }
  return options;
}

async function chooseIsolation(vscode, valid, t, platform) {
  const options = await isolatedOptions(vscode, valid, platform);
  const chosen = options.length === 1 ? options[0] : options.length &&
    (await vscode.window.showQuickPick(options.map(option => ({ label: option.base, option })), {
      title: t('Choose isolated SDKs', 'Избери изолирани SDK')
    }))?.option;
  if (!options.includes(chosen)) return;
  const action = t('Use isolated SDKs', 'Използвай изолирани SDK');
  const detail = [
    t('These SDKs contain executable code inside the workspace. Only enable trusted testing binaries. This affects tools and terminals in this window until you disconnect or reload.',
      'SDK съдържат изпълним код в работната папка. Разреши само доверени тестови инструменти. Промяната важи за инструменти и терминали в този прозорец до изключване или презареждане.'),
    chosen.executables.join('\n'),
    chosen.caches.length && t('Cache and temporary folders', 'Кеш и временни папки') + '\n' +
      chosen.caches.map(item => path.join(chosen.base, item)).join('\n'),
    t('No changes to system PATH or global SDK selections.', 'Без промени по системния PATH и глобалните настройки на SDK.')
  ].filter(Boolean).join('\n\n');
  if (await vscode.window.showWarningMessage(action, { modal: true, detail }, action) !== action) return;
  const again = (await isolatedOptions(vscode, valid, platform)).find(item => item.base === chosen.base);
  if (JSON.stringify(again) !== JSON.stringify(chosen)) throw Error(t('SDK selection changed. Refresh and retry.', 'Списъкът се промени. Опресни и опитай отново.'));
  return again;
}

module.exports = { isolatedOptions, chooseIsolation };

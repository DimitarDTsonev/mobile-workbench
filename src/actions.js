'use strict';
const { t } = require('./i18n');
const vscode = require('vscode');
const path = require('node:path');
const catalog = require('./catalog');
const { links, expoCommands } = catalog;
const { locate, toolEnvironment } = require('./runtime');
const { validName } = require('./projects');

const { window, commands, Uri } = vscode;
const windows = process.platform === 'win32';

async function confirm(question, detail, label) {
  const answer = await window.showWarningMessage(question, { modal: true, detail }, label);
  return answer === label;
}

async function external(key) {
  if (Object.hasOwn(links, key)) await vscode.env.openExternal(Uri.parse(links[key]));
}

async function terminal(cwd, name = 'Mobile Workbench') {
  const session = window.createTerminal({ name, cwd, env: toolEnvironment(await locate()) });
  session.show();
}

async function runExpo(dir, key, name) {
  if (key === 'create' ? !validName(name) : !Object.hasOwn(expoCommands, key)) return;
  const command = (windows ? 'npx.cmd ' : 'npx ') + (key === 'create'
    ? 'create-expo-app@latest ' + name : expoCommands[key]);
  const warning = {
    create: t('This will download packages and create a project. When it finishes, choose Open Expo and select the new folder.', 'Командата изтегля пакети и създава проект. След като приключи, избери „Отвори Expo“ и посочи новата папка.'),
    go: t('Expo will serve your app on the local network. Use trusted Wi-Fi. Press Ctrl+C to stop.', 'Expo ще стартира сървър за локалната мрежа. Използвай доверена Wi-Fi мрежа. Спира се с Ctrl+C.'),
    configure: t('Expo may link this project to your account and change its configuration.', 'Expo може да свърже проекта с профила ти и да промени конфигурацията.'),
    ios: t('The source will be uploaded to Expo for a build. Check your quota, account and Apple signing.', 'Кодът се качва за компилация в Expo. Провери квотата, профила и подписването от Apple.'),
    android: t('The source will be uploaded to Expo for a build. Check your quota and signing keys.', 'Кодът се качва за компилация в Expo. Провери квотата и ключовете за подписване.'),
    submit: t('This will send the selected build to App Store Connect. Check the account and version.', 'Избраната компилация ще се изпрати в App Store Connect. Провери профила и версията.'),
    play: t('This will send the selected build to Google Play. Check the account, version and track.', 'Избраната компилация ще се изпрати в Google Play. Провери профила, версията и канала.')
  }[key] || '';
  if (!await confirm(t('Run this command?', 'Да стартирам ли тази команда?'), [dir, command,
    t('npx may download and run packages from npm.', 'npx може да изтегли и изпълни пакети от npm.'), warning].filter(Boolean).join('\n\n'), t('Run', 'Изпълни'))) return;
  // A fresh terminal avoids injecting text into a running application. No paths interpolated into shell input.
  const session = window.createTerminal({
    name: 'Expo · ' + key, cwd: dir,
    ...(windows ? { shellPath: path.join(process.env.SystemRoot, 'System32', 'cmd.exe'), shellArgs: ['/d'] } : {})
  });
  session.show();
  session.sendText(command);
}

function listTools(env) {
  return catalog.tools.map(({ key, title, type, glyph, before, after, info, id, command, runtime, winget }) => {
    const installed = id ? Boolean(vscode.extensions.getExtension(id)) : !!env[runtime];
    const label = installed
      ? (command ? t('Open', 'Отвори') : id ? t('Manage', 'Управление') : t('Terminal', 'Терминал'))
      : (id ? t('Install', 'Инсталирай') : env.winget && winget ? t('Install with WinGet', 'Инсталирай с WinGet') : t('Instructions ↗', 'Инструкции ↗'));
    return { key, title, type, glyph, before, after, info, installed, label };
  });
}

async function toolAction(key, env, cwd) {
  const tool = catalog.tools.find(t => t.key === key);
  if (!tool) return;
  if (!tool.id) {
    if (env[tool.runtime]) return terminal(cwd);
    if (!env.winget || !tool.winget) return vscode.env.openExternal(Uri.parse(tool.link));
    const args = ['install', '--id', tool.winget, '--exact', '--source', 'winget'];
    if (await confirm(t('Install ', 'Инсталация на ') + tool.title + t(' on Windows', ' за Windows'),
      'winget ' + args.join(' ') + '\n\n' + tool.info + t('\n\nRestart VS Code after installation.', '\n\nСлед инсталацията рестартирай VS Code.'), t('Install', 'Инсталирай'))) {
      const cwd = path.join(process.env.SystemRoot, 'System32');
      const session = window.createTerminal({
        name: tool.title, shellPath: path.join(cwd, 'cmd.exe'), shellArgs: ['/d'], cwd
      });
      session.show();
      session.sendText('"%LOCALAPPDATA%\\Microsoft\\WindowsApps\\winget.exe" ' + args.join(' '));
    }
    return;
  }
  if (!vscode.extensions.getExtension(tool.id)) {
    if (!await confirm(t('Install ', 'Да инсталирам ли ') + tool.title + '?', 'VS Code Marketplace\n' + tool.id + '\n\n' + tool.info, t('Install', 'Инсталирай'))) return;
    await commands.executeCommand('workbench.extensions.installExtension', tool.id);
    return;
  }
  const contributed = vscode.extensions.getExtension(tool.id).packageJSON.contributes?.commands || [];
  if (tool.command && contributed.some(c => c.command === tool.command)) {
    return commands.executeCommand(tool.command);
  }
  return commands.executeCommand('extension.open', tool.id);
}

module.exports = { confirm, external, terminal, runExpo, listTools, toolAction };

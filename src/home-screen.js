'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { t } = require('./i18n');

const supportedHome = project => ['swiftui', 'web', 'demo'].includes(project?.kind);
const iconLimit = 512 * 1024;
const invalidIcon = () => Error(t('Choose a square PNG from 180 to 1024 pixels, up to 512 KiB.',
  'Избери квадратен PNG с размер от 180 до 1024 пиксела и до 512 KiB.'));
const escape = text => text.replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function appName(text) {
  return typeof text === 'string' ? Array.from(text.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim()).slice(0, 32).join('') : '';
}

// Keep only rendering chunks. Do not copy paths, timestamps, text or EXIF
// metadata from the file picked by the user into a shareable image.
function publicIcon(input) {
  if (!Buffer.isBuffer(input) || input.length > iconLimit || input.length < 45 ||
      input.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw invalidIcon();
  const parts = [input.subarray(0, 8)];
  let size, data = false;
  for (let offset = 8; offset + 12 <= input.length;) {
    const length = input.readUInt32BE(offset);
    const type = input.toString('latin1', offset + 4, offset + 8);
    const end = offset + length + 12;
    if (end > input.length || !/^[a-zA-Z]{4}$/.test(type)) throw invalidIcon();
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) throw invalidIcon();
      size = input.readUInt32BE(offset + 8);
      if (size < 180 || size > 1024 || size !== input.readUInt32BE(offset + 12)) throw invalidIcon();
    } else if (type === 'IHDR') throw invalidIcon();
    if (type === 'IDAT' && length) data = true;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) parts.push(input.subarray(offset, end));
    if (type === 'IEND') {
      if (!data || length || end !== input.length) throw invalidIcon();
      return { bytes: Buffer.concat(parts), size };
    }
    offset = end;
  }
  throw invalidIcon();
}

async function pickIcon(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > iconLimit || !/\.png$/i.test(file)) throw invalidIcon();
  const opened = await fs.open(file, 'r');
  try {
    const info = await opened.stat();
    if (info.ino !== stat.ino || info.dev !== stat.dev || info.size !== stat.size || !info.isFile()) throw invalidIcon();
    const input = Buffer.alloc(info.size);
    const { bytesRead } = await opened.read(input, 0, info.size, 0);
    if (bytesRead !== info.size) throw invalidIcon();
    return publicIcon(input).bytes.toString('base64');
  } finally { await opened.close(); }
}

function homeAssets({ name, icon }, token = crypto.randomBytes(24).toString('base64url')) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) throw Error('Invalid Home Screen link');
  const label = appName(name) || 'Mobile Workbench';
  const safe = escape(label);
  const { bytes, size } = publicIcon(icon);
  const iconPath = 'mw-icon-' + crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.png';
  const manifestPath = 'mw-app.webmanifest';
  const dimensions = size + 'x' + size;
  const manifest = {
    id: './', name: label, short_name: label, start_url: './', scope: './',
    display: 'standalone', background_color: '#151722', theme_color: '#151722',
    icons: [{ src: './' + iconPath, type: 'image/png', sizes: dimensions }]
  };
  const prefix = '/' + token + '/';
  const head = [
    '<title>' + safe + '</title>',
    '<meta name="mw-home-screen" content="enabled">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="' + safe + '">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
    '<link rel="manifest" href="' + prefix + manifestPath + '">',
    '<link rel="apple-touch-icon" href="' + prefix + iconPath + '">',
    '<link rel="icon" type="image/png" sizes="' + dimensions + '" href="' + prefix + iconPath + '">'
  ].join('\n');
  const files = new Map([
    [manifestPath, { type: 'application/manifest+json', body: JSON.stringify(manifest) }],
    [iconPath, { type: 'image/png', body: bytes }]
  ]);
  return { token, head, files };
}

let defaultIcon;
async function homeSettings(context, project, key) {
  const saved = context.workspaceState.get(key, {});
  const name = appName(saved.name) || appName(project.name) || 'Mobile Workbench';
  if (!defaultIcon) defaultIcon = publicIcon(await fs.readFile(path.join(__dirname, '../media/icon.png'))).bytes;
  let icon = defaultIcon;
  if (typeof saved.icon === 'string' && saved.icon.length <= 700000) {
    try { icon = publicIcon(Buffer.from(saved.icon, 'base64')).bytes; }
    catch { /* Fall back to the bundled icon if local preferences are damaged. */ }
  }
  return { name, icon, custom: icon !== defaultIcon };
}

async function customizeHome(context, project, key, action) {
  const { window } = require('vscode');
  const settings = context.workspaceState.get(key, {});
  if (action === 'name') {
    const value = await window.showInputBox({
      title: t('Name on the Home Screen', 'Име на началния екран'),
      value: appName(settings.name) || appName(project.name),
      prompt: t('Use a short name so it fits below the icon.', 'Избери кратко име, за да се побере под иконата.'),
      validateInput: name => appName(name) && Array.from(name.trim()).length <= 32 ? undefined :
        t('Enter a name up to 32 characters.', 'Въведи име до 32 знака.')
    });
    if (!appName(value)) return;
    await context.workspaceState.update(key, { ...settings, name: appName(value) });
  } else if (action === 'icon') {
    const result = await window.showOpenDialog({
      title: t('Copy a square icon for this preview · 180–1024 px · up to 512 KiB', 'Копирай квадратна икона за този преглед · 180–1024 px · до 512 KiB'),
      filters: { PNG: ['png'] }, canSelectFiles: true, canSelectFolders: false, canSelectMany: false
    });
    if (result?.[0]?.scheme !== 'file') return;
    const icon = await pickIcon(result[0].fsPath);
    await context.workspaceState.update(key, { ...settings, icon });
  } else if (action === 'reset') {
    await context.workspaceState.update(key, undefined);
  }
}

module.exports = { homeAssets, homeSettings, supportedHome, customizeHome, pickIcon, publicIcon, appName };

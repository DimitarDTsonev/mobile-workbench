'use strict';
const { t } = require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { isLocalAddress } = require('./server');

function validName(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value)
    && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(value);
}

function localUrl(text) {
  try {
    const url = new URL(text);
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
      && !url.username && !url.password && url.port && Number(url.port) >= 1024) return url.href;
  } catch { /* Invalid address */ }
  return undefined;
}

function lanChoices(interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, list]) => (list || [])
    .filter(ip => !ip.internal && ip.family === 'IPv4' && isLocalAddress(ip.address) && ip.address !== '127.0.0.1')
    .map(ip => ({ label: name, description: ip.address })));
}

function contains(root, directory) {
  const relative = path.relative(root, directory);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

async function validateFolder(dir, roots) {
  const root = roots.find(r => contains(r, dir));
  if (!root) throw Error(t('The project must be inside an open workspace folder.', 'Проектът трябва да е в отворена работна папка.'));
  const real = await fs.realpath(dir);
  if (!contains(await fs.realpath(root), real) || !(await fs.lstat(dir)).isDirectory()) {
    throw Error(t('Select a regular folder inside your project.', 'Избери обикновена папка в проекта.'));
  }
}

async function validateProject(project, roots) {
  const { dir, kind } = project;
  await validateFolder(dir, roots);
  if (!['web', 'expo', 'local'].includes(kind)) throw Error(t('Unknown project type.', 'Непознат вид проект.'));
  if (kind === 'local' || project.url !== undefined) {
    if (!localUrl(project.url)) throw Error(t('Enter a local HTTP URL including a port.', 'Избери локален HTTP адрес с порт.'));
    if (kind === 'local') return;
  }
  const file = kind === 'web' ? 'index.html' : 'package.json';
  const full = path.join(dir, file);
  const info = await fs.lstat(full).catch(() => undefined);
  if (!info?.isFile() || info.nlink !== 1) throw Error(t('Missing regular file in this folder ', 'В избраната папка липсва обикновен файл ') + file + '.');
  if (kind === 'expo') {
    const pkg = JSON.parse(await fs.readFile(full, 'utf8'));
    if (!pkg.dependencies?.expo && !pkg.devDependencies?.expo) throw Error(t('The expo dependency is missing from package.json.', 'В package.json липсва зависимостта expo.'));
  }
}

async function newProjectPath(base, name) {
  if (!validName(name)) throw Error(t('Invalid project name.', 'Невалидно име на проект.'));
  const dir = path.join(base, name);
  try {
    await fs.lstat(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return dir;
    throw error;
  }
  throw Error(t('A file or directory already uses this name. Choose a different name.', 'Има папка или файл с това име. Избери друго име.'));
}

async function createWeb(base, name, template) {
  const dir = await newProjectPath(base, name);
  await fs.mkdir(dir);
  const web = path.join(dir, 'web');
  if (template) {
    await fs.cp(template, web, { recursive: true, errorOnExist: true, force: false });
  } else {
    await fs.mkdir(web);
    await fs.writeFile(path.join(web, 'index.html'), [
      '<!doctype html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      '  <title>' + name + '</title>', '  <link rel="stylesheet" href="./style.css">', '</head>',
      '<body>', '  <main>', '    <h1>' + name + '</h1>', '    <p>My first screen</p>',
      '    <button>Tap me</button>', '  </main>', '  <script src="./app.js"></script>', '</body>', '</html>', ''
    ].join('\n'), { flag: 'wx' });
    await fs.writeFile(path.join(web, 'style.css'), [
      'body { margin: 0; min-height: 100dvh; display: grid; place-items: center; font: 18px system-ui; color: #173c36; background: #f3f6eb; }',
      'main { padding: 2rem; text-align: center; overflow-wrap: anywhere; min-width: 0; }',
      'button { font: inherit; background: #173c36; color: white; border: 0; border-radius: 2em; padding: 12px 24px; }', ''
    ].join('\n'), { flag: 'wx' });
    await fs.writeFile(path.join(web, 'app.js'), "document.querySelector('button').onclick = () => {\n  document.querySelector('p').textContent = 'Hello from your phone!';\n};\n", { flag: 'wx' });
  }
  return { dir: web, name, kind: 'web' };
}

module.exports = { validName, localUrl, lanChoices, contains, validateFolder, validateProject, newProjectPath, createWeb };

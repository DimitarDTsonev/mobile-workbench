'use strict';
const { t } = require('./i18n');

const fs = require('node:fs/promises');
const path = require('node:path');
const { publicFile } = require('./server');

function inside(root, target) {
  const rel = path.relative(root, target);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

// Each excluded subtree counts once. The destination's parent must exist.
async function exportSite(root, dest) {
  root = path.resolve(root);
  dest = path.resolve(dest);
  if (!(await fs.lstat(root)).isDirectory()) throw new Error(t('Choose a folder without a symbolic link.', 'Избери папка без символна връзка.'));
  const source = await fs.realpath(root);
  const parent = await fs.realpath(path.dirname(dest));
  const output = path.join(parent, path.basename(dest));
  if (inside(root, dest) || inside(source, output)) {
    throw new Error(t('Choose a location outside the app folder.', 'Избери място извън папката на приложението.'));
  }

  const files = [];
  let skipped = 0;
  async function collect(folder, prefix) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const rel = prefix + entry.name;
      const directory = entry.isDirectory();
      // Check the whole relative path before descending into any directory.
      if (!publicFile(directory ? rel + '/index.html' : rel)) {
        skipped++;
        continue;
      }
      const full = path.join(folder, entry.name);
      const info = await fs.lstat(full);
      if (info.isSymbolicLink() || !inside(source, await fs.realpath(full))) {
        skipped++;
      } else if (directory && info.isDirectory()) {
        await collect(full, rel + '/');
      } else if (info.isFile() && info.nlink === 1) {
        files.push({ full, rel, info });
      } else {
        skipped++;
      }
    }
  }
  await collect(source, '');
  if (!files.some(file => file.rel === 'index.html' && file.info.size > 0)) {
    throw new Error(t('The app folder requires a non-empty index.html without links.', 'Нужен е непразен файл index.html без връзки в папката на приложението.'));
  }

  // mkdir without recursive mode reserves a new target and fails if it exists.
  await fs.mkdir(output);
  const created = new Set([output]);
  for (const { full, rel, info } of files) {
    let folder = output;
    for (const component of rel.split('/').slice(0, -1)) {
      folder = path.join(folder, component);
      if (!created.has(folder)) {
        await fs.mkdir(folder);
        created.add(folder);
      }
    }
    const current = await fs.lstat(full);
    if (!current.isFile() || current.nlink !== 1 || current.ino !== info.ino || current.dev !== info.dev) {
      throw new Error(t('Files changed during export. Try again.', 'Файловете се промениха по време на експортирането. Опитай отново.'));
    }
    await fs.copyFile(full, path.join(output, rel), fs.constants.COPYFILE_EXCL);
  }
  return { count: files.length, skipped };
}

module.exports = { exportSite };

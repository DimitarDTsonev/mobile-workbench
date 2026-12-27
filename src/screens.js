'use strict';
const { t } = require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const { contains, validateFolder } = require('./projects');
const { inspectNative } = require('./native-projects');
const { parseLayout } = require('./outline');

const platforms = {
  swiftui: { label: 'SwiftUI', detail: 'Swift · iOS', file: 'Focus/ContentView.swift', ext: '.swift' },
  compose: { label: 'Jetpack Compose', detail: 'Kotlin · Android', file: 'MainActivity.kt', ext: '.kt' },
  flutter: { label: 'Flutter', detail: 'Dart · Android + iOS', file: 'lib/main.dart', ext: '.dart' }
};
const isNative = kind => Object.hasOwn(platforms, kind);
const kindOf = target => Object.keys(platforms).find(key => platforms[key].ext === path.extname(target));

function example(kind) {
  if (!isNative(kind)) throw Error(t('Unknown platform.', 'Непозната платформа.'));
  const dir = path.join(__dirname, 'templates', kind);
  return { name: 'Focus', kind, dir, entry: path.join(dir, platforms[kind].file), sample: true };
}

async function guardedFile(dir, target) {
  if (!contains(dir, target) || !contains(await fs.realpath(dir), await fs.realpath(target))) {
    throw Error(t('Select a file inside the app folder.', 'Избери файл в папката на приложението.'));
  }
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024) {
    throw Error(t('Choose a regular file up to 512 KB.', 'Прегледът приема обикновени файлове до 512 KB.'));
  }
}

async function reopen(project, roots) {
  const { dir, kind, entry } = project;
  await validateFolder(dir, roots);
  const current = project.loose
    ? { dir, kind, name: path.basename(entry), entry, loose: true }
    : await inspectNative(dir, kind);
  if (entry && kindOf(entry) === kind) {
    await guardedFile(dir, entry);
    current.entry = entry;
  }
  return current;
}

// A stand-alone view is useful even if the containing project has a nonstandard layout.
async function fromFile(entry, roots, projects) {
  const kind = kindOf(entry);
  if (!kind) throw Error(t('Select a .swift, .kt or .dart file.', 'Избери файл с разширение .swift, .kt или .dart.'));
  const project = projects.filter(p => p.kind === kind && contains(p.dir, entry))
    .sort((a, b) => b.dir.length - a.dir.length)[0];
  if (project) return reopen({ ...project, entry }, roots);
  const dir = path.dirname(entry);
  return reopen({ kind, entry, dir, loose: true }, roots);
}

async function outlineFor(project, doc) {
  await guardedFile(project.dir, project.entry);
  const source = doc ? doc.getText() : await fs.readFile(project.entry, 'utf8');
  if (source.length > 512 * 1024) throw Error(t('Choose a UI file up to 512 KB.', 'Избери UI файл до 512 KB.'));
  const outline = parseLayout(project.kind, source);
  return { outline, filename: path.basename(project.entry), dirty: !!doc?.isDirty };
}

async function addWorkflow(dir) {
  let folder = dir;
  for (const name of ['.github', 'workflows']) {
    folder = path.join(folder, name);
    try { await fs.mkdir(folder); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (!(await fs.lstat(folder)).isDirectory()) throw Error(t('Workflow paths cannot include links.', 'Не се поддържат връзки в пътя на workflow файла.'));
  }
  const dest = path.join(folder, 'ios-simulator.yml');
  try {
    await fs.copyFile(path.join(__dirname, 'ios-simulator.yml'), dest, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code === 'EEXIST') throw Error(t('ios-simulator.yml already exists. The original file is unchanged.', 'Вече има ios-simulator.yml. Файлът е запазен без промени.'));
    throw error;
  }
  return dest;
}

module.exports = { platforms, isNative, example, reopen, fromFile, outlineFor, addWorkflow };

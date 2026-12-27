'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { t } = require('./i18n');
const { contains, validateFolder } = require('./projects');
const { reopen } = require('./screens');
const { lex } = require('./swift-values');

const skipFolder = /^(?:build|DerivedData|Pods|Carthage|vendor|node_modules|target|SourcePackages|.*Tests?|.*\.(?:xcodeproj|xcworkspace|xcassets|framework|xcframework))$/i;
const fileLimit = 512 * 1024;
const totalLimit = 2 * 1024 * 1024;
const indexLimit = 16 * 1024 * 1024;
const indexFiles = 1024;
const fileCountError = () => Error(t('Local Run supports up to 128 Swift files.', 'Локалното изпълнение поддържа до 128 Swift файла.'));
const bytesError = () => Error(t('Local Run supports up to 2 MB of Swift source code.', 'Локалното изпълнение поддържа до 2 MB код на Swift.'));
const indexError = () => Error(t('Focused preview can index up to 1024 Swift files and 16 MiB. Select a smaller module.',
  'Фокусираният преглед индексира до 1024 Swift файла и 16 MiB. Избери по-малък модул.'));
const changed = () => Error(t('Swift source changed while reading. Save and try again.', 'Swift кодът се промени по време на четене. Запиши и опитай отново.'));
const signature = stat => [stat.dev, stat.ino, stat.nlink, stat.size, stat.ctimeNs, stat.mtimeNs].join(':');
const fileKey = file => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);

async function diskSource(file, stamp, size) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || signature(stat) !== stamp) throw changed();
    const data = Buffer.alloc(size);
    for (let offset = 0; offset < size;) {
      const { bytesRead } = await handle.read(data, offset, size - offset, offset);
      if (!bytesRead) throw changed();
      offset += bytesRead;
    }
    if (signature(await handle.stat({ bigint: true })) !== stamp) throw changed();
    return data.toString('utf8');
  } finally { await handle.close(); }
}

// Index only direct view constructors in top-level SwiftUI declarations. The
// interpreter's bounded lexer already skips comments and literal contents.
function unitsOf(source, filename, entry) {
  if (!/\bstruct\b/.test(source)) return [];
  let tokens;
  try { tokens = lex(source); }
  catch (error) {
    if (entry) throw Error(filename + ' · ' + error.message);
    // An unrelated file can use syntax outside the local interpreter.
    // Unknown calls remain unsupported and will still fail when rendered.
    return [];
  }
  const identifier = /^[_\p{L}][_\p{L}\p{N}\p{M}]{0,179}$/u;
  const units = [];
  function findCalls(items, names) {
    for (let i = 0; i < items.length; i++) {
      const token = items[i];
      if (token.items) findCalls(token.items, names);
      else if (['(', '{'].includes(items[i + 1]?.value) && identifier.test(token.value)) names.add(token.value);
    }
  }
  for (let i = 0; i < tokens.length; ++i) {
    if (tokens[i].value !== 'struct' || tokens[i + 2]?.value !== ':') continue;
    const type = tokens[i + 3]?.value;
    if (type !== 'View' && type !== 'App') continue;
    const name = tokens[i + 1].value;
    if (!identifier.test(name)) continue;
    let j = i + 4;
    while (tokens[j] && !['{', 'struct'].includes(tokens[j].value)) ++j;
    if (tokens[j]?.value !== '{') continue;
    const calls = new Set();
    findCalls(tokens[j].items, calls);
    units.push({ type, name, calls: [...calls] });
    i = j;
  }
  return units;
}

function reachable(records) {
  const all = new Map();
  let cost = 0;
  for (const record of records) for (const unit of record.units) {
    cost += unit.calls.length + 1;
    if (cost > 65536) throw indexError();
    const previous = all.get(unit.name);
    all.set(unit.name, previous ? { ambiguous: true } : { record, unit });
  }
  const entry = records[0].units;
  const root = entry.find(unit => unit.type === 'App') || entry.find(unit => unit.name === 'ContentView') || entry[0];
  if (!root) throw Error(t('Focused preview needs a View or App declaration in the selected file.',
    'За фокусиран преглед избери файл с декларация View или App.'));
  const selected = new Map();
  const queue = new Set([root.name]);
  let bytes = 0;
  for (const name of queue) {
    const target = all.get(name);
    if (!target) continue;
    if (target.ambiguous) throw Error(t('Duplicate view name in the selected module · ', 'Повтарящо се име на изглед в модула · ') + name);
    const { record, unit } = target;
    if (!selected.has(record)) {
      if (selected.size >= 128) throw fileCountError();
      bytes += record.bytes;
      if (bytes > totalLimit) throw bytesError();
      selected.set(record, []);
    }
    selected.get(record).push(name);
    for (const call of unit.calls) if (all.has(call)) queue.add(call);
  }
  return { selected, root: root.name };
}

// The caller validates workspace membership or supplies the bundled example.
// A cache must belong to one preview session. Keep selected disk text and a
// bounded symbol index only. Editor overlays never enter the cache.
async function swiftSources(project, documents = [], options = {}) {
  const { dir, entry, kind, loose } = project;
  const focused = options.mode === 'focused';
  const cache = options.cache instanceof Map ? options.cache : undefined;
  const invalidEntry = () => Error(t('Select a regular .swift file inside the app folder.', 'Избери обикновен .swift файл в папката на приложението.'));
  if (kind !== 'swiftui' || !entry || !contains(dir, entry) || path.extname(entry) !== '.swift'
    || !(await fs.lstat(dir)).isDirectory()) throw invalidEntry();

  const root = await fs.realpath(dir);
  const files = [];
  let scanned = 0;
  async function collect(folder, depth) {
    if (depth > 16) throw Error(t('Swift project exceeds 16 folder levels. Select a smaller app folder.', 'Проектът има над 16 нива папки. Избери по-малка папка с приложение.'));
    if (!(await fs.lstat(folder)).isDirectory() || !contains(root, await fs.realpath(folder))) return;
    for await (const item of await fs.opendir(folder)) {
      if (++scanned > 8192) throw Error(t('Too many files and folders to scan. Select a smaller app folder.', 'Прекалено много файлове и папки. Избери по-малка папка с приложение.'));
      if (item.name.startsWith('.') || item.isSymbolicLink()) continue;
      const target = path.join(folder, item.name);
      if (item.isDirectory() && !skipFolder.test(item.name)) {
        await collect(target, depth + 1);
      } else if (item.isFile() && item.name.endsWith('.swift') && item.name !== 'Package.swift') {
        files.push(target);
        if (files.length > (focused ? indexFiles : 128)) throw focused ? indexError() : fileCountError();
      }
    }
  }

  if (loose) {
    if (path.relative(dir, path.dirname(entry))) throw invalidEntry();
    files.push(entry);
  } else {
    await collect(dir, 0);
    files.sort();
    const active = files.findIndex(file => !path.relative(file, entry));
    if (active < 0) throw invalidEntry();
    files.unshift(...files.splice(active, 1));
  }

  const overlays = new Map();
  for (const doc of documents) {
    if (doc.uri.scheme !== 'file') continue;
    const key = fileKey(doc.uri.fsPath);
    if (!overlays.has(key)) overlays.set(key, doc);
  }

  async function inspect(file) {
    const info = await fs.lstat(file, { bigint: true });
    if (!info.isFile() || info.nlink !== 1n || !contains(root, await fs.realpath(file))) {
      if (file === files[0]) throw invalidEntry();
      return;
    }
    const filename = path.relative(dir, file).split(path.sep).join('/');
    const tooLarge = () => Error(filename + t(' exceeds the 512 KB Swift file limit.', ' надвишава ограничението от 512 KB за Swift файл.'));
    if (info.size > BigInt(fileLimit)) throw tooLarge();
    const doc = overlays.get(fileKey(file));
    const stamp = signature(info);
    const previous = !doc && cache?.get(file);
    const cached = previous?.stamp === stamp ? previous : undefined;
    let source = doc ? doc.getText() : cached?.source;
    let units = cached?.units;
    const size = Number(info.size);
    if (source === undefined && (!focused || !units || file === files[0])) source = await diskSource(file, stamp, size);
    const bytes = source === undefined ? cached.bytes : Buffer.byteLength(source);
    if (bytes > fileLimit) throw tooLarge();
    if (focused && !units) units = unitsOf(source, filename, file === files[0]);
    return { file, filename, source, stamp, units, bytes, size, overlay: !!doc };
  }

  const records = [];
  let total = 0;
  for (let start = 0; start < files.length; start += 8) {
    const batch = await Promise.all(files.slice(start, start + 8).map(inspect));
    for (const record of batch) {
      if (!record) continue;
      total += record.bytes;
      if (total > (focused ? indexLimit : totalLimit)) throw focused ? indexError() : bytesError();
      records.push(record);
    }
  }
  const result = focused && reachable(records);
  const sources = [];
  const next = cache && new Map();
  for (const record of records) {
    const { file, filename, stamp, units, bytes } = record;
    const selected = !focused || result.selected.has(record);
    const first = file === files[0];
    const source = selected ? record.source ?? await diskSource(file, stamp, record.size) : undefined;
    if (selected) {
      const row = { filename, source, entry: first };
      if (focused) {
        row.focusedTypes = result.selected.get(record);
        if (first) row.focusRoot = result.root;
      }
      sources.push(row);
    }
    if (next && !record.overlay) next.set(file, { stamp, bytes, source, units });
  }
  if (cache) {
    cache.clear();
    for (const [file, value] of next) cache.set(file, value);
  }
  return sources;
}

// An editor command can start on ContentView.swift before the user has ever
// opened the containing project in Studio. Stop at the workspace boundary.
async function swiftProjectForRun(project, roots) {
  if (!project.loose) return project;
  for (let dir = project.dir; roots.some(root => contains(root, dir)); dir = path.dirname(dir)) {
    await validateFolder(dir, roots);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    if (entries.some(item => item.isDirectory() && /\.(xcodeproj|xcworkspace)$/.test(item.name))) {
      return reopen({ dir, entry: project.entry, kind: 'swiftui' }, roots);
    }
    if (dir === path.dirname(dir)) break;
  }
  return project;
}

module.exports = { swiftSources, swiftProjectForRun };

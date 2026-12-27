'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { example } = require('../src/screens');
const { swiftSources } = require('../src/swift-sources');

async function workspace(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-swift-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const dir = path.join(base, 'App');
  await fs.mkdir(dir);
  const entry = path.join(dir, 'View.swift');
  await fs.writeFile(entry, 'saved');
  return { dir, entry, kind: 'swiftui' };
}

function document(fsPath, text, scheme = 'file') {
  return { uri: { scheme, fsPath }, isDirty: true, getText: () => text };
}

test('bundled SwiftUI app includes the selected screen followed by its app declaration', async () => {
  const files = await swiftSources(example('swiftui'));
  assert.deepEqual(files.map(f => f.filename), ['Focus/ContentView.swift', 'Focus/FocusApp.swift']);
  assert.match(files[1].source, /@main/);
});

test('uses editor contents across the project without loading unrelated files or changing disk', async t => {
  const project = await workspace(t);
  const { dir, entry } = project;
  for (const name of ['.git', '.build', 'vendor', 'Pods', 'build', 'AppUITests', 'Tests', 'App.xcodeproj', 'Views']) {
    await fs.mkdir(path.join(dir, name));
    await fs.writeFile(path.join(dir, name, 'Item.swift'), 'saved');
  }
  await fs.writeFile(path.join(dir, 'Package.swift'), 'manifest');
  await fs.writeFile(path.join(dir, 'App.swift'), 'main');
  const documents = [
    document(entry, 'diff', 'git'), document(entry, 'active'),
    document(path.join(dir, 'Views', 'Item.swift'), 'промяна'),
    document(path.join(dir, 'Missing.swift'), 'missing'),
    document(path.join(dir, '..', 'App.swift'), 'outside')
  ];
  assert.deepEqual(await swiftSources(project, documents), [
    { filename: 'View.swift', source: 'active', entry: true },
    { filename: 'App.swift', source: 'main', entry: false },
    { filename: 'Views/Item.swift', source: 'промяна', entry: false }
  ]);
  assert.deepEqual(await swiftSources({ ...project, loose: true }), [
    { filename: 'View.swift', source: 'saved', entry: true }
  ]);
});

test('skips links and rejects linked or out-of-project entries even if open in the editor', async t => {
  const project = await workspace(t);
  const { dir } = project;
  const outside = path.join(dir, '..', 'Outside');
  await fs.mkdir(outside);
  const external = path.join(outside, 'Other.swift');
  await fs.writeFile(external, 'outside');
  const hard = path.join(dir, 'Hard.swift');
  await fs.link(external, hard);
  await fs.symlink(outside, path.join(dir, 'Link'), 'junction');
  const entries = [hard, external, path.join(dir, 'Link', 'Other.swift')];
  const documents = entries.map(file => document(file, 'skip'));
  assert.deepEqual((await swiftSources(project, documents)).map(f => f.filename), ['View.swift']);
  for (const entry of entries) {
    for (const loose of [true, false]) {
      await assert.rejects(swiftSources({ ...project, entry, loose }, documents), /regular .swift/);
    }
  }
});

test('bounds UTF-8 bytes for saved files, unsaved edits and the whole app', async t => {
  const project = await workspace(t);
  const full = 'я'.repeat(256 * 1024);
  await assert.rejects(swiftSources(project, [document(project.entry, full + '!')]), /512 KB/);
  await fs.writeFile(project.entry, full + '!');
  await assert.rejects(swiftSources(project), /512 KB/);
  await fs.writeFile(project.entry, 'x');
  for (let i = 0; i < 4; i++) await fs.writeFile(path.join(project.dir, i + '.swift'), full);
  await assert.rejects(swiftSources(project), /2 MB/);
});

test('rejects excessive nesting and Swift file counts instead of running partial source', async t => {
  const deep = await workspace(t);
  await fs.mkdir(path.join(deep.dir, ...Array(17).fill('a')), { recursive: true });
  await assert.rejects(swiftSources(deep), /16 folder/);
  const wide = await workspace(t);
  for (let i = 0; i < 128; i++) await fs.writeFile(path.join(wide.dir, i + '.swift'), '');
  await assert.rejects(swiftSources(wide), /128 Swift files/);
});

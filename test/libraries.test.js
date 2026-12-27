'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const { libraryCatalog } = require('../src/release-libraries');
const { releaseAction } = require('../src/release');
const { dependencyEdit } = require('../src/dependencies');
const { setLanguage } = require('../src/i18n');

test('offline library catalog offers examples in ten categories per platform with controlled documentation targets', async () => {
  for (const kind of ['swiftui', 'compose', 'flutter']) {
    const items = libraryCatalog(kind);
    assert.equal(new Set(items.map(item => item.category)).size, 10);
    assert.equal(new Set(items.map(item => item.id)).size, items.length);
    let source = kind === 'swiftui' ? '' : await fs.readFile(path.join(__dirname, '../src/templates', kind,
      kind === 'compose' ? 'app/build.gradle.kts' : 'pubspec.yaml'), 'utf8');
    for (const item of items) {
      assert.ok(item.license && item.note && item.summary && item.code);
      assert.equal(new URL(item.url).protocol, 'https:');
      if (item.repo) assert.match(item.repo, /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\.git$/);
      if (!item.value) continue;
      const edit = dependencyEdit(kind, source, item.value);
      source = source.slice(0, edit.offset) + edit.text + source.slice(edit.offset);
      assert.ok(source.includes(item.value));
      assert.throws(() => dependencyEdit(kind, source, item.value), /already declared/);
    }
    try {
      setLanguage('bg');
      const bg = libraryCatalog(kind);
      assert.deepEqual(bg.map(item => item.id), items.map(item => item.id));
      for (let i = 0; i < items.length; i++) assert.notEqual(bg[i].summary, items[i].summary);
    } finally { setLanguage('en'); }
  }
  assert.deepEqual(libraryCatalog('constructor'), []);
});

test('Webview cannot open arbitrary URLs or pass package coordinates through the guide handler', async () => {
  const links = [];
  const host = { env: { openExternal: url => links.push(url) }, Uri: { parse: url => url }, workspace: { isTrusted: true } };
  const app = { sample: true, kind: 'flutter' };
  const action = (action, id) => releaseAction(app, { action, id }, {}, host);
  await action('guide', 'constructor');
  await action('libraryGuide', 'https://other.invalid');
  await action('libraryGuide', 'http: ^1.2.0');
  assert.equal(links.length, 0);
  await action('libraryGuide', 'network-dio');
  assert.equal(links.length, 1);
  assert.match(links[0], /^https:\/\/pub\.dev\/packages\/dio\//);
  await assert.rejects(action('addLibrary', 'network-dio'), /trusted/);
  host.workspace.isTrusted = false;
  await action('libraryGuide', 'network-dio');
  assert.equal(links.length, 1);
});

test('gallery editing lets the user approve one exact declaration and blocks automatic downloads', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-review-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'pubspec.yaml');
  const source = 'name: test\ndependencies:\n  flutter:\n    sdk: flutter\n';
  let text = source, approve = false, calls = 0;
  await fs.writeFile(file, source);
  const doc = { version: 1, isDirty: false, getText: () => text, positionAt: n => n };
  const vscode = {
    Uri: { file: f => f }, Range: class {},
    workspace: { isTrusted: true, getWorkspaceFolder: () => ({ uri: { scheme: 'file', fsPath: dir } }),
      openTextDocument: () => doc, getConfiguration: () => ({ get: () => 'off' }) },
    window: {
      showInformationMessage: (title, opts, label) => {
        calls++;
        assert.ok(opts.modal);
        assert.match(opts.detail, /dio: \^5\.8\.0\+1/);
        assert.match(opts.detail, /MIT/);
        if (approve) return label;
      },
      showTextDocument: () => ({
        revealRange() {},
        edit(fn) { fn({ insert(offset, value) { text = text.slice(0, offset) + value + text.slice(offset); } }); return true; }
      })
    }
  };
  const script = require.resolve('../src/dependencies');
  const local = createRequire(script);
  const scope = { module: {}, require(id) {
    if (id === 'vscode') return vscode;
    if (id === './runtime') throw Error('unexpected SDK invocation');
    return local(id);
  } };
  vm.runInNewContext(await fs.readFile(script, 'utf8'), scope, { filename: script });
  const choose = id => scope.module.exports.editDependencies({ kind: 'flutter', dir }, id);
  await choose('network-dio:other');
  assert.equal(calls, 0);
  await choose('network-dio');
  assert.equal(text, source);
  approve = true;
  await choose('network-dio');
  assert.equal(calls, 2);
  assert.match(text, /dio: \^5\.8\.0\+1/);
  assert.equal(await fs.readFile(file, 'utf8'), source);
  await assert.rejects(choose('network-dio'), /already declared/);
});

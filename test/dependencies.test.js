'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { presets, swiftPackages, dependencyEdit } = require('../src/dependencies');

for (const [kind, relative] of [['compose', 'app/build.gradle.kts'], ['flutter', 'pubspec.yaml']]) {
  test(kind + ' curated packages fit the template without duplicate declarations', async () => {
    let text = await fs.readFile(path.join(__dirname, '../src/templates', kind, relative), 'utf8');
    const choices = presets(kind);
    assert.equal(choices.length, 2);
    for (const group of choices) for (const item of group.libraries) {
      const edit = dependencyEdit(kind, text, item.value);
      text = text.slice(0, edit.offset) + edit.text + text.slice(edit.offset);
      assert.throws(() => dependencyEdit(kind, text, item.value), /already declared/);
      assert.ok(text.includes(item.value));
    }
  });
}

test('Swift Package Manager recommendations point to explicit HTTPS repositories', () => {
  assert.ok(swiftPackages().length >= 3);
  for (const entry of swiftPackages()) assert.match(entry.detail, /^https:\/\/github\.com\/[\w-]+\/[\w-]+\.git$/);
});

async function fixture(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-libraries-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = 'dependencies:\r\n  flutter:\r\n    sdk: flutter\r\n  http: ^1.2.0\r\n';
  await fs.writeFile(path.join(dir, 'pubspec.yaml'), source);
  const events = [];
  let value = source;
  const document = {
    version: 1, isDirty: !!options.dirty, getText: () => value, positionAt: offset => offset,
    save: async () => events.push('saved')
  };
  const vscode = {
    Uri: { file: f => f }, Range: class {},
    workspace: {
      isTrusted: true, getWorkspaceFolder: () => ({ uri: { scheme: 'file', fsPath: dir } }),
      openTextDocument: async () => document, getConfiguration: () => ({ get: () => 'off' })
    },
    window: {
      showTextDocument: () => ({
        revealRange() {},
        edit: callback => {
          callback({ insert(offset, text) { value = value.slice(0, offset) + text + value.slice(offset); } });
          events.push('edit');
          return true;
        }
      }),
      showQuickPick: (items, settings) => {
        if (!settings.canPickMany) return items[1];
        assert.ok(items.every(item => !item.value.startsWith('http:')));
        return [items[0]];
      },
      showInformationMessage: (title, settings, ...buttons) => {
        assert.equal(settings.modal, true);
        assert.match(settings.detail, /cached_network_image/);
        assert.doesNotMatch(settings.detail, /flutter_svg/);
        events.push('review');
        if (options.modified) document.version++;
        if (options.approve) return buttons.at(-1);
      }
    }
  };
  const entry = require.resolve('../src/dependencies');
  const local = createRequire(entry);
  const runtime = { nativeAction: (project, key) => events.push('review ' + key) };
  const scope = {
    module: {}, require: id => id === 'vscode' ? vscode : id === './runtime' ? runtime : local(id)
  };
  vm.runInNewContext(await fs.readFile(entry, 'utf8'), scope, { filename: entry });
  return { events, source, value: () => value, apply: () => scope.module.exports.editDependencies({ kind: 'flutter', dir }) };
}

test('cancelled or stale package review leaves the document intact and runs nothing', async t => {
  const f = await fixture(t);
  await f.apply();
  assert.equal(f.value(), f.source);
  assert.deepEqual(f.events, ['review']);
  const stale = await fixture(t, { modified: true, approve: true });
  await assert.rejects(stale.apply(), /file changed/);
  assert.deepEqual(stale.events, ['review']);
});

test('the chosen library alone is inserted and an existing dirty document is never saved', async t => {
  const f = await fixture(t, { approve: true, dirty: true });
  await f.apply();
  assert.deepEqual(f.events, ['review', 'edit']);
  assert.match(f.value(), /cached_network_image: \^3.4.1\r\n/);
  assert.doesNotMatch(f.value(), /flutter_svg/);
  assert.equal(f.value().match(/http:/g).length, 1);
  const fresh = await fixture(t, { approve: true });
  await fresh.apply();
  assert.deepEqual(fresh.events, ['review', 'edit', 'saved', 'review packages']);
});

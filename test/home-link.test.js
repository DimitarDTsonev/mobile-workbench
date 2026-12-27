'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { HomeLink } = require('../src/home-link');

const link = { host: '192.168.10.1', port: 1024, token: 'A_-5'.repeat(8) };
const app = { dir: 'private-folder', kind: 'swiftui' };

function fixture() {
  const values = new Map();
  const secrets = {
    get: key => values.get(key),
    store: (key, value) => values.set(key, value),
    delete: key => values.delete(key)
  };
  return { values, forProject: project => new HomeLink({ secrets }, project) };
}

test('Home Screen links live in secret storage with opaque project-specific keys', async () => {
  const { values, forProject } = fixture();
  const first = forProject(app);
  assert.equal(await first.read(), undefined);
  await first.save({ ...link, unused: 'excluded' });
  const [key, saved] = [...values][0];
  assert.equal(first.key, key);
  assert.ok(!key.includes(app.dir) && !key.includes(link.token));
  assert.deepEqual(JSON.parse(saved), link);
  assert.deepEqual(await forProject({ ...app, name: 'Renamed' }).read(), link);
  for (const change of [{ dir: 'other' }, { sample: true }, { kind: 'web' }]) {
    assert.equal(await forProject({ ...app, ...change }).read(), undefined);
  }
  await first.save({ ...link, port: 65535 });
  assert.equal((await first.read()).port, 65535);
  await first.forget();
  assert.equal(await first.read(), undefined);
  assert.equal(values.size, 0);
});

test('only loose files have distinct links for each entry in one directory', () => {
  const { forProject } = fixture();
  const key = (entry, loose) => forProject({ ...app, entry, loose }).key;
  assert.equal(key('One.swift', false), key('Two.swift', false));
  assert.notEqual(key('One.swift', true), key('Two.swift', true));
  assert.notEqual(key('One.swift', true), key('One.swift', false));
});

test('built-in SwiftUI and web demo links survive updates independently', async () => {
  const { forProject } = fixture();
  for (const demo of [{ kind: 'swiftui', sample: true }, { kind: 'demo' }]) {
    const first = forProject({ ...demo, dir: 'version-one' });
    assert.equal(await first.read(), undefined);
    await first.save(link);
    assert.deepEqual(await forProject({ ...demo, dir: 'version-two' }).read(), link);
  }
});

test('invalid addresses and corrupted secrets never produce a reusable link', async () => {
  const { values, forProject } = fixture();
  const item = forProject(app);
  await item.save(link);
  const [key] = values.keys();
  for (const change of [{ host: '8.8.8.8' }, { host: '10.0.0.999' }, { host: 'localhost' },
    { port: 1023 }, { port: 65536 }, { port: '3000' }, { port: 1234.5 },
    { token: 'x'.repeat(31) }, { token: '/'.repeat(32) }, { token: 'a'.repeat(33) }]) {
    const invalid = { ...link, ...change };
    await assert.rejects(item.save(invalid));
    assert.deepEqual(await item.read(), link);
    values.set(key, JSON.stringify(invalid));
    assert.equal(await item.read(), undefined);
    await item.save(link);
  }
  values.set(key, '{');
  assert.equal(await item.read(), undefined);
});

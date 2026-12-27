'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { exportSite } = require('../src/export');

const linkKind = process.platform === 'win32' ? 'junction' : 'dir';
const page = '<!doctype html><title>Страница</title>';

async function fixture(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-export-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, 'www');
  const dest = path.join(tmp, 'www-built');
  await fs.mkdir(root);
  const index = path.join(root, 'index.html');
  await fs.writeFile(index, page);
  return { root, dest, index, tmp };
}

test('exports unchanged public assets and skips whole blocked trees', async t => {
  const { root, dest } = await fixture(t);
  for (const folder of ['node_modules', '.git', 'credentials', 'images/bg']) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
    await fs.writeFile(path.join(root, folder, 'graphic.png'), Buffer.from([1, 2, 255]));
    await fs.writeFile(path.join(root, folder, 'title.svg'), '<svg/>');
  }
  for (const name of ['package.json', '.env', 'data.sql', 'secrets.js']) {
    await fs.writeFile(path.join(root, name), 'do not copy');
  }
  assert.deepEqual(await exportSite(root, dest), { count: 3, skipped: 7 });
  assert.deepEqual((await fs.readdir(dest)).sort(), ['images', 'index.html']);
  assert.equal(await fs.readFile(path.join(dest, 'index.html'), 'utf8'), page);
  assert.deepEqual(await fs.readFile(path.join(dest, 'images/bg/graphic.png')), Buffer.from([1, 2, 255]));
});

test('never overwrites a file or an existing folder', async t => {
  const { root, dest, tmp } = await fixture(t);
  await fs.mkdir(dest);
  const existing = path.join(dest, 'index.html');
  await fs.writeFile(existing, 'original');
  await assert.rejects(exportSite(root, dest), { code: 'EEXIST' });
  await assert.rejects(exportSite(root, existing), { code: 'EEXIST' });
  assert.equal(await fs.readFile(existing, 'utf8'), 'original');
  const link = path.join(tmp, 'alias');
  await fs.symlink(dest, link, linkKind);
  await assert.rejects(exportSite(root, link), { code: 'EEXIST' });
});

test('rejects output inside the source, including via a linked parent', async t => {
  const { root, tmp, dest } = await fixture(t);
  const alias = path.join(tmp, 'linked-root');
  await fs.symlink(root, alias, linkKind);
  await assert.rejects(exportSite(root, root), /outside/);
  await assert.rejects(exportSite(root, path.join(root, 'build')), /outside/);
  await assert.rejects(exportSite(root, path.join(alias, 'build')), /outside/);
  await assert.rejects(exportSite(alias, dest), /link/);
  assert.deepEqual(await fs.readdir(root), ['index.html']);
});

test('skips directory links and hard-linked files', async t => {
  const { root, dest, tmp } = await fixture(t);
  const outside = path.join(tmp, 'outside.js');
  await fs.writeFile(outside, 'do not copy');
  await fs.link(outside, path.join(root, 'external.js'));
  await fs.symlink(tmp, path.join(root, 'related'), linkKind);
  assert.deepEqual(await exportSite(root, dest), { count: 1, skipped: 2 });
  assert.deepEqual(await fs.readdir(dest), ['index.html']);
});

test('validates index.html before creating output', async t => {
  const { root, dest, index, tmp } = await fixture(t);
  await fs.writeFile(index, '');
  await assert.rejects(exportSite(root, dest), /index\.html/);
  await fs.writeFile(index, page);
  await fs.link(index, path.join(tmp, 'duplicate.html'));
  await assert.rejects(exportSite(root, dest), /index\.html/);
  await fs.unlink(index);
  await assert.rejects(exportSite(root, dest), /index\.html/);
  await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
});

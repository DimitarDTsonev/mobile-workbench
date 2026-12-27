'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { startServer } = require('../src/server');

const token = 'A0_-'.repeat(8);
const icon = Buffer.from([137, 80, 78, 71, 0, 255]);
const manifest = JSON.stringify({ display: 'standalone', name: 'Пътеки' });
const home = {
  token,
  head: '<title>Пътеки</title><link rel="manifest" href="/' + token + '/mw-app.webmanifest">' +
    '<link rel="apple-touch-icon" href="/' + token + '/mw-icon.png">' +
    '<meta name="apple-mobile-web-app-capable" content="yes">',
  files: new Map([
    ['mw-icon.png', { type: 'image/png', body: icon }],
    ['mw-app.webmanifest', { type: 'application/manifest+json', body: manifest }]
  ])
};

async function fixture(t, source) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-web-home-'));
  const file = path.join(root, 'index.html');
  await fs.writeFile(file, source);
  const server = await startServer({ root, home });
  t.after(async () => {
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, file, server, url: server.url };
}

test('Home Screen app identity replaces conflicting head tags without rewriting the static project', async t => {
  const script = '<script>const text = "<meta name=viewport><title>preserved</title>";</script>';
  const body = '<body><svg><title>SVG</title></svg><p>Здравей 🌳</p></body>';
  const source = '<!doctype html><html><!--<head>--><HEAD lang="en"><meta charset="utf-8">' +
    '<title>Original</title><link href="other" rel="manifest"><link rel="apple-touch-icon-precomposed" href="old">' +
    '<link rel="shortcut icon" href="old"><meta name="description" content="icon">' +
    '<meta name="Apple-Mobile-Web-App-Capable" content="no"><meta name="viewport" content="width=device-width">' +
    '<base href="https://example.org/">' + script + '</HEAD>' + body + '</html>';
  const { url, file } = await fixture(t, source);
  const page = await fetch(url);
  assert.equal(page.headers.get('content-security-policy'), "base-uri 'self'");
  const html = await page.text();
  assert.ok(html.includes('<HEAD lang="en"><meta charset="utf-8">' + home.head));
  assert.ok(html.includes(script));
  assert.ok(html.includes(body));
  assert.ok(html.includes('<meta name="description" content="icon">'));
  assert.ok(!html.includes('Original') && !html.includes('href="other"') && !html.includes('href="old"'));
  assert.ok(!html.includes('content="no"') && !html.includes('viewport-fit=cover'));
  assert.ok(html.includes('EventSource') && html.includes('/' + token + '/_live'));
  const head = await fetch(url + 'index.html', { method: 'HEAD' });
  assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(html));
  assert.equal(await head.text(), '');
  assert.equal(await fs.readFile(file, 'utf8'), source);
});

test('headless HTML receives a viewport and the streamed tail preserves UTF-8 across the 64 KiB boundary', async t => {
  const html = '<!doctype html><body>'.padEnd(65535, 'a') + '📱'.repeat(40000) + '</body>';
  const { url } = await fixture(t, html);
  const page = await fetch(url);
  const body = await page.text();
  assert.match(body, /^<!doctype html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.ok(body.includes(home.head + '</head>' + html.slice('<!doctype html>'.length)));
  assert.equal(Number(page.headers.get('content-length')), Buffer.byteLength(body));
});

test('only the approved URL serves Home Screen resources and a resumed server reuses the same address', async t => {
  const { url, server, root } = await fixture(t, '<p>Sample</p>');
  assert.equal(new URL(url).pathname, '/' + token + '/');
  for (const [name, { type, body }] of home.files) {
    const response = await fetch(url + name);
    assert.equal(response.headers.get('content-type'), type);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(body));
    const head = await fetch(url + name, { method: 'HEAD' });
    assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(body));
    assert.equal(await head.text(), '');
    assert.equal((await fetch(new URL('/' + name, url))).status, 404);
    assert.equal((await fetch(url.replace(token, 'wrong') + name)).status, 404);
    assert.equal((await fetch(url + name, { method: 'POST' })).status, 405);
  }
  await server.close();
  const resumed = await startServer({ root, home, port: server.port });
  try {
    assert.equal(resumed.url, url);
    assert.equal(await (await fetch(url + 'mw-app.webmanifest')).text(), manifest);
  } finally { await resumed.close(); }
  const normal = await startServer({ root });
  try {
    assert.notEqual(new URL(normal.url).pathname, '/' + token + '/');
    assert.equal((await fetch(normal.url + 'mw-icon.png')).status, 404);
    const ordinary = await fetch(normal.url);
    assert.equal(ordinary.headers.get('content-security-policy'), null);
    assert.ok(!(await ordinary.text()).includes('apple-touch-icon'));
  } finally { await normal.close(); }
});

test('invalid Home Screen tokens never open a listener', async () => {
  for (const invalid of ['', token.slice(1), token + '-', '/'.repeat(32), '"'.repeat(32), [token], null]) {
    await assert.rejects(startServer({ root: __dirname, home: { ...home, token: invalid } }), /Invalid Home Screen/);
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { startServer, publicFile } = require('../src/server');

test('public file policy handles decoded names for both preview and export', () => {
  for (const name of ['index.html', 'assets/Начало.PNG', 'scripts/my app.js', 'manifest.webmanifest']) {
    assert.equal(publicFile(name), true, name);
  }
  for (const name of ['../page.js', 'assets/.env.json', 'node_modules/lib/app.js', '/image.svg',
    'folder\\file.js', 'secrets.js', 'COM1.js', 'app.ts', 'index.html/']) {
    assert.equal(publicFile(name), false, name);
  }
});

async function fixture(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-preview-'));
  const root = path.join(tmp, 'www');
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  await fs.writeFile(path.join(root, 'index.html'), '<!DOCTYPE html><body>Hello</body>');
  await fs.writeFile(path.join(root, 'assets', 'hello world.js'), 'console.log("hello");');
  const server = await startServer({ root });
  t.after(async () => {
    await server.close();
    await fs.rm(tmp, { recursive: true, force: true });
  });
  const url = new URL(server.url);
  // Use raw request paths to exercise traversal checks without URL normalization.
  function request(rawPath = url.pathname, method = 'GET', host = url.host) {
    return new Promise((resolve, reject) => {
      http.request({
        host: url.hostname, port: server.port, method, path: rawPath,
        headers: { Host: host }, timeout: 3000,
      }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        res.on('error', reject);
      }).on('timeout', function () { this.destroy(new Error('timeout')); }).on('error', reject).end();
    });
  }
  return { root, tmp, server, request, prefix: url.pathname };
}

test('serves relative assets, injects live reload into HTML, and honors HEAD', async t => {
  const { request, prefix, server } = await fixture(t);
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}\/$/);
  const page = await request();
  assert.equal(page.status, 200);
  assert.match(page.body, /<body>Hello<\/body>/);
  assert.match(page.body, /EventSource/);
  assert.ok(page.body.includes(prefix + '_live'));
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.equal(page.headers['access-control-allow-origin'], undefined);
  const head = await request(prefix + 'index.html', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
  assert.equal(Number(head.headers['content-length']), Buffer.byteLength(page.body));
  const js = await request(prefix + 'assets/hello%20world.js?version=1');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);
  assert.equal(js.body, 'console.log("hello");');
});

test('requires a valid host, method and session URL', async t => {
  const { request, prefix, root } = await fixture(t);
  assert.equal((await request('/', 'GET')).status, 404);
  assert.equal((await request('/another-session/index.html')).status, 404);
  assert.equal((await request(prefix, 'POST')).status, 405);
  assert.equal((await request(prefix, 'GET', 'unrelated.example')).status, 403);
  for (const host of ['0.0.0.0', '::', 'example.com', '8.8.8.8', '172.32.0.1']) {
    await assert.rejects(startServer({ root, host }), /private LAN/);
  }
  const second = await startServer({ root });
  t.after(() => second.close());
  assert.notEqual(new URL(second.url).pathname, prefix);
});

test('blocks hidden, sensitive, unrelated and escaping paths', async t => {
  const { request, prefix, root, tmp } = await fixture(t);
  const blocked = ['.env', '.private.js', 'secrets.json', 'access-token.json', 'credentials.json',
    'package.json', 'private-key.pem', 'main.js.map', 'config.ts', 'clientSecret.js'];
  for (const name of blocked) await fs.writeFile(path.join(root, name), 'do not share');
  await fs.mkdir(path.join(root, '.git'));
  await fs.writeFile(path.join(root, '.git', 'file.js'), 'do not share');
  await fs.writeFile(path.join(tmp, 'outside.js'), 'do not share');
  for (const name of [...blocked, '../outside.js', '%2e%2e/outside.js', '..%5Coutside.js',
    '..%2Foutside.js', '.git/file.js', '%2Egit/file.js', 'assets/', 'assets', '%00.js',
    '%zz.js', 'index.html:stream.js', '%2Findex.html', 'missing.js']) {
    const result = await request(prefix + name);
    assert.equal(result.status, 404, name);
    assert.equal(result.body, '');
  }
});

test('rejects links into unrelated directories, even as the web root', async t => {
  const { request, prefix, root, tmp } = await fixture(t);
  const other = path.join(tmp, 'other');
  const linked = path.join(root, 'linked');
  await fs.mkdir(other);
  await fs.writeFile(path.join(other, 'page.js'), 'do not share');
  await fs.symlink(other, linked, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await request(prefix + 'linked/page.js')).status, 404);
  await assert.rejects(startServer({ root: linked }), /regular web folder/);
  await fs.link(path.join(other, 'page.js'), path.join(root, 'link.js'));
  assert.equal((await request(prefix + 'link.js')).status, 404);
});

test('reload reaches an open viewer and shutdown ends the stream', { timeout: 5000 }, async t => {
  const { server, request } = await fixture(t);
  await new Promise((resolve, reject) => {
    http.get(server.url + '_live', res => {
      let messages = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        messages += chunk;
        if (messages === ': ready\n\n') server.reload();
        if (messages.includes('data: reload\n\n')) void server.close();
      });
      res.on('close', () => {
        if (messages.includes('data: reload\n\n')) resolve();
        else reject(new Error('Disconnected without receiving reload'));
      });
    }).on('error', reject);
  });
  await server.close();
  await assert.rejects(request());
});

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { homeSettings, homeAssets, pickIcon, publicIcon } = require('../src/home-screen');
const { HomeLink } = require('../src/home-link');
const { startSwiftBridge } = require('../src/phone-bridge');
const { startServer } = require('../src/server');
const { swiftSources } = require('../src/swift-sources');
const { example } = require('../src/screens');

const icon = path.resolve(__dirname, '../media/icon.png');
const settings = { workspaceState: { get: () => ({}) } };

test('app metadata escapes arbitrary names, scopes URLs and uses real icon dimensions', async () => {
  const img = await fs.readFile(icon);
  const title = '✓</title><script> "&$&';
  const home = homeAssets({ icon: img, name: title });
  assert.doesNotMatch(home.head, /<script>/);
  assert.match(home.head, /&lt;script&gt;/);
  assert.match(home.head, /apple-mobile-web-app-capable" content="yes"/);
  assert.match(home.head, /apple-touch-icon/);
  const manifest = JSON.parse(home.files.get('mw-app.webmanifest').body);
  assert.equal(manifest.name, title);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.icons[0].sizes, '256x256');
  assert.deepEqual([manifest.id, manifest.scope, manifest.start_url], ['./', './', './']);
  assert.throws(() => homeAssets({ name: title, icon: img }, '../bad'));
  const custom = await pickIcon(icon);
  assert.equal(publicIcon(Buffer.from(custom, 'base64')).size, 256);
  const modified = Buffer.from(img);
  modified.writeUInt32BE(500, 20);
  assert.throws(() => publicIcon(modified), /square/);
  assert.throws(() => publicIcon(img.subarray(0, img.length - 4)), /square/);
  assert.throws(() => publicIcon(Buffer.alloc(524289)), /square/);
  const note = Buffer.from([0,0,0,4,116,69,88,116,80,73,73,33,0,0,0,0]);
  const privateData = Buffer.concat([img.subarray(0, 33), note, img.subarray(33)]);
  assert.deepEqual(publicIcon(privateData).bytes, publicIcon(img).bytes);
});

test('both previews expose scoped manifest and icon to Safari and resume on the same address only with matching credentials', async t => {
  const entries = new Map();
  const context = { ...settings, secrets: { get: key => entries.get(key), store: (key, value) => entries.set(key, value), delete: key => entries.delete(key) } };
  const host = '127.0.0.1';
  for (const project of [example('swiftui'), { name: 'Trails', kind: 'demo', dir: path.resolve(__dirname, '../starter') }]) {
    const link = new HomeLink(context, project);
    const appearance = await homeSettings(context, project, link.key);
    const home = homeAssets(appearance);
    async function launch(opts) {
      const current = project.sample
        ? await startSwiftBridge({ host, sources: await swiftSources(project), ...opts })
        : await startServer({ host, root: project.dir, ...opts });
      t.after(() => current.close());
      return current;
    }
    const server = await launch({ home });
    const main = await fetch(server.url);
    const html = await main.text();
    assert.equal(main.status, 200);
    assert.equal(html.match(/<title>/g).length, 1);
    assert.ok(html.includes('<title>' + appearance.name + '</title>'));
    assert.match(html, /apple-mobile-web-app-title/);
    const manifestUrl = new URL(html.match(/rel="manifest" href="([^"]+)"/)[1], server.url);
    const response = await fetch(manifestUrl);
    assert.match(response.headers.get('content-type'), /application\/manifest\+json/);
    const manifest = await response.json();
    assert.equal(new URL(manifest.start_url, manifestUrl).href, server.url);
    const png = new URL(html.match(/rel="apple-touch-icon" href="([^"]+)"/)[1], server.url);
    assert.equal(new URL(manifest.icons[0].src, manifestUrl).href, png.href);
    const data = await fetch(png);
    assert.equal(data.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await data.arrayBuffer()), appearance.icon);
    assert.equal((await fetch(new URL('/mw-app.webmanifest', server.url))).status, 404);
    assert.equal((await fetch(manifestUrl, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(manifestUrl, { method: 'POST' })).status, 405);
    await link.save({ host, token: home.token, port: server.port });
    const saved = await new HomeLink(context, project).read();
    await server.close();
    const restarted = await launch({ port: saved.port, home: homeAssets(appearance, saved.token) });
    assert.equal(restarted.url, server.url);
    assert.equal((await fetch(png)).status, 200);
    await restarted.close();
    await link.forget();
    const temporary = await launch({});
    assert.notEqual(new URL(temporary.url).pathname, new URL(server.url).pathname);
    assert.equal((await fetch(temporary.url + 'mw-app.webmanifest')).status, 404);
    assert.doesNotMatch(await (await fetch(temporary.url)).text(), /apple-mobile-web-app-capable/);
    await temporary.close();
  }
});

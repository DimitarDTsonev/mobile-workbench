'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { startSwiftBridge, startFileBridge, inspectPackage } = require('../src/phone-bridge');
const { setLanguage } = require('../src/i18n');

const source = body => [{
  filename: 'PrivateFile.swift',
  source: 'import SwiftUI\nstruct ContentView: View {\n@State private var count = 0\n' +
    '@State private var password = "hidden-value"\nvar body: some View {\n' + body + '\n}\n}'
}];
const counter = source('VStack { Text("\\(count)")\nButton("Add") { count += 1 }\nSecureField("PIN", text: $password) }');
const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children)]);

async function viewer(url) {
  const stream = await fetch(url + 'events', {
    headers: { Accept: 'text/event-stream' }, signal: AbortSignal.timeout(8000)
  });
  assert.equal(stream.status, 200);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return async () => {
    while (true) {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read();
        assert.equal(done, false);
        buffer += value;
      }
      const end = buffer.indexOf('\n\n');
      const data = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (data.startsWith('data: ')) return JSON.parse(data.slice(6));
    }
  };
}

function post(url, payload, headers = {}) {
  return fetch(url + 'input', {
    method: 'POST', headers: { Origin: new URL(url).origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload)
  });
}

test('independent Swift sessions, narrowly scoped controls, reload invalidation and no source disclosure', async t => {
  const phone = await startSwiftBridge({ sources: counter });
  t.after(() => phone.close());
  const a = await viewer(phone.url);
  const b = await viewer(phone.url);
  assert.equal(phone.viewers, 2);
  const first = await a(), second = await b();
  assert.notEqual(first.key, second.key);
  assert.doesNotMatch(JSON.stringify(first), /PrivateFile|hidden-value|@State/);
  const nodes = flatten(first.frame.nodes);
  assert.equal(nodes.find(n => n.type === 'secureField').action, undefined);
  const input = { id: nodes.find(n => n.type === 'button').action, key: first.key };
  assert.equal((await post(phone.url, input, { Origin: 'http://example.test' })).status, 403);
  assert.equal((await post(phone.url, input, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(phone.url, { ...input, value: 'extra' })).status, 403);
  assert.equal((await post(phone.url, { ...input, id: 'command' })).status, 403);
  assert.equal((await post(phone.url, input)).status, 204);
  assert.equal(flatten((await a()).frame.nodes).find(n => n.type === 'text').text, '1');
  assert.equal((await post(phone.url, { ...input, key: second.key })).status, 204);
  assert.equal(flatten((await b()).frame.nodes).find(n => n.type === 'text').text, '1');
  phone.reload(source('Text("Updated")'));
  const update = await a();
  assert.notEqual(update.key, first.key);
  assert.equal(update.frame.nodes[0].text, 'Updated');
  assert.equal((await b()).frame.nodes[0].text, 'Updated');
  assert.equal((await post(phone.url, input)).status, 403);
  phone.reload(source('SecretDiagnostic()'));
  const failed = await a();
  assert.equal(failed.unsupported, true);
  assert.doesNotMatch(JSON.stringify(failed), /PrivateFile|SecretDiagnostic/);
  await phone.close();
  assert.equal(phone.viewers, 0);
});

test('type checked field input, size limits and a three page connection cap', async t => {
  const phone = await startSwiftBridge({ sources: source('TextField("Sample", text: $password)') });
  t.after(() => phone.close());
  const page = await viewer(phone.url);
  const { key, frame } = await page();
  const id = frame.nodes[0].action;
  for (const value of [false, 0, 'a'.repeat(4097)]) {
    assert.equal((await post(phone.url, { id, key, value })).status, 403);
  }
  assert.equal((await post(phone.url, { id, key, value: 'a'.repeat(25000) })).status, 413);
  assert.equal((await post(phone.url, { id, key, value: 'Запис' })).status, 204);
  assert.equal((await page()).frame.nodes[0].value, 'Запис');
  await viewer(phone.url);
  await viewer(phone.url);
  assert.equal(phone.viewers, 3);
  const extra = await fetch(phone.url + 'events', { headers: { Accept: 'text/event-stream' } });
  assert.equal(extra.status, 429);
});

test('only allow private IPv4, exact origin, path and assets', async t => {
  for (const host of ['0.0.0.0', '8.8.8.8', '::', 'localhost']) {
    await assert.rejects(startSwiftBridge({ host, sources: counter }), /private LAN/);
  }
  const phone = await startSwiftBridge({ sources: counter });
  t.after(() => phone.close());
  const url = new URL(phone.url);
  assert.match(url.pathname, /^\/[\w-]{32}\/$/);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await page.text(), /<html lang="en">/);
  for (const file of ['bridge.js', 'swift-live.js', 'bridge.css', 'outline.css', 'swift-live.css']) {
    assert.equal((await fetch(phone.url + file)).status, 200);
  }
  for (const file of ['?test', 'events', 'PrivateFile.swift', 'bridge-preview.html', 'download.apk', 'bridge.js.map', '%2e%2e%2fpackage.json']) {
    assert.equal((await fetch(phone.url + file)).status, 404);
  }
  assert.equal((await fetch(url.origin + '/')).status, 404);
  assert.equal((await fetch(phone.url + 'input', { method: 'POST' })).status, 405);
  const status = await new Promise((resolve, reject) => {
    http.get(url, { headers: { Host: 'wrong.test:' + phone.port } }, res => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 403);
});

async function packages(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-bridge-'));
  const apk = path.join(dir, 'Тест & sample.apk'), ipa = path.join(dir, 'demo.ipa');
  const bytes = Buffer.from('PK\x03\x04package-fixture');
  await fs.writeFile(apk, bytes);
  await fs.writeFile(ipa, bytes);
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, apk, ipa, bytes };
}

test('one selected package, escaped landing page, HEAD, restart and range support', async t => {
  const { apk, ipa, bytes } = await packages(t);
  const approved = await inspectPackage(apk);
  assert.equal(approved.extension, '.apk');
  const phone = await startFileBridge({ file: apk, approved });
  t.after(() => phone.close());
  const html = await (await fetch(phone.url)).text();
  assert.match(html, /Тест &amp; sample.apk/);
  assert.ok(!html.includes(path.dirname(apk)));
  for (const name of ['demo.ipa', 'download.ipa', 'events', 'bridge.js', 'download.apk?file=demo.ipa']) {
    assert.equal((await fetch(phone.url + name)).status, 404);
  }
  const download = phone.url + 'download.apk';
  const head = await fetch(download, { method: 'HEAD' });
  assert.match(head.headers.get('content-disposition'), /filename\*=UTF-8''%D0/);
  assert.equal(Number(head.headers.get('content-length')), bytes.length);
  assert.equal((await fetch(download, { headers: { Range: 'bytes=1000-' } })).status, 416);
  const part = await fetch(download, { headers: { Range: 'bytes=4-10' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), 'package');
  assert.equal(phone.downloads, 0);
  assert.deepEqual(Buffer.from(await (await fetch(download)).arrayBuffer()), bytes);
  await fs.rename(ipa, apk);
  assert.equal((await fetch(download)).status, 409);
  assert.equal(phone.downloads, 1);
  await assert.rejects(startFileBridge({ file: apk, approved }), /changed/);
});

test('Bulgarian IPA landing page and mismatched or linked files', async t => {
  const { dir, ipa } = await packages(t);
  const linked = path.join(dir, 'link.ipa');
  await fs.link(ipa, linked);
  await assert.rejects(inspectPackage(linked));
  await fs.unlink(linked);
  await assert.rejects(inspectPackage('relative.apk'));
  await assert.rejects(inspectPackage(path.join(dir, 'demo.zip')));
  setLanguage('bg');
  t.after(() => setLanguage('en'));
  const phone = await startFileBridge({ file: ipa });
  t.after(() => phone.close());
  const html = await (await fetch(phone.url)).text();
  assert.match(html, /<html lang="bg">/);
  assert.match(html, /Изтегли IPA/);
  await fs.writeFile(ipa, 'plain text');
  await assert.rejects(inspectPackage(ipa));
  assert.equal((await fetch(phone.url + 'download.ipa')).status, 409);
});

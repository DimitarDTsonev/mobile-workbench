'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const { HomeLink } = require('../src/home-link');
const { homeSettings } = require('../src/home-screen');
const { example } = require('../src/screens');
const { publicFile } = require('../src/server');
const qr = require('../vendor/qrcode');

// Exercise the real Devices actions and both preview servers on loopback.
// The VS Code boundary supplies no network adapter other than the test address.
async function fixture(t, project) {
  const entry = require.resolve('../src/extension');
  const local = createRequire(entry);
  const saved = new Map();
  const context = {
    workspaceState: { get: () => ({ name: 'Час & ден' }) },
    secrets: { get: k => saved.get(k), store: (k, value) => saved.set(k, value) }
  };
  const mock = { approve: false, prompts: [], copies: [], saved };
  const Workbench = vm.runInNewContext(await fs.readFile(entry, 'utf8') + '\nWorkbench', {
    module: {}, process, setTimeout, clearTimeout,
    require(id) {
      if (id === 'vscode') return {
        workspace: { isTrusted: true }, env: { clipboard: { writeText: value => mock.copies.push(value) } }
      };
      if (id === './actions') return {
        confirm(title, detail) { mock.prompts.push({ title, detail }); return mock.approve; }
      };
      if (id === './projects') return {
        ...local(id), lanChoices: () => [{ label: 'Test', description: '127.0.0.1' }]
      };
      return local(id);
    }
  }, { filename: entry });
  const link = new HomeLink(context, project);
  const workbench = Object.assign(Object.create(Workbench.prototype), {
    context, active: project, homeLink: link, homeInfo: await homeSettings(context, project, link.key),
    panel: {}, server: {}, delivery: {}, status: { show() {}, hide() {} }, send() {}
  });
  mock.click = (action, key) => workbench.handle({ action, key });
  mock.share = async key => {
    await mock.click('home', key);
    return workbench.phone;
  };
  mock.stop = async () => {
    const phone = workbench.phone;
    await mock.click('stop');
    await phone?.close();
  };
  t.after(mock.stop);
  return mock;
}

for (const project of [example('swiftui'), { kind: 'web', name: 'Trails', dir: path.resolve(__dirname, '../starter') }]) {
  test(project.kind + ' icon QR serves one session-only profile and resumes the same app URL', async t => {
    const m = await fixture(t, project);
    assert.equal(await m.share('profile'), undefined);
    assert.match(m.prompts[0].detail, /unsigned iPhone profile with one removable Web Clip/);
    assert.equal(m.saved.size, 0);
    m.approve = true;
    const phone = await m.share('profile');
    const download = phone.profileUrl;
    assert.ok(download.startsWith(phone.url));
    assert.match(download, /\.mobileconfig$/);
    const code = qr(0, 'M');
    code.addData(download);
    code.make();
    assert.equal(phone.profileQr, code.createDataURL(5));
    assert.notEqual(phone.profileQr, phone.qr);
    await m.click('copy', 'profile');
    await m.click('copy');
    assert.deepEqual(m.copies, [download, phone.url]);
    assert.equal(m.saved.size, 1);
    assert.doesNotMatch([...m.saved.values()][0], /mobileconfig/);
    assert.equal(publicFile('icon.mobileconfig'), false);

    const response = await fetch(download);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/x-apple-aspen-config');
    assert.match(response.headers.get('content-disposition'), /\.mobileconfig"/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const xml = await response.text();
    assert.equal(xml.match(/com\.apple\.webClip\.managed/g).length, 1);
    assert.ok(xml.includes('<key>URL</key><string>' + phone.url + '</string>'));
    assert.match(xml, /Час &amp; ден/);
    assert.doesNotMatch(xml, /mobileconfig/);
    const head = await fetch(download, { method: 'HEAD' });
    assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(xml));
    assert.equal(await head.text(), '');
    assert.equal((await fetch(download, { method: 'POST' })).status, 405);
    assert.equal((await fetch(download.replace(phone.url, new URL('/wrong/', download).href))).status, 404);
    assert.doesNotMatch(await (await fetch(phone.url)).text(), /mobileconfig/);
    await m.stop();

    const resumed = await m.share('share');
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.url, phone.url);
    assert.equal(resumed.profileQr, undefined);
    assert.equal((await fetch(resumed.url)).status, 200);
    assert.equal((await fetch(download)).status, 404);
    await m.stop();

    const replacement = await m.share('profile');
    assert.notEqual(replacement.profileUrl, download);
    assert.equal((await fetch(download)).status, 404);
    assert.equal(await (await fetch(replacement.profileUrl)).text(), xml);
  });
}

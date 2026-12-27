'use strict';

// Optional Chromium check. Use MOBILE_BRIDGE_BROWSER=<path to Edge or Chrome>
// to run on loopback with a disposable browser profile. Requires Node 22+.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { startSwiftBridge, startFileBridge } = require('../src/phone-bridge');
const { homeAssets, homeSettings } = require('../src/home-screen');
const { swiftSources } = require('../src/swift-sources');
const { example } = require('../src/screens');
const { setLanguage } = require('../src/i18n');

async function until(check, label) {
  for (let i = 0; i < 150; i++) {
    const value = await check();
    if (value) return value;
    await sleep(120);
  }
  throw Error('Timed out waiting for ' + label);
}

const browser = process.env.MOBILE_BRIDGE_BROWSER;
test('mobile browser on loopback renders Focus, handles taps, updates on save and serves the IPA page',
  { skip: !browser }, async t => {
    const out = path.resolve(__dirname, '../.work');
    await fs.mkdir(out, { recursive: true });
    assert.ok((await fs.lstat(out)).isDirectory());
    const profile = await fs.mkdtemp(path.join(out, 'bridge-check-'));
    const child = spawn(browser, [
      '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-background-networking', '--disable-component-update', '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--user-data-dir=' + profile, '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0', 'about:blank'
    ], { windowsHide: true, stdio: 'ignore' });
    let socket;
    t.after(async () => {
      setLanguage('en');
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ id: 100000, method: 'Browser.close' }));
        socket.close();
        await sleep(500);
      }
      if (child.exitCode == null) child.kill();
      if (path.dirname(profile) === out) await fs.rm(profile, { recursive: true, force: true, maxRetries: 8 });
    });
    const port = await until(async () => {
      const file = await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
      return Number(file.split('\n')[0]);
    }, 'browser start');
    const page = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
      .find(entry => entry.type === 'page'), 'browser tab');
    assert.equal(new URL(page.webSocketDebuggerUrl).hostname, '127.0.0.1');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await once(socket, 'open');
    let seq = 0;
    async function call(method, params = {}) {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const finish = (error, value) => {
          clearTimeout(timer);
          socket.removeEventListener('message', receive);
          socket.removeEventListener('close', closed);
          if (error) reject(error); else resolve(value);
        };
        function receive(event) {
          const response = JSON.parse(event.data);
          if (response.id === id) finish(response.error && Error(response.error.message), response.result);
        }
        const closed = () => finish(Error('Browser closed during ' + method));
        const timer = setTimeout(() => finish(Error('Timed out waiting for ' + method)), 20000);
        socket.addEventListener('message', receive);
        socket.addEventListener('close', closed);
        socket.send(JSON.stringify({ method, params, id }));
      });
    }
    const js = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    async function screenshot(name) {
      const image = await call('Page.captureScreenshot');
      await fs.writeFile(path.join(out, name + '.png'), Buffer.from(image.data, 'base64'));
    }
    const swift = await startSwiftBridge({ sources: await swiftSources(example('swiftui')) });
    t.after(() => swift.close());
    await call('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 1, mobile: true });
    await call('Page.navigate', { url: swift.url });
    await until(() => js("document.querySelector('#swiftLive')?.innerText.includes('25:00')"), 'Focus');
    await screenshot('bridge-focus');
    assert.equal(await js("document.documentElement.scrollWidth"), 402);
    await js("document.querySelector('.mw-button').click()");
    await until(() => js("document.body.innerText.includes('24:59')"), 'interactive timer');
    swift.reload([{ filename: 'ContentView.swift', source: 'struct ContentView: View { var body: some View { Text("Saved") } }' }]);
    await until(() => js("document.body.innerText.includes('Saved')"), 'saved file update');
    const exampleApp = example('swiftui');
    const app = await homeSettings({ workspaceState: { get: () => ({ name: 'Focus Mobile' }) } }, exampleApp, 'demo');
    const saved = await startSwiftBridge({ home: homeAssets(app), sources: await swiftSources(exampleApp) });
    t.after(() => saved.close());
    await call('Page.navigate', { url: saved.url });
    await until(() => js("document.querySelector('#homeGuide')?.offsetHeight && document.querySelector('#swiftLive')?.innerText.includes('25:00')"), 'iPhone install instructions');
    assert.equal(await js("document.title"), 'Focus Mobile');
    assert.equal(await js("document.querySelector('link[rel=apple-touch-icon]').href.startsWith(location.href)"), true);
    await js("document.body.appendChild(Object.assign(new Image(),{src:document.querySelector('link[rel=apple-touch-icon]').href,hidden:true,id:'testIcon'}))");
    await until(() => js("document.querySelector('#testIcon')?.naturalWidth === 256"), 'PNG icon');
    await screenshot('home-safari');
    await js("document.querySelector('#dismissGuide').click()");
    assert.equal(await js("document.querySelector('#homeGuide').hidden"), true);
    await call('Page.enable');
    const injection = await call('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(navigator,'standalone',{value:true});"
    });
    await call('Page.reload', { ignoreCache: true });
    await until(() => js("document.body?.classList.contains('home-standalone') && document.querySelector('#swiftLive')?.innerText.includes('25:00')"), 'standalone layout').catch(async error => {
      await screenshot('home-failure');
      throw Error(error.message + ' ' + JSON.stringify(await js("[navigator.standalone, document.body.className, document.body.innerText.slice(0,200)]")));
    });
    assert.equal(await js("['header','#homeGuide','#notice'].every(s => !document.querySelector(s).getClientRects().length)"), true);
    assert.equal(await js("document.querySelector('main').clientHeight"), 874);
    assert.equal(await js("document.documentElement.scrollHeight"), 874);
    await screenshot('home-standalone');
    await call('Emulation.setDeviceMetricsOverride', { width: 402, height: 420, deviceScaleFactor: 1, mobile: true });
    await until(() => js("document.querySelector('main')?.clientHeight === 420"), 'compact app viewport');
    assert.equal(await js(`(() => {
      const area = [...document.querySelectorAll('#swiftLive, #swiftLive *')].find(el =>
        el.scrollHeight > el.clientHeight + 20 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY));
      if (!area) return false;
      area.scrollTop = area.scrollHeight;
      return area.scrollTop > 20 && window.scrollY === 0 && !document.querySelector('header').offsetHeight;
    })()`), true);
    await call('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 1, mobile: true });
    await js("document.querySelector('.mw-button').click()");
    await until(() => js("document.body.innerText.includes('24:59')"), 'standalone timer interaction');
    await saved.close();
    await until(() => js("document.querySelector('#retry')?.offsetHeight"), 'standalone retry');
    await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier });
    const file = path.join(profile, 'Sample.ipa');
    await fs.writeFile(file, 'PK\x03\x04demo');
    setLanguage('bg');
    const ipa = await startFileBridge({ file });
    t.after(() => ipa.close());
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await call('Page.navigate', { url: ipa.url });
    await until(() => js("document.querySelector('a')?.textContent.includes('Изтегли IPA')"), 'IPA landing page');
    await screenshot('bridge-ipa');
    assert.equal(await js("document.querySelector('a').href"), ipa.url + 'download.ipa');
  });

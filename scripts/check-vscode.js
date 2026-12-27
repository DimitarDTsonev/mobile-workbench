'use strict';
// Optional Windows integration check. Run with Node 22+ or Code.exe in Node mode:
// node scripts/check-vscode.js <current.vsix> [earlier-same-publisher.vsix]
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { publisher, name, version: expectedVersion } = require('../package.json');

if (![publisher, name].every(value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(value)) ||
    typeof expectedVersion !== 'string' || !/^\d+\.\d+\.\d+([+-][a-z0-9.-]+)?$/i.test(expectedVersion)) {
  throw Error('Invalid extension identity or version in package.json.');
}
const extensionId = (publisher + '.' + name).toLowerCase();

const output = path.resolve(__dirname, '../.work');
const probe = path.join(__dirname, 'probe');
const code = process.env.MOBILE_WORKBENCH_CODE || (/^code\.exe$/i.test(path.basename(process.execPath))
  ? process.execPath : path.join(process.env.LOCALAPPDATA || '', 'Programs/Microsoft VS Code/Code.exe'));

// Run only the local CLI, bypassing normal user settings and extension storage.
async function install(source, root, profileArgs, version = expectedVersion, downgrade = false) {
  const info = await fs.stat(source);
  if (info.isDirectory() && version === expectedVersion && !source.endsWith('.vsix')) {
    const pkg = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
    if (pkg.publisher !== publisher || pkg.name !== name || pkg.version !== expectedVersion) {
      throw Error('Expected the extension directory for ' + extensionId + ' ' + expectedVersion);
    }
    const target = path.join(root, 'extensions', extensionId + '-' + expectedVersion);
    if (path.dirname(target) !== path.join(root, 'extensions')) throw Error('Invalid extension version');
    await fs.mkdir(target);
    for (const entry of ['package.json', 'package.nls.json', 'package.nls.bg.json', 'src', 'vendor', 'starter', 'media']) {
      await fs.cp(path.join(source, entry), path.join(target, entry), { recursive: true });
    }
    return;
  }
  if (!info.isFile() || !source.endsWith('.vsix')) throw Error('Expected a local VSIX package.');
  const codeRoot = path.dirname(code);
  const launcher = await fs.readFile(path.join(codeRoot, 'bin/code.cmd'), 'utf8');
  const codeVersion = launcher.match(/\\([a-f0-9]{6,})\\resources\\app\\out\\cli\.js/i)?.[1] || '';
  const cli = path.join(codeRoot, codeVersion, 'resources/app/out/cli.js');
  await fs.access(cli);
  const child = spawn(code, [cli, ...profileArgs, '--install-extension', source, ...(downgrade ? ['--force'] : [])], {
    windowsHide: true, cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit'
  });
  const [status] = await once(child, 'exit');
  if (status !== 0) throw Error('VSIX installation failed, exit code ' + status);
  // A renamed VSIX could contain another publisher's extension. Check the actual
  // inventory before launching the host and again after any rollback.
  const inventory = JSON.parse(await fs.readFile(path.join(root, 'extensions/extensions.json'), 'utf8'));
  const staged = Array.isArray(inventory) && inventory.length === 1 ? inventory[0] : undefined;
  const actualId = staged?.identifier?.id;
  if (typeof actualId === 'string' && actualId.toLowerCase() !== extensionId) {
    throw Error('This VSIX installs ' + actualId + '. VS Code treats ' + extensionId + ' as a separate extension. ' +
      'Upgrade and rollback checks require the same publisher and extension name. ' +
      'Pass only the current ' + extensionId + ' VSIX to test a fresh installation.');
  }
  if (typeof actualId !== 'string' || staged.version !== version) {
    throw Error('Expected only ' + extensionId + ' ' + version + ' in the disposable profile.');
  }
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await once(ws, 'open');
  const pending = new Map();
  let sequence = 0;
  ws.addEventListener('message', event => {
    const { id, result, error } = JSON.parse(event.data);
    if (!pending.has(id)) return;
    const { resolve, reject, timer } = pending.get(id);
    clearTimeout(timer);
    pending.delete(id);
    if (error) reject(Error(error.message)); else resolve(result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error('Timed out waiting for ' + method));
    }, 10000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  return { call, evaluate, close: () => ws.close() };
}

async function run() {
  if (!process.argv[2] || typeof WebSocket === 'undefined') throw Error('Use Node 22+ with a VSIX path or installed extension directory.');
  const source = path.resolve(process.argv[2]);
  const prior = process.argv[3] && path.resolve(process.argv[3]);
  const previousVersion = prior && /-(\d+\.\d+\.\d+)\.vsix$/.exec(path.basename(prior))?.[1];
  if (prior && (!previousVersion || path.basename(prior) !== name + '-' + previousVersion + '.vsix' ||
      prior === source || !source.endsWith('.vsix') || previousVersion.localeCompare(expectedVersion, 'en', { numeric: true }) >= 0)) {
    throw Error('The second VSIX must be an earlier version of ' + extensionId + ' named ' + name +
      '-<version>.vsix. Omit it when the publisher has changed.');
  }
  await fs.access(code);
  await fs.mkdir(output, { recursive: true });
  if (!(await fs.lstat(output)).isDirectory()) throw Error('Expected a regular .work directory.');
  const root = await fs.mkdtemp(path.join(output, 'mw-test-'));
  const local = name => path.join(root, name);
  const read = name => fs.readFile(local(name), 'utf8').catch(() => '');
  const profileArgs = ['--user-data-dir=' + local('profile'), '--extensions-dir=' + local('extensions')];
  let host, page, view, port, failure;
  const panel = expression => view.evaluate('((d)=>d && (' + expression + "))(document.querySelector('#active-frame')?.contentDocument)");
  const textOf = selector => panel('d.querySelector(' + JSON.stringify(selector) + ')?.textContent');
  const until = async (label, check, timeout = 22000) => {
    const deadline = Date.now() + timeout;
    do {
      const error = await read('error');
      if (error) throw Error(error);
      if (failure) throw failure;
      if (host.exitCode !== null) throw Error('VS Code exited before ' + label + ' (' + host.exitCode + ')');
      const result = await check();
      if (result) return result;
      await sleep(120);
    } while (Date.now() < deadline);
    const swiftError = view && await textOf('#swiftError').catch(() => '');
    throw Error('Timed out waiting for ' + label + (swiftError ? ' — ' + swiftError : ''));
  };
  const screenshot = async name => {
    await sleep(450);
    const { data } = await page.call('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
    console.log('Captured ' + name + '.png');
  };
  try {
    for (const dir of ['workspace', 'profile/User', 'extensions']) await fs.mkdir(local(dir), { recursive: true });
    await fs.writeFile(local('profile/User/settings.json'), JSON.stringify({
      'telemetry.telemetryLevel': 'off', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false,
      'workbench.startupEditor': 'none', 'update.mode': 'none', 'workbench.tips.enabled': false,
      'workbench.secondarySideBar.defaultVisibility': 'hidden', 'editor.minimap.enabled': false
    }));
    if (prior) await install(prior, root, profileArgs, previousVersion);
    await install(source, root, profileArgs);
    const { ELECTRON_RUN_AS_NODE, ...environment } = process.env;
    // This trust override is process-local to the disposable empty workspace.
    host = spawn(code, [
      ...profileArgs, '--extensionDevelopmentPath=' + probe, '--extensionTestsPath=' + path.join(probe, 'test.js'),
      '--skip-welcome', '--skip-release-notes', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
      '--disable-updates', '--disable-workspace-trust', '--new-window', local('workspace')
    ], { env: { ...environment, MOBILE_WORKBENCH_TEST_ROOT: root, MOBILE_WORKBENCH_TEST_ID: extensionId,
      MOBILE_WORKBENCH_TEST_VERSION: expectedVersion }, cwd: root, windowsHide: true });
    host.on('error', error => { failure = error; });
    for (const pipe of [host.stdout, host.stderr]) pipe.on('data', data => {
      const match = data.toString().match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) port = Number(match[1]);
    });
    const version = await until('extension activation', () => read('ready'), 60000);
    if (version !== expectedVersion) throw Error('Activated an unexpected version: ' + version);
    console.log('Activated Mobile Workbench ' + version);
    const debugPort = await until('debug port', async () => port || Number((await read('profile/DevToolsActivePort')).split('\n')[0]));
    const find = (type, protocol) => until('VS Code ' + type, async () => {
      const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
      return targets.find(target => target.type === type && target.url.startsWith(protocol));
    });
    page = await connect(await find('page', 'vscode-file:'));
    view = await connect(await find('iframe', 'vscode-webview:'));
    const click = selector => panel('d.querySelector(' + JSON.stringify(selector) + ').click()');
    const tab = async name => {
      await click('nav [data-tab=' + name + ']');
      await until(name + ' tab', () => panel("d.getElementById('" + name + "')?.getClientRects().length"));
    };
    const size = (w, h) => until(w + ' × ' + h, async () =>
      (await textOf('#size'))?.replace(/\s/g, '').includes(w + '×' + h));
    await until('SwiftUI preview', async () => (await textOf('#outline'))?.includes('Focus'));
    await size(402, 874);
    const choose = (id, value) => panel("((el) => { el.value = " + JSON.stringify(value) +
      "; el.dispatchEvent(new d.defaultView.Event('change')); return el.value; })(d.getElementById(" + JSON.stringify(id) + "))");
    const verify = async (label, expr) => {
      if (!await panel(expr)) throw Error('UI check failed: ' + label);
    };
    await verify('English first', "d.documentElement.lang === 'en' && d.querySelector('#showSetup').textContent === 'Set up environment'");
    await verify('original iPhone', "d.querySelector('#frame').dataset.cutout === 'island'");
    const widthBefore = await panel("d.documentElement.clientWidth");
    await screenshot('preview');
    await tab('devices');
    await verify('iPhone demo', "d.querySelector('#devices [data-control=phonePreview-swift]') && d.querySelector('#devices [data-control=new-swiftui]') && d.querySelector('#devices [data-control=delivery-pick]')");
    await verify('no implicit network sharing', "!d.querySelector('#devices .transfer')");
    await verify('iPhone Home Screen app controls', "d.querySelector('[data-control=home-share]') && d.querySelector('[data-control=home-icon]') && d.querySelector('.d-app-tile span')?.textContent === 'Focus'");
    await verify('iPhone icon profile', "d.querySelector('[data-control=home-profile]')?.textContent === 'Icon profile QR'");
    await screenshot('devices');
    await click('[data-control=home-name]');
    await until('app name input', () => page.evaluate("document.activeElement?.tagName === 'INPUT' && !!document.activeElement.closest('.quick-input-widget')"));
    await page.evaluate('document.activeElement.select()');
    await page.call('Input.insertText', { text: 'Focus Mobile' });
    for (const type of ['keyDown', 'keyUp']) {
      await page.call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }
    await until('app renamed', async () => await textOf('.d-app-tile span') === 'Focus Mobile');
    await click('[data-control=home-reset]');
    await until('default name restored', async () => await textOf('.d-app-tile span') === 'Focus');
    await click('[data-control=switch-android]');
    await verify('iPhone Home Screen controls hidden on Android', "!d.querySelector('[data-control=home-share],[data-control=home-profile]')");
    await verify('Android hardware options', "d.querySelector('#devices [data-control=hardware-pair]') && !d.querySelector('#devices [data-control=signing-date]')");
    await click('[data-control=switch-ios]');
    await tab('preview');
    const live = "!d.querySelector('#swiftLive').hidden && d.querySelector('#outline').hidden";
    const timerButton = '#swiftLive .mw-button:not([aria-pressed])';
    const timer = async () => (await textOf('#swiftLive'))?.match(/\d{2}:\d{2}/)?.[0];
    const oneChecked = "d.querySelectorAll('#swiftLive .mw-checkbox[data-checked=true]').length === 1 && " +
      "d.querySelectorAll('#swiftLive .mw-button[aria-pressed=true] .mw-checkbox[data-checked=true]').length === 1";
    const waitForFocus = (label, title = 'Focus') => until(label, async () => await panel(live) &&
      (await textOf('#swiftLive')).includes(title) && await timer() === '25:00' &&
      await textOf(timerButton) === 'Start' &&
      await panel("d.querySelectorAll('#swiftLive .mw-button[aria-pressed=false] .mw-checkbox[data-checked=false]').length === 3"));
    const runFocus = async label => {
      await until('SwiftUI Run button', () => panel("d.querySelector('#swiftRun:not([hidden]):enabled') !== null"));
      await click('#swiftRun');
      await waitForFocus(label);
    };
    const stopFocus = async title => {
      await click('#mode');
      await until('SwiftUI sketch restored', async () => await panel("d.querySelector('#swiftLive').hidden && !d.querySelector('#outline').hidden") &&
        (await textOf('#outline')).includes(title));
    };
    await runFocus('interactive SwiftUI sample');
    await click(timerButton);
    await until('countdown tick', async () => await textOf(timerButton) === 'Pause' && ['24:59', '24:58'].includes(await timer()));
    await click(timerButton);
    await until('paused countdown', async () => await textOf(timerButton) === 'Start');
    const paused = await timer();
    await sleep(1200);
    if (!paused || paused === '25:00' || await timer() !== paused) throw Error('Countdown did not stay paused');
    await click('#swiftLive .mw-button[aria-pressed=false]');
    await until('completed task', () => panel(oneChecked));
    for (const [width, height] of [[874, 402], [402, 874]]) {
      await click('#rotate');
      await size(width, height);
      await verify('SwiftUI task state after rotation', live + ' && ' + oneChecked);
      if (await timer() !== paused) throw Error('Countdown changed after rotation');
    }
    await screenshot('swift-live');
    await click('#compareOpen');
    await until('two live comparison screens', () => panel("d.querySelectorAll('#compare .compare-live').length === 2"));
    await click('#compare [data-bench=count]');
    await verify('third screen', "d.querySelectorAll('#compare .compare-device').length === 3 && d.querySelectorAll('#compare .compare-frame')[1].dataset.cutout === 'punch'");
    await click('#compare .mw-button[aria-pressed=false]');
    await until('synchronized task selection', () => panel("d.querySelectorAll('#compare .mw-button[aria-pressed=true]').length === 6"));
    await screenshot('compare');
    await click('#compare [data-bench=rotate]');
    await verify('rotation in compare', "d.querySelectorAll('#compare [data-rotated=true]').length >= 3");
    await click('#compare [data-bench=back]');
    await click('#benchOpen');
    await until('debug panel', () => panel("d.querySelector('#benchPanel [data-bench=debugger]') !== null"));
    await screenshot('workspace');
    await click('#benchPanel [data-bench=close]');
    await click('#reload');
    await waitForFocus('restarted SwiftUI sample');
    await stopFocus('Focus');
    await choose('language', 'bg');
    await until('Bulgarian controls', async () => await textOf('#showSetup') === 'Настрой средата');
    await verify('Bulgarian Home Screen', "d.querySelector('[data-control=home-share]').textContent === 'QR за началния екран'");
    await verify('Bulgarian icon profile', "d.querySelector('[data-control=home-profile]')?.textContent === 'QR за профил с икона'");
    await verify('Bulgarian devices', "d.querySelector('#devices h1').textContent === 'Тест на телефон'");
    await click('#onboard');
    await until('Bulgarian checklist', async () => (await textOf('#checklist'))?.includes('Редактор'));
    await choose('language', 'en');
    await until('English controls', async () => (await textOf('#checklist'))?.includes('Editor'));
    await verify('health consent action', "!!d.querySelector('[data-health=check]')");
    await screenshot('setup-ios');
    await click('[data-preset=minimal]');
    await verify('Swift CLI only', "!d.querySelector('#checklist input[value=swift]').checked && !d.querySelector('#checklist input[value=codex]').checked");
    await click('[data-preset=recommended]');
    await click('#setupTabs button:nth-child(2)');
    await verify('no AI default', "!d.querySelector('#checklist input[value=codex]').checked && !d.querySelector('#checklist input[value=claude]').checked");
    await verify('SDK paths', "d.querySelectorAll('#sdkPaths button').length === 3");
    await screenshot('setup');
    await click('[data-preset=none]');
    await verify('clear selection', "d.querySelector('#review').disabled && !d.querySelector('#checklist input:checked')");
    await click('[data-preset=recommended]');
    await tab('preview');
    await click('#rotate');
    await size(874, 402);
    await click('#rotate');
    await size(402, 874);
    for (const kind of ['compose', 'flutter', 'swiftui']) {
      await click('#samples button[data-key=' + kind + ']');
      await until(kind + ' source preview', async () => await panel("d.querySelector('#outline')?.dataset.platform") === kind &&
        (await textOf('#outline')).includes('Focus'));
      if (kind === 'compose') {
        await size(360, 780);
        await click('[data-pane=runtime]');
        await until('Compose SDK checks', async () => (await textOf('#requirements')).includes('Android Studio'));
        await screenshot('android');
      }
    }
    await click('#findDevice');
    await until('search by phone model', () => page.evaluate("document.activeElement?.tagName === 'INPUT' && !!document.activeElement.closest('.quick-input-widget')"));
    await page.call('Input.insertText', { text:'Galaxy S23' });
    await sleep(350);
    await screenshot('search');
    for (const type of ['keyDown','keyUp']) {
      await page.call('Input.dispatchKeyEvent', { type, key:'Enter', code:'Enter', windowsVirtualKeyCode:13 });
    }
    await size(360, 780);
    await verify('Samsung with SwiftUI', "d.querySelector('#outline').dataset.platform==='swiftui' && d.querySelector('#frame').dataset.cutout === 'punch' && d.querySelector('.hw-charge') && !d.querySelector('.hw-mute')");
    await screenshot('samsung');
    await click('#rotate');
    await size(780, 360);
    await screenshot('landscape');
    await click('#rotate');
    await choose('device', 'Custom');
    await size(360, 800);
    await verify('custom viewport', "!d.querySelector('.hw-chassis')");
    await choose('device', 'iPhone 16 Pro');
    await size(402, 874);
    await click('[data-pane=style]');
    await click('[data-scheme=cloud]');
    await verify('light preset', "d.body.dataset.surface === 'cloud'");
    await click('[data-hue=cyan]');
    await screenshot('style');
    await click('[data-scheme=midnight]');
    await click('[data-hue=violet]');
    await click('[data-pane=project]');
    await tab('projects');
    await click('#recent > button:last-child');
    await until('Safari preview', () => panel("!d.querySelector('#app').hidden && d.querySelector('#app').src.startsWith('http://127.0.0.1:')"));
    await tab('projects');
    await click('#platforms .swiftui button.primary');
    await until('SwiftUI restored', () => panel("!d.querySelector('#outline').hidden && d.querySelector('#outline').dataset.platform==='swiftui'"));
    await tab('projects');
    await screenshot('projects');
    await tab('tools');
    await until('tool actions', () => textOf('#catalog button'));
    await verify('library categories', "d.querySelectorAll('#libraryGallery select optgroup').length >= 10");
    await screenshot('tools');
    await tab('preview');
    await click('#edit');
    await until('project name input', () => page.evaluate("document.activeElement?.tagName === 'INPUT' && !!document.activeElement.closest('.quick-input-widget')"));
    await page.evaluate('document.activeElement.select()');
    await page.call('Input.insertText', { text: 'mobile-check' });
    for (const type of ['keyDown', 'keyUp']) {
      await page.call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }
    await until('adjacent Swift source editor', () => read('editor'));
    await screenshot('editor');
    const after = await panel("d.documentElement.clientWidth");
    if (after > widthBefore * 0.43) throw Error('New split was not sized for the phone: ' + after + ' of ' + widthBefore);
    await click('#railFocus');
    await verify('focus mode', "d.body.classList.contains('focused') && !d.querySelector('header').getClientRects().length");
    await screenshot('focus');
    await click('#railFocus');
    await click('#customize');
    await click('[data-key=arrange]');
    await click('#close');
    await sleep(600);
    await verify('compact controls', "d.body.classList.contains('slim') && d.body.scrollWidth <= d.documentElement.clientWidth + 2");
    await screenshot('split');
    await tab('devices');
    await verify('SwiftUI cloud actions', "d.querySelector('[data-control=cloud-prepare]') && d.querySelector('[data-control=cloud-publish]').disabled && d.querySelector('[data-control=cloud-dispatch]').disabled");
    await verify('narrow Devices tab', "d.querySelector('#devices').scrollWidth <= d.documentElement.clientWidth + 2");
    await screenshot('devices-split');
    await tab('preview');
    await runFocus('interactive SwiftUI project');
    await click('#swiftLive .mw-button[aria-pressed=false]');
    await until('completed project task', () => panel(oneChecked));
    await fs.writeFile(local('change'), 'ok');
    await until('saved Swift source', () => read('saved'));
    await waitForFocus('SwiftUI project restarted after save', 'New screen');
    await stopFocus('New screen');
    await screenshot('refresh');
    await tab('release');
    await verify('release manager', "d.querySelector('#releaseManager [data-production=edit-iosName]') && d.querySelector('[data-production=scan]') && d.querySelector('[data-production=artwork]')");
    await screenshot('release');
    await tab('preview');
    await click('#benchOpen');
    const splitWidth = await panel("d.documentElement.clientWidth");
    await click('#benchPanel [data-bench=save]');
    await until('saved editor layout', () => panel("!d.querySelector('#benchPanel [data-bench=restore]').disabled"));
    await click('#benchPanel [data-bench=design]');
    await until('wider Studio', () => panel("d.documentElement.clientWidth > " + (splitWidth * 1.35)));
    await click('#benchOpen');
    await click('#benchPanel [data-bench=restore]');
    await until('original width', () => panel("Math.abs(d.documentElement.clientWidth - " + splitWidth + ") < 5"));
    await click('#benchPanel [data-bench=close]');
    await fs.writeFile(local('devices'), 'ok');
    await until('Devices command', () => panel("!d.querySelector('#devices').hidden"));
    await click('[data-control=cloud-prepare]');
    await until('device workflow file', async () => (await read('workspace/mobile-check/.github/workflows/ios-device.yml')).includes('generic/platform=iOS'));
    await until('review enabled', () => panel("!d.querySelector('[data-control=cloud-publish]').disabled"));
    await click('[data-control=cloud-publish]');
    await until('review picker with project and workflow', () => page.evaluate(
      "Array.from(document.querySelectorAll('.quick-input-widget')).some(el => el.innerText.includes('ContentView.swift') && el.innerText.includes('ios-device.yml') && el.innerText.includes('project.pbxproj'))"));
    await screenshot('review');
    for (const type of ['keyDown', 'keyUp']) {
      await page.call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    await until('upload cancelled', () => panel("!d.querySelector('[data-control=cloud-publish]').disabled && d.querySelector('[data-control=cloud-dispatch]').disabled"));
    await tab('setup');
    await click('#setupTabs button:nth-child(3)');
    await verify('Flutter checklist', "d.querySelector('#checklist input[value=flutterSDK]') && d.querySelector('#checklist input[value=cmake]')");
    await click('#setupTabs button:nth-child(4)');
    await verify('Expo checklist', "d.querySelector('#checklist input[value=node]') && !d.querySelector('#checklist input[value=codex]').checked");
    await choose('language', 'bg');
    await until('Bulgarian toolbar', () => panel("d.documentElement.lang === 'bg'"));
    await fs.writeFile(local('run-local'), 'ok');
    await until('Swift editor command and multi-file entry point', () => panel(live +
      " && d.querySelector('#swiftLive input')?.placeholder === 'Име' && !d.querySelector('#preview').hidden"));
    await panel("((input) => { input.value = 'Ива'; input.dispatchEvent(new d.defaultView.Event('input')); })(d.querySelector('#swiftLive input'))");
    await click('#swiftLive .mw-button');
    await until('navigation with bound value', async () => (await textOf('#swiftLive'))?.includes('Здравей, Ива'));
    await click('#swiftLive .mw-back');
    await until('back to edited form', () => panel("d.querySelector('#swiftLive input')?.value === 'Ива'"));
    await click('#swiftRun');
    await until('local run stopped', () => panel("d.querySelector('#swiftLive').hidden"));
    await fs.writeFile(local('measure'), 'ok');
    const metrics = await until('extension host sample', async () => {
      const result = await read('metrics');
      return result.endsWith('}') && JSON.parse(result);
    });
    console.log('Disposable extension host, including VS Code and test probe', metrics);
    await fs.writeFile(path.join(output, 'profile-results.json'), JSON.stringify({ version, ...metrics }, null, 2));
    // Show simulated profile instructions without opening a LAN listener or exposing a live link.
    await tab('devices');
    const exampleUrl = 'http://127.0.0.1:12345/' + 'X'.repeat(32) + '/';
    const qr = require('../vendor/qrcode')(0, 'M');
    qr.addData(exampleUrl + 'icon-example.mobileconfig');
    qr.make();
    const profileQr = qr.createDataURL(5);
    const demo = {
      kind: 'swiftui', name: 'Focus', sample: true, language: 'bg', hardware: { ios: [], scanned: {} },
      delivery: { packages: {} }, share: {
        kind: 'swift', name: 'Focus', home: true, url: exampleUrl, profileQr, viewers: 0, expires: Date.now() + 1800000
      }
    };
    await panel('d.defaultView.renderDelivery(' + JSON.stringify(demo) + ', true)');
    await verify('Profile QR and one Web Clip', "d.querySelector('.transfer img')?.src === " + JSON.stringify(profileQr) +
      " && d.querySelector('[data-control=copy-profile]') && d.querySelector('.transfer code')?.textContent === " + JSON.stringify(exampleUrl) +
      " && d.querySelector('.transfer').textContent.includes('един Web Clip') && !d.querySelector('.transfer').textContent.includes('Добави към началния екран')");
    await verify('narrow icon profile card', "d.querySelector('#devices').scrollWidth <= d.documentElement.clientWidth + 2");
    await screenshot('icon-profile');
    if (prior) {
      const sample = 'workspace/mobile-check/Focus/ContentView.swift';
      const original = await read(sample);
      if (!original.includes('New screen')) throw Error('Missing edited project');
      await fs.writeFile(local('stop'), 'ok');
      if (host.exitCode === null) await once(host, 'exit', { signal: AbortSignal.timeout(30000) });
      await install(prior, root, profileArgs, previousVersion, true);
      if (await read(sample) !== original) throw Error('Source verification failed after rollback');
      console.log('Disposable profile upgraded from ' + previousVersion + ' and rolled back. Edited project file unchanged.');
    }
    console.log('Workspace, comparison, layout save/restore, health, library and release checks, Devices command, iPhone/Android switching, local workflow, upload review and cancellation, SwiftUI interactions, localization, setup, phone presets, themes, focus, split editor and live reload passed.');
  } catch (error) {
    if (page) await screenshot('failure').catch(() => {});
    throw error;
  } finally {
    view?.close();
    page?.close();
    if (host && host.exitCode === null && host.pid) {
      await fs.writeFile(local('stop'), 'ok');
      if (host.exitCode === null) await Promise.race([once(host, 'exit'), sleep(12000, undefined, { ref: false })]);
      if (host.exitCode === null) host.kill();
    }
    if (path.dirname(root) === output && /^mw-test-[\w-]{6}$/.test(path.basename(root)) &&
        (await fs.lstat(root)).isDirectory()) {
      await fs.rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });

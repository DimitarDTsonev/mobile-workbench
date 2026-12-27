'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Hardware } = require('../src/hardware');
const { setLanguage } = require('../src/i18n');

const devices = [
  'List of devices attached',
  'RF_SECRET device usb:1-1 product:dm model:Galaxy_S23 device:dm1 transport_id:5',
  'USB_SECRET unauthorized usb:1-2 transport_id:6',
  '192.168.3.8:36980 device model:Pixel_9 transport_id:7',
  'adb-phone-secret._adb-tls-connect._tcp offline transport_id:8',
  'emulator-5554 device product:sdk model:SDK transport_id:9',
  '-malformed device model:HIDDEN', ''
].join('\r\n');
const uuid = '11223344-5566-7788-abcd-000000000001';
const iosRows = { result: { devices: [
  { identifier: uuid, hardwareProperties: { platform: 'iOS', productType: 'iPhone17,1', marketingName: 'iPhone 16 Pro' },
    connectionProperties: { transportType: 'wired', pairingState: 'paired' }, deviceProperties: { developerModeStatus: 'enabled' } },
  { identifier: '00008100-1234567890ABCDEF', properties: {
    hardware: { platform: 'iOS', deviceType: 'iPad', reality: 'physical' },
    connection: { pairingState: 'paired', transportType: 'localNetwork', tunnelState: 'connected' },
    state: { developerModeStatus: 'disabled' }
  } },
  { identifier: uuid, hardwareProperties: { platform: 'iOS', productType: 'iPhone17,2' },
    connectionProperties: { transportType: 'sameMachine', pairingState: 'paired' } },
  { identifier: uuid, hardwareProperties: { platform: 'tvOS', productType: 'AppleTV' } },
  { identifier: '--device', hardwareProperties: { platform: 'iOS', productType: 'iPhone17,1' } }
] } };

function setup(platform = 'win32') {
  const mock = {
    devices, iosRows, calls: [], prompts: [], inputs: [], fields: [], urls: [], bundles: [],
    locateCalls: 0, tools: { adb: '/sdk/platform-tools/adb', xcode: '/Xcode.app/Contents/Developer/usr/bin/xcodebuild' }
  };
  const vscode = {
    workspace: { isTrusted: true }, Uri: { parse: value => value },
    env: { openExternal: url => { mock.urls.push(url); return true; } },
    window: {
      showWarningMessage: async (title, opts, label) => {
        assert.equal(opts.modal, true);
        mock.prompts.push({ title, detail: opts.detail, label });
        if (mock.beforeApprove) await mock.beforeApprove();
        return mock.deny ? undefined : label;
      },
      showInformationMessage() {},
      showInputBox: field => {
        mock.fields.push(field);
        return mock.inputs.length ? mock.inputs.shift() : field.value;
      },
      showOpenDialog: opts => { mock.bundles.push(opts); return mock.uri && [mock.uri]; },
      createOutputChannel: () => ({
        clear() { mock.log = ''; }, appendLine(text) { mock.log += text; },
        show() { mock.shown = true; }, dispose() { mock.disposed = true; }
      })
    }
  };
  const hardware = new Hardware({
    platform, vscode, locate: async () => { mock.locateCalls++; return mock.tools; },
    execute: async (file, args, options) => {
      mock.calls.push({ file, args, options });
      if (mock.result !== undefined) return mock.result;
      if (args[0] === 'devices') return mock.devices;
      if (args[0] === 'pair') return 'Enter pairing code: Successfully paired to 192.168.3.8:42123 [guid=secret]';
      if (args[0] === 'connect') return 'already connected to ' + args[1];
      if (args[0] === 'disconnect') return 'disconnected ' + args[1];
      if (args[2] === 'install') return 'Performing Streamed Install\nSuccess\n';
      if (args[3] === 'pidof') return mock.pid || '987\n';
      if (args[2] === 'logcat') return 'sample private data';
      if (args[1] === 'list') await fs.writeFile(args.at(-1), JSON.stringify(mock.iosRows));
      return '';
    }
  });
  const run = (action, id, ...options) => hardware.run({ action, id, platform: 'android' }, ...options);
  const ios = (action, id, ...options) => hardware.run({ action, id, platform: 'ios' }, ...options);
  return Object.assign(mock, { hardware, vscode, run, ios });
}

test('no SDK execution on creation, state, invalid actions, untrusted or remote workspaces and cancelled scans', async () => {
  const m = setup();
  assert.deepEqual(m.hardware.state(), { android: [], ios: [], scanned: { android: false, ios: false } });
  await m.hardware.run({ platform: 'constructor', action: 'scan' });
  await m.run('execute');
  m.vscode.workspace.isTrusted = false;
  await m.run('scan');
  m.vscode.workspace.isTrusted = true;
  m.vscode.env.remoteName = 'ssh-remote';
  await m.run('scan');
  assert.equal(m.locateCalls, 0);
  delete m.vscode.env.remoteName;
  m.deny = true;
  await m.run('scan');
  await m.ios('scan');
  assert.equal(m.prompts.length, 2);
  assert.deepEqual(m.calls, []);
  m.tools = {};
  await assert.rejects(m.run('scan'), /Platform-Tools/);
});

test('USB, wireless, mDNS and emulators have opaque IDs that expire on rescan', async () => {
  const m = setup();
  assert.equal(await m.run('scan'), true);
  assert.deepEqual(m.calls[0].args, ['devices', '-l']);
  const list = m.hardware.state().android;
  assert.equal(list.length, 5);
  assert.equal(list[0].name, 'Galaxy S23');
  assert.equal(list[1].ready, false);
  assert.ok(list[2].wireless && list[3].wireless);
  assert.equal(list[4].connection, 'Emulator');
  assert.doesNotMatch(JSON.stringify(list), /SECRET|192\.168|adb-phone|transport_id/);
  setLanguage('bg');
  try { assert.match(m.hardware.state().android[1].status, /Разреши/); } finally { setLanguage('en'); }
  await assert.rejects(m.run('logs', list[1].id), /Scan again/);
  await assert.rejects(m.run('disconnect', list[0].id), /Scan again/);
  await assert.rejects(m.run('install', 'RF_SECRET'), /Scan again/);
  await m.run('scan');
  await assert.rejects(m.run('launch', list[0].id), /Scan again/);
  assert.equal(m.calls.length, 2);
});

test('wireless pairing hides PIN, manual connect uses a different port, disconnect targets just one endpoint', async () => {
  const m = setup('linux');
  m.inputs.push('192.168.3.8:42123', '012345', '192.168.3.8:36980');
  assert.equal(await m.run('pair'), true);
  assert.equal(m.fields[1].password, true);
  assert.equal(m.calls[0].options.input, '012345');
  assert.deepEqual(m.calls[0].args, ['pair', '192.168.3.8:42123']);
  assert.doesNotMatch(JSON.stringify([m.prompts, m.hardware.state()]), /012345/);
  assert.equal(await m.run('connect'), true);
  assert.deepEqual(m.calls[2].args, ['connect', '192.168.3.8:36980']);
  const id = m.hardware.state().android[2].id;
  assert.equal(await m.run('disconnect', id), true);
  assert.deepEqual(m.calls[4].args, ['disconnect', '192.168.3.8:36980']);
  assert.deepEqual(m.calls[5].args, ['devices', '-l']);
});

test('invalid wireless targets, PINs, rejected dialogs and adb success exit with failed response', async () => {
  const m = setup();
  for (const invalid of ['127.0.0.1:123', '1.2.3.4:5555', '10.0.0.1:65536', '10.0.0.1:123;id', 'test:234']) {
    m.inputs.push(invalid);
    await assert.rejects(m.run('pair'), /IPv4/);
  }
  m.inputs.push('10.0.0.1:4321', '1234', '10.0.0.1:4321', undefined);
  await assert.rejects(m.run('pair'), /six-digit/);
  await m.run('pair');
  m.deny = true;
  m.inputs.push('10.0.0.1:4321');
  await m.run('connect');
  assert.equal(m.calls.length, 0);
  m.result = 'failed to connect';
  m.deny = false;
  m.inputs.push('10.0.0.1:4321');
  await assert.rejects(m.run('connect'), /Wi-Fi/);
});

test('APK picker ignores arbitrary webview paths, uses exact selected transport and rechecks file and connection', async t => {
  const m = setup();
  await m.run('scan');
  const id = m.hardware.state().android[0].id;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-hardware-'));
  const apk = path.join(dir, 'trusted local sample.apk');
  t.after(async () => { await fs.unlink(apk); await fs.rmdir(dir); });
  await fs.writeFile(apk, 'invalid');
  await assert.rejects(m.run('install', id, apk), /ZIP/);
  await fs.writeFile(apk, 'PK\x03\x04 mocked APK');
  await m.hardware.run({ platform: 'android', action: 'install', id, path: apk });
  assert.equal(m.bundles.length, 1);
  assert.equal(m.calls.length, 1);
  await assert.rejects(m.run('install', id, apk + '.aab'), /apk/);
  m.uri = { scheme: 'file', fsPath: apk };
  m.deny = true;
  await m.run('install', id);
  assert.equal(m.calls.length, 1);
  m.deny = false;
  assert.equal(await m.run('install', id), true);
  assert.deepEqual(m.calls.at(-1).args, ['-s', 'RF_SECRET', 'install', '-r', await fs.realpath(apk)]);
  assert.match(m.prompts.at(-1).detail, /trusted local sample\.apk/);
  assert.match(m.prompts.at(-1).detail, /RF_SECRET/);
  m.devices = devices.replace('transport_id:5', 'transport_id:21');
  await assert.rejects(m.run('install', id, apk), /Connection changed/);
  m.devices = devices;
  m.beforeApprove = () => fs.appendFile(apk, 'modified');
  await assert.rejects(m.run('install', id, apk), /apk/);
  assert.equal(m.calls.filter(c => c.args.includes('install')).length, 1);
});

test('Android launch and bounded logs reject shell syntax and malformed PIDs', async () => {
  const m = setup();
  await m.run('scan');
  const id = m.hardware.state().android[0].id;
  m.inputs.push('com.example; rm');
  await assert.rejects(m.run('launch', id), /application ID/);
  assert.equal(m.calls.length, 1);
  const app = 'com.workbench.sample';
  assert.equal(await m.run('launch', id, undefined, app), true);
  assert.deepEqual(m.calls.at(-1).args.slice(0, 5), ['-s', 'RF_SECRET', 'shell', 'am', 'start']);
  m.pid = '12 34';
  await assert.rejects(m.run('logs', id, undefined, app), /Open the app/);
  assert.equal(m.log, undefined);
  delete m.pid;
  assert.equal(await m.run('logs', id, undefined, app), true);
  assert.deepEqual(m.calls.at(-2).args, ['-s', 'RF_SECRET', 'shell', 'pidof', '-s', app]);
  assert.deepEqual(m.calls.at(-1).args, ['-s', 'RF_SECRET', 'logcat', '--pid=987', '-d', '-t', '150']);
  assert.equal(m.log, 'sample private data');
  assert.equal(m.shown, true);
  assert.doesNotMatch(JSON.stringify(m.hardware.state()), /private data/);
  m.hardware.dispose();
  assert.equal(m.disposed, true);
  assert.equal(m.calls.at(-1).options.signal.aborted, true);
});

test('Windows uses a fixed read-only USB probe and offers official help without running an SDK', async () => {
  const m = setup();
  m.result = 'iPhone\r\niPad\r\nNOT_EXPOSED\r\n';
  assert.equal(await m.ios('scan'), true);
  assert.equal(m.locateCalls, 0);
  assert.match(m.calls[0].file, /System32\\WindowsPowerShell\\v1.0\\powershell\.exe$/i);
  assert.match(m.calls[0].args.at(-1), /Get-PnpDevice -PresentOnly/);
  const list = m.hardware.state().ios;
  assert.deepEqual(list.map(item => item.name), ['iPhone', 'iPad']);
  assert.ok(list.every(item => !item.ready));
  await m.ios('install', list[0].id, 'untrusted.ipa');
  await m.ios('launch', list[0].id);
  await m.ios('guide');
  assert.deepEqual(m.urls, ['https://support.apple.com/en-us/108643']);
  assert.equal(m.calls.length, 1);
});

test('Linux reads USB product types only with permission and explains restricted Android USB access', async () => {
  const m = setup('linux');
  let probes = 0;
  m.hardware.linuxUSB = async () => { probes++; return ['iPhone']; };
  m.deny = true;
  await m.ios('scan');
  assert.equal(probes, 0);
  m.deny = false;
  await m.ios('scan');
  assert.equal(probes, 1);
  assert.equal(m.hardware.state().ios[0].ready, false);
  assert.equal(m.calls.length, 0);
  m.devices = '???????????? no permissions (missing udev rules?)';
  await m.run('scan');
  assert.equal(m.hardware.state().android[0].status, 'Permission required');
  assert.equal(m.hardware.state().android[0].ready, false);
});

test('Xcode JSON device reports are removed. A physical iOS target takes a signed .app directory and bundle ID', async t => {
  const m = setup('darwin');
  assert.equal(await m.ios('scan'), true);
  const { args, file, options } = m.calls[0];
  assert.equal(file, '/usr/bin/xcrun');
  assert.match(options.env.DEVELOPER_DIR, /Developer$/);
  assert.deepEqual(args.slice(0, 4), ['devicectl', 'list', 'devices', '--json-output']);
  await assert.rejects(fs.stat(path.dirname(args.at(-1))), { code: 'ENOENT' });
  const list = m.hardware.state().ios;
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'iPhone 16 Pro');
  assert.equal(list[0].ready, true);
  assert.equal(list[1].ready, false);
  assert.match(list[1].status, /Developer Mode/);
  const id = list[0].id;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-xcode-'));
  const app = path.join(dir, 'Sample.app');
  const signature = path.join(app, '_CodeSignature');
  const resources = path.join(signature, 'CodeResources');
  const plist = path.join(app, 'Info.plist');
  await fs.mkdir(app);
  await assert.rejects(m.ios('install', id, app), /signed/);
  await fs.mkdir(signature);
  await fs.writeFile(resources, 'mock');
  await fs.writeFile(plist, 'mock');
  t.after(async () => {
    await fs.unlink(resources); await fs.unlink(plist); await fs.rmdir(signature); await fs.rmdir(app); await fs.rmdir(dir);
  });
  assert.equal(await m.ios('install', id, app), true);
  assert.deepEqual(m.calls.at(-1).args, ['devicectl', 'device', 'install', 'app', '--device', uuid, await fs.realpath(app)]);
  assert.equal(await m.ios('launch', id, undefined, 'org.sample.My-App'), true);
  assert.deepEqual(m.calls.at(-1).args, ['devicectl', 'device', 'process', 'launch', '--device', uuid, 'org.sample.My-App']);
  await m.ios('logs', id);
  assert.match(m.urls[0], /^https:\/\/support\.apple\.com\/guide\/console/);
  m.iosRows = { result: {} };
  await assert.rejects(m.ios('scan'), /Unexpected Xcode/);
  await assert.rejects(fs.stat(path.dirname(m.calls.at(-1).args.at(-1))), { code: 'ENOENT' });
  assert.deepEqual(m.hardware.state().ios, []);
});

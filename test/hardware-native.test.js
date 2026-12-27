'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { EventEmitter, once } = require('node:events');
const { createHash } = require('node:crypto');
const { Hardware } = require('../src/hardware');
const { streamLogcat } = require('../src/native-logcat');
const { DeviceChecks, fileDigest } = require('../src/native-checks');
const { inspectPackage } = require('../src/phone-bridge');

function proc() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = () => { child.killed = true; };
  return child;
}

async function android(t) {
  const env = {
    spawn: [], inputs: [], commands: [], prompts: [], channel: '',
    serial: 'USB_SUPERSECRET', transport: 9, pid: '3207', name: 'test.app'
  };
  const window = {
    showWarningMessage(title, { detail }, label) {
      env.prompts.push(detail);
      return env.cancel ? undefined : label;
    },
    showInputBox(input) { return env.inputs.length ? env.inputs.shift() : input.value; },
    showQuickPick(options) { return env.skip ? undefined : options[1]; },
    showInformationMessage() {},
    createOutputChannel() {
      return {
        replace(text) { env.channel = text; },
        clear() { env.channel = ''; },
        appendLine(text) { env.channel += text + '\n'; },
        show() {}, dispose() {}
      };
    }
  };
  const instance = new Hardware({
    vscode: { window, workspace: { isTrusted: true }, env: {} }, platform: 'win32',
    locate: async () => ({ adb: '/sdk/adb' }),
    execute: async (file, args) => {
      env.commands.push(args);
      if (args[0] === 'devices') return env.serial + ' device model:Pixel transport_id:' + env.transport;
      if (args.includes('pidof')) return env.pid;
      if (args.includes('dumpsys')) return env.dump;
      if (args.includes('install')) return env.install;
      throw Error('Unexpected SDK command');
    },
    spawn: (file, args, settings) => {
      const job = proc();
      env.spawn.push({ file, args, settings, job });
      return job;
    }
  });
  t.after(() => instance.dispose());
  await instance.run({ platform: 'android', action: 'scan' });
  const id = instance.state().android[0].id;
  env.run = (action, file) => instance.run({ platform: 'android', id, action }, file, env.name);
  return Object.assign(env, { instance, id });
}

test('live logs require confirmation and the exact device and process', async t => {
  const m = await android(t);
  const start = () => { m.inputs.push(m.name, 'hello'); return m.run('stream'); };
  m.cancel = true;
  await start();
  assert.equal(m.commands.length, 1);
  assert.equal(m.spawn.length, 0);
  m.cancel = false;
  m.transport = 5;
  await assert.rejects(start(), /Connection changed/);
  m.transport = 9;
  m.pid = 'bad; command';
  await assert.rejects(start(), /check its ID/);
  assert.equal(m.spawn.length, 0);
  m.pid = '3207';
  assert.equal(await start(), true);
  assert.equal(m.spawn.length, 1);
  const { file, args, settings, job } = m.spawn[0];
  assert.equal(file, '/sdk/adb');
  assert.equal(settings.shell, false);
  assert.deepEqual(args, ['-s', m.serial, 'logcat', '--pid=3207', '-T', '1', '*:W']);
  assert.deepEqual(m.instance.state().live, { id: m.id, app: m.name, level: 'W', filtered: true });
  assert.doesNotMatch(JSON.stringify(m.instance.state()), /hello|USB_SUPERSECRET/);
  await assert.rejects(m.run('logs'), /Stop Live/);
  job.stdout.write('He');
  job.stdout.write('llo 1\nhello to');
  job.stdout.write('ken=SECRET_CONTENT\nomit me\nHello 2\n');
  await m.run('stopLogs');
  assert.equal(job.killed, true);
  assert.equal(m.instance.state().live, undefined);
  assert.match(m.channel, /Hello 1\nhello token=\[redacted\]\nHello 2/);
  assert.doesNotMatch(m.channel, /SECRET_CONTENT|omit me/);
  assert.equal(await start(), true);
  await m.run('scan');
  assert.equal(m.spawn[1].job.killed, true);
  assert.equal(m.instance.state().live, undefined);
});

test('stream closes after process change and bounds output, including an oversized fragmented line', async () => {
  const event = new EventEmitter();
  const job = proc();
  let text = '';
  const ended = once(event, 'stop');
  const stream = streamLogcat({ file: 'mock', args: [], env: {}, filter: '', launch: () => job,
    output: { replace: result => { text = result; } }, alive: async () => false,
    ended: why => event.emit('stop', why), interval: 20, timeLimit: 2000 });
  job.stdout.write('discard\n' + 'OK\n'.repeat(399));
  job.stdout.write('A'.repeat(4096));
  job.stdout.write('B'.repeat(4096) + '\n');
  assert.deepEqual(await ended, ['changed']);
  assert.ok(job.killed);
  assert.equal(text.trimEnd().split('\n').length, 400);
  assert.doesNotMatch(text, /discard|B/);
  assert.equal(text.trimEnd().split('\n').at(-1).length, 2049);
  stream.stop();
});

test('installed app version inspection returns a narrow summary after approval', async t => {
  const m = await android(t);
  m.dump = 'unrelated dumpsys information\n   versionName=2.3.4\n   versionCode=456 minSdk=28';
  m.cancel = true;
  await m.run('version');
  assert.equal(m.commands.length, 1);
  m.cancel = false;
  assert.equal(await m.run('version'), true);
  assert.deepEqual(m.commands.at(-1), ['-s', m.serial, 'shell', 'dumpsys', 'package', m.name]);
  assert.deepEqual(m.instance.state().version, { id: m.id, app: m.name, code: '456', name: '2.3.4' });
  assert.doesNotMatch(JSON.stringify(m.instance.state()), /unrelated/);
  m.dump = '';
  await assert.rejects(m.run('version'), /No installed version/);
  assert.equal(m.instance.state().version, undefined);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-update-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const apk = path.join(dir, 'test.apk');
  await fs.writeFile(apk, 'PK\x03\x04draft');
  m.install = 'Failure [INSTALL_FAILED_VERSION_DOWNGRADE]';
  await assert.rejects(m.run('install', apk), /Increase versionCode/);
  m.install = 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]';
  await assert.rejects(m.run('install', apk), /different signing key/);
});

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mw-checks-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const saved = new Map();
  const context = { workspaceState: { get: key => saved.get(key), update: (key, value) => saved.set(key, value) } };
  const project = { kind: 'flutter', dir };
  const m = { dir, context, project, saved, checks: new DeviceChecks(context, project), inputs: [] };
  m.vscode = {
    workspace: { isTrusted: true }, env: {}, ProgressLocation: {},
    window: {
      showInputBox() { return m.inputs.shift(); },
      showWarningMessage(_, opts, label) { return m.cancel ? undefined : label; },
      showSaveDialog: async () => m.uri,
      withProgress: async (_, exec) => exec({}, { isCancellationRequested: m.cancel })
    }
  };
  m.run = (platform, step, extra = {}) => m.checks.run({ platform, step, ...extra }, m.phone, () => m.selected, m.vscode);
  m.mark = (record, result, check = record.next) => m.run(record.kind === 'home' ? 'ios' : record.kind,
    'mark', { id: record.id, check, result });
  m.current = () => m.checks.view('ios', m.selected).current;
  return m;
}

test('an exact package digest anchors manual test observations. No device, credentials or file paths are exported', async t => {
  const m = await fixture(t);
  const file = path.join(m.dir, 'private.ipa');
  const data = Buffer.from('PK\x03\x04hello');
  await fs.writeFile(file, data);
  m.selected = { ...await inspectPackage(file), file, source: 'cloud', runId: 18 };
  m.cancel = true;
  await m.run('ios', 'native');
  assert.equal(m.current(), undefined);
  m.cancel = false;
  m.inputs.push('iPhone 16 Pro · iOS', '2.0 (22)');
  await m.run('ios', 'native');
  let current = m.current();
  assert.equal(current.sha256, createHash('sha256').update(data).digest('hex'));
  assert.equal(current.runId, 18);
  assert.equal(current.next, 'sign');
  await assert.rejects(m.mark(current, 'pass', 'launch'), /same build/);
  await m.mark(current, 'fail');
  assert.equal(m.current().status, 'failed');
  const other = { ...m.selected };
  assert.equal(m.checks.view('ios', other).current, undefined);
  for (const step of ['sign', 'install', 'launch', 'interact', 'resume']) {
    current = m.current();
    assert.equal(current.next, step);
    await m.mark(current, 'pass');
  }
  assert.equal(m.current().status, 'passed');
  assert.equal(m.checks.history('android').length, 0);
  m.uri = { scheme: 'file', fsPath: path.join(m.dir, 'report.json') };
  await m.run('ios', 'export');
  const exported = await fs.readFile(m.uri.fsPath, 'utf8');
  assert.doesNotMatch(exported, /private\.ipa|mw-checks-|https?:|file:/);
  assert.equal(JSON.parse(exported).records[0].checks.length, 5);
  await assert.rejects(m.run('ios', 'export'), /new report/);
  await fs.appendFile(file, 'changed');
  await assert.rejects(fileDigest(m.selected), /same build/);
  m.cancel = true;
  await m.run('ios', 'clear');
  assert.ok(m.current());
  m.cancel = false;
  await m.run('ios', 'clear');
  assert.equal(m.current(), undefined);
});

test('Home Screen verdicts are separate and require active sharing and a resumed session', async t => {
  const m = await fixture(t);
  await assert.rejects(m.run('ios', 'home'), /Home Screen/);
  m.phone = { home: true, expires: Date.now() + 1800000, url: 'http://localhost/SECRET' };
  m.inputs.push('iPhone', 'Focus');
  await m.run('ios', 'home');
  assert.equal(m.current().kind, 'home');
  assert.equal(m.current().sha256, undefined);
  for (const step of ['add', 'standalone', 'scroll', 'interact']) await m.mark(m.current(), 'pass', step);
  await assert.rejects(m.mark(m.current(), 'pass'), /Resume app/);
  m.phone.expires += 1000;
  await m.mark(m.current(), 'pass');
  assert.equal(m.current().status, 'passed');
  assert.doesNotMatch(JSON.stringify([...m.saved]), /SECRET|localhost/);
});

test('Devices renders active streaming state, version inspection and project-specific manual verdict actions', async () => {
  const elements = [];
  const posts = [];
  const element = (tag, text, cls) => {
    const node = {
      tag, text, cls, children: [], dataset: {}, scrollTop: 0,
      append(...args) { this.children.push(...args); }, prepend(...args) { this.children.unshift(...args); },
      replaceChildren() { this.children = []; }, setAttribute(key, value) { this[key] = value; },
      contains() { return false; }, querySelector() {}, remove() {}
    };
    elements.push(node);
    return node;
  };
  const root = element('div');
  const context = {
    document: {}, $: () => root, element, post: (action, key) => posts.push({ action, key }),
    stacks: { compose: { title: 'Compose' }, swiftui: { title: 'SwiftUI' } }
  };
  require('node:vm').runInNewContext(await fs.readFile(path.join(__dirname, '../media/delivery.js'), 'utf8'), context);
  const pkg = { name: 'Test.apk', size: 512, source: 'picked' };
  const record = {
    id: 'record', kind: 'android', version: 'v1', device: 'Pixel', sha256: 'b'.repeat(64), passed: 1,
    started: new Date().toISOString(), next: 'launch', steps: ['install', 'launch', 'interact', 'resume']
  };
  const data = {
    host: 'win32', language: 'en', name: 'Test', kind: 'compose',
    delivery: { packages: { android: pkg }, checks: { android: { current: record, history: [record] } } },
    hardware: {
      scanned: { android: true }, android: [{ id: 'opaque', ready: true, name: 'Pixel', status: 'Authorized', connection: 'USB' }],
      version: { id: 'opaque', app: 'dev.test', code: '5', name: '1.0' },
      live: { id: 'opaque', app: 'dev.test', level: 'W', filtered: true }
    }
  };
  const find = id => elements.find(el => el.dataset.control === id);
  context.renderDelivery(data, true);
  find('hardware-stopLogs').onclick();
  assert.equal(posts[0].key.action, 'stopLogs');
  assert.equal(find('hardware-stream-opaque'), undefined);
  assert.ok(elements.some(el => el.text === 'dev.test · 1.0 · #5'));
  find('delivery-test-mark-pass-record').onclick();
  assert.equal(posts[1].key.action, 'test');
  assert.equal(posts[1].key.step, 'mark');
  assert.equal(posts[1].key.check, 'launch');
  assert.equal(posts[1].key.result, 'pass');
  assert.equal(posts[1].key.id, 'record');
  elements.length = 0;
  data.language = 'bg';
  data.hardware.live = undefined;
  context.renderDelivery(data, false);
  assert.equal(find('hardware-stream-opaque').text, 'Logcat на живо');
  assert.equal(find('delivery-test-mark-fail-record').text, 'Неуспешно');
});

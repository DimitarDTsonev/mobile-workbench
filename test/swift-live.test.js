'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { liveSwift } = require('../src/swift-live');
const { swiftSession } = require('../src/swift-session');
const { swiftSources, swiftProjectForRun } = require('../src/swift-sources');
const { example, fromFile } = require('../src/screens');

const source = (source, filename = 'Test.swift') => ({ source, filename });
const view = (body, fields = '') => source('import SwiftUI\nstruct ContentView: View {\n' + fields + '\nvar body: some View {\n' + body + '\n}\n}');
const flatten = nodes => nodes.flatMap(n => [n, ...flatten(n.children)]);

function harness(...files) {
  let latest = [], error;
  const timers = new Map();
  const clock = {
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
    clearTimeout(id) { timers.delete(id); }
  };
  const app = liveSwift(files, frame => { latest = flatten(frame.nodes); }, e => { error = e; }, clock);
  app.start();
  return {
    ...app,
    get error() { return error; },
    get texts() { return latest.filter(n => n.text !== undefined).map(n => n.text); },
    get pending() { return timers.size; },
    of(type) { return latest.filter(n => n.type === type); },
    press(type, index = 0, value) { app.input(this.of(type)[index].action, value); },
    advance(delay) {
      const [fn, ms] = timers.entries().next().value || [];
      assert.equal(ms, delay, error?.message);
      timers.delete(fn);
      fn();
    }
  };
}

test('Focus follows the actual task, pause, independent row state and cancellation', async () => {
  const ui = harness(...await swiftSources(example('swiftui')));
  assert.ifError(ui.error);
  assert.ok(ui.texts.includes('25:00'));
  ui.advance(0);
  ui.press('button');
  assert.ok(ui.texts.includes('Pause'));
  ui.advance(0);
  ui.advance(1000);
  assert.ok(ui.texts.includes('24:59'));
  ui.press('button', 2);
  assert.deepEqual(ui.of('checkbox').map(n => n.checked), [false, true, false]);
  assert.equal(ui.of('text').find(n => n.text === 'Design a screen').style.strike, true);
  ui.advance(1000);
  ui.press('button');
  assert.ok(ui.texts.includes('Start'));
  assert.ok(ui.texts.includes('24:58'));
  ui.advance(0);
  assert.equal(ui.pending, 0);
  ui.press('button');
  ui.advance(0);
  ui.advance(1000);
  assert.ok(ui.texts.includes('24:57'));
  ui.stop();
  assert.equal(ui.pending, 0);
});

test('changing timer duration, interval and labels in source changes the result', async () => {
  const files = await swiftSources(example('swiftui'));
  files[0].source = files[0].source.replaceAll('1500', '2').replaceAll('25:00', '00:02')
    .replace('.seconds(1)', '.milliseconds(75)').replace('"Start"', '"Начало"');
  const ui = harness(...files);
  ui.press('button');
  ui.advance(0);
  ui.advance(75);
  assert.ok(ui.texts.includes('00:01'));
  ui.advance(75);
  assert.ok(ui.texts.includes('00:02') && ui.texts.includes('Начало'));
  ui.advance(0);
  assert.equal(ui.pending, 0);
});

test('blank template and app discovery from an unregistered Swift editor', async () => {
  const ui = harness(source(await fs.readFile(path.join(__dirname, '../src/templates/blank/Focus/ContentView.swift'), 'utf8')));
  assert.deepEqual(ui.texts, ['Hello, world!']);
  const root = example('swiftui');
  const loose = await fromFile(root.entry, [root.dir], []);
  assert.equal((await swiftProjectForRun(loose, [path.dirname(root.entry)])).loose, true);
  const detected = await swiftProjectForRun(loose, [root.dir]);
  assert.equal(detected.dir, root.dir);
  assert.equal(detected.entry, root.entry);
  assert.ok(!detected.loose);
});

test('navigation starts in WindowGroup, passes input to another file and preserves state on Back', () => {
  const ui = harness(
    source('struct Detail: View { let name: String; var body: some View { Text("Здравей, " + name) } }', 'Detail.swift'),
    source('@main struct Demo: App { var body: some Scene { WindowGroup { Home() } } }', 'App.swift'),
    source('struct Home: View { @State private var name = ""; var body: some View { NavigationStack { TextField("Име", text: $name); NavigationLink("Продължи") { Detail(name: name) } } } }', 'Home.swift'));
  assert.ifError(ui.error);
  ui.press('field', 0, 'Ива');
  ui.press('button');
  assert.deepEqual(ui.texts, ['Back', 'Здравей, Ива']);
  ui.press('back');
  assert.equal(ui.of('field')[0].value, 'Ива');
});

test('bindings, custom views, conditionals, a method, a slider and tap gestures update live state', () => {
  const ui = harness(view([
    'Child(visible: $show)',
    'if show { Slider(value: $level, in: 1...10, step: 1); Text(String(level)) } else { Text("Hidden") }',
    'Text("Tap").onTapGesture { add(3) }',
    'ForEach(0..<count) { i in Text("row " + String(i)) }'
  ].join('\n'), [
    '@State var show = false', '@State var level = 1', '@State var count = 0',
    'func add(_ amount: Int) { count += amount }'
  ].join('\n')), source('struct Child: View { @Binding var visible: Bool; var body: some View { Toggle("Show", isOn: $visible) } }', 'Child.swift'));
  assert.ifError(ui.error);
  assert.ok(ui.texts.includes('Hidden'));
  ui.press('toggle', 0, true);
  assert.equal(ui.of('toggle')[0].checked, true);
  ui.press('slider', 0, 7);
  assert.ok(ui.texts.includes('7'));
  ui.press('slider', 0, 11);
  assert.ok(ui.texts.includes('7'));
  ui.input(ui.of('text').find(n => n.text === 'Tap').action);
  assert.deepEqual(ui.texts.slice(-3), ['row 0', 'row 1', 'row 2']);
});

test('unsupported Swift code fails explicitly and cannot execute host functions or unbounded loops', () => {
  assert.match(harness(view('WebView(url: "https://example.com")')).error.message, /Unsupported.*WebView/);
  const ui = harness(view('Button("Go") { process.exit(1) }'));
  ui.press('button');
  assert.match(ui.error.message, /Unsupported.*process/);
  const loop = harness(view('Button("Go") { while true {} }'));
  loop.press('button');
  assert.match(loop.error.message, /limit/);
  assert.match(harness(view('ContentView()')).error.message, /depth/);
  const task = harness(view('Text("Now").task { while true {} }'));
  task.advance(0);
  assert.match(task.error.message, /limit/);
  assert.equal(task.pending, 0);
});

test('a disabled parent blocks child actions, function arguments shadow state, and Toggle labels render', () => {
  const ui = harness(view([
    'VStack { Button("Tap") { result = 9 } }.disabled(true)',
    'Toggle(isOn: $show) { Text("Show") }',
    'Button("Apply") { update(3) }',
    'Text(String(result))'
  ].join('\n'), [
    '@State var show = false', '@State var n = 2', '@State var result = 0',
    'func update(_ n: Int) { result = n + self.n }'
  ].join('\n')));
  assert.ifError(ui.error);
  assert.ok(ui.texts.includes('Show'));
  assert.equal(ui.of('button')[0].disabled, true);
  ui.press('button');
  assert.ok(ui.texts.includes('0'));
  ui.press('button', 1);
  assert.ok(ui.texts.includes('5'));
});

test('list identities preserve state when rows move and drop it when removed', () => {
  const ui = harness(view([
    'ForEach(items, id: \\.self) { Row(title: $0) }',
    'Button("Swap") { items = ["B", "A"] }',
    'Button("Remove") { items = ["B"] }'
  ].join('\n'), '@State var items = ["A", "B"]'),
  source('struct Row: View { let title: String; @State var done = false; var body: some View { Toggle(title, isOn: $done) } }'));
  assert.ifError(ui.error);
  ui.press('toggle', 0, true);
  ui.press('button', 0);
  assert.deepEqual(ui.of('toggle').map(n => [n.text, n.checked]), [['B', false], ['A', true]]);
  ui.press('button', 1);
  ui.press('button', 0);
  assert.deepEqual(ui.of('toggle').map(n => n.checked), [false, false]);
});

test('custom init maps positional arguments to fields and rejects arbitrary initializer logic', () => {
  const root = view('Row("First", "Second")');
  const row = 'struct Row: View { let b: String; let a: String; init(_ x: String, _ y: String) { self.a = x; self.b = y }; var body: some View { Text(a + b) } }';
  assert.deepEqual(harness(root, source(row)).texts, ['FirstSecond']);
  assert.throws(() => harness(root, source(row.replace('self.a = x', 'self.a = x.uppercased()'))), /init/);
});

test('worker accepts only matching UI actions and stops after an explicit request', { timeout: 5000 }, async () => {
  const files = [view('Button(String(n)) { n += 1 }', '@State var n = 0')];
  let session;
  const values = [];
  try {
    await new Promise((resolve, reject) => {
      session = swiftSession(files, ({ nodes }) => {
        values.push(nodes[0].children[0].text);
        if (values.length > 1) return resolve();
        session.input('__proto__');
        session.input(nodes[0].action, {});
        session.input(nodes[0].action);
      }, message => reject(Error(message)));
    });
    assert.deepEqual(values, ['0', '1']);
  } finally { session?.stop(); }
});

test('stepper clamps actions and progress reads bound state in a disclosure group', () => {
  const ui = harness(view('VStack { Stepper("Count", value: $count, in: 0...2) ProgressView("Complete", value: count, total: 2) DisclosureGroup("More") { LabeledContent("Score", value: "Ready") } }', '@State var count = 0'));
  assert.ifError(ui.error);
  assert.equal(ui.of('button')[0].disabled, true);
  ui.press('button', 1);
  ui.press('button', 1);
  assert.equal(ui.of('progress')[0].value, 2);
  assert.equal(ui.of('button')[1].disabled, true);
  ui.press('button', 2);
  assert.ok(ui.texts.includes('Ready'));
  ui.press('button', 0);
  assert.equal(ui.of('progress')[0].value, 1);
  assert.ok(ui.texts.includes('Score'));
  ui.press('button', 2);
  assert.ok(!ui.texts.includes('Ready'));
  ui.stop();
});

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const test = require('node:test');
const { emulators, gesture, pngFrame } = require('../src/emulator');
const { example, fromFile, reopen, outlineFor, addWorkflow } = require('../src/screens');
const { createNative } = require('../src/native-projects');
const { tokens } = require('../src/highlight');

async function workspace(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-screens-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  return temp;
}

test('ADB mirror targets only connected local emulator serials', () => {
  const input = 'List of devices attached\nemulator-5554\tdevice\nABC123 device\n127.0.0.1:7777 device\nemulator-5556 offline\nbad; emulator-5558 device\n';
  assert.deepEqual(emulators(input), ['emulator-5554']);
  assert.deepEqual(gesture([0, 1], 1200, 2400), ['tap', '0', '2399']);
  assert.deepEqual(gesture([0, 0, 1, 1], 100, 200), ['swipe', '0', '0', '99', '199', '320']);
  for (const bad of [[NaN, 0], [1.01, 1], [-1, 2], ['1', '2'], [0, 1, 2], null]) {
    assert.equal(gesture(bad, 200, 300), undefined);
  }
});

test('screenshot input is limited to PNG with sensible dimensions', async () => {
  const icon = await fs.readFile(path.join(__dirname, '../media/icon.png'));
  const { width, height, image } = pngFrame(icon);
  assert.equal(width, height);
  assert.ok(width >= 128 && image.startsWith('data:image/png;base64,'));
  assert.throws(() => pngFrame(Buffer.from('<svg></svg>')));
  icon.writeUInt32BE(20000, 16);
  assert.throws(() => pngFrame(icon));
});

test('source overlay avoids keyword decoration inside string literals and comments', () => {
  const source = '@State var title = "Text" // Text';
  assert.deepEqual(tokens(source, 'off'), []);
  assert.deepEqual(tokens(source, 'adaptive').map(t => t.kind), ['marker']);
  assert.deepEqual(tokens(source, 'vivid').map(t => t.kind), ['marker', 'keyword', 'literal', 'comment']);
  assert.deepEqual(tokens('Text("test")', 'adaptive'), [{ kind: 'view', start: 0, end: 4 }]);
});

test('preview reads current editor text and validates native source against open project', async t => {
  const base = await workspace(t);
  for (const kind of ['swiftui', 'compose', 'flutter']) {
    const sample = example(kind);
    assert.ok((await outlineFor(sample)).outline.nodes.length);
    const project = await createNative(base, 'my-' + kind, kind);
    const original = await fs.readFile(project.entry, 'utf8');
    const changed = await outlineFor(project, { isDirty: true, getText: () => original.replaceAll('Focus', 'Нова скица') });
    assert.ok(changed.dirty);
    assert.match(JSON.stringify(changed.outline), /Нова скица/);
    const selected = await fromFile(project.entry, [base], [project]);
    assert.equal(selected.dir, project.dir);
    await assert.rejects(reopen({ ...project, entry: sample.entry }, [base]));
    await assert.rejects(reopen(project, [project.entry]));
    assert.equal((await fromFile(project.entry, [base], [])).loose, true);
  }
});

test('iOS workflow generation is opt-in, dispatch-only and never overwrites a file', async t => {
  const base = await workspace(t);
  const target = await addWorkflow(base);
  const yml = await fs.readFile(target, 'utf8');
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /simctl io/);
  assert.doesNotMatch(yml, /\b(push|pull_request):/);
  await fs.writeFile(target, 'user copy');
  await assert.rejects(addWorkflow(base));
  assert.equal(await fs.readFile(target, 'utf8'), 'user copy');
});

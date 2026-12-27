'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { swiftSources } = require('../src/swift-sources');
const { compile } = require('../src/swift-program');
const { liveSwift } = require('../src/swift-live');
const { example } = require('../src/screens');

async function app(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-large-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const project = { kind: 'swiftui', dir, entry: path.join(dir, 'Main.swift') };
  const create = async (name, value) => {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, value);
    return file;
  };
  return { dir, project, create };
}
const view = (name, body) => 'struct ' + name + ': View { var body: some View { ' + body + ' } }';
const options = () => ({ mode: 'focused', cache: new Map() });

test('focused entry traverses only referenced SwiftUI types in a project over 128 files and 2 MiB', async t => {
  const { dir, project, create } = await app(t);
  await create('Main.swift', view('Dashboard', 'VStack { Detail() /* Ignored() */ Text("Other()") }'));
  await create('Views/UnrelatedFilename.swift', view('Detail', 'TaskLabel()') + '\nstruct Unsupported: View {}');
  await create('Views/Labels.swift', view('TaskLabel', 'Text("Today")'));
  await create('OldApp.swift', '@main struct OtherApp: App { var body: some Scene { WindowGroup { ContentView() } } }');
  await create('Unrelated.swift', view('ContentView', 'Text("Wrong")') + '\n' + view('Ignored', 'Other()') + '\n' + view('Other', 'Ignored()'));
  const padding = '\n//' + 'x'.repeat(17000);
  for (let i = 0; i < 128; i += 8) await Promise.all(Array.from({ length: 8 }, (_, j) =>
    create('Unused' + (i + j) + '.swift', view('Unused' + (i + j), 'Text("Extra")') + padding)));
  await assert.rejects(swiftSources(project), /128 Swift files/);
  const state = options();
  const sources = await swiftSources(project, [], state);
  assert.deepEqual(sources.map(row => row.filename), ['Main.swift', 'Views/Labels.swift', 'Views/UnrelatedFilename.swift']);
  const compiled = compile(sources);
  assert.equal(compiled.root.name, 'Dashboard');
  assert.deepEqual([...compiled.views.keys()], ['Dashboard', 'TaskLabel', 'Detail']);
  let frame;
  const session = liveSwift(sources, value => { frame = value; }, error => { throw error; });
  session.start();
  assert.match(JSON.stringify(frame), /Today/);
  assert.doesNotMatch(JSON.stringify(frame), /Wrong/);
  assert.equal(state.cache.get(path.join(dir, 'Unused0.swift')).source, undefined);
  const untouched = state.cache.get(path.join(dir, 'Views/Labels.swift')).units;
  await create('Main.swift', view('Dashboard', 'Unused0()'));
  const next = await swiftSources(project, [], state);
  assert.equal(state.cache.get(path.join(dir, 'Views/Labels.swift')).units, untouched);
  assert.equal(next.length, 2);
  assert.match(next[1].source, /Unused0/);
  assert.equal(state.cache.get(path.join(dir, 'Views/Labels.swift')).source, undefined);
});

test('app entry includes transitive view dependencies, avoids cycles and fails on duplicate reachable types', async t => {
  const { project, create } = await app(t);
  await create('Main.swift', '@main struct MyApp: App { var body: some Scene { WindowGroup { RootView() } } }');
  await create('Views.swift', view('RootView', 'NavigationStack { Loop() }') + '\n' + view('Loop', 'RootView()'));
  const set = await swiftSources(project, [], options());
  const output = compile(set);
  assert.equal(output.root.name, 'MyApp');
  assert.equal(output.views.size, 2);
  await create('Duplicate.swift', view('Loop', 'Text("Again")'));
  await assert.rejects(swiftSources(project, [], options()), /Duplicate view/);
  await create('Main.swift', 'import SwiftUI');
  await assert.rejects(swiftSources(project, [], options()), /View or App/);
});

test('disk cache detects same-size replacement, ignores dirty edits and drops removed files', async t => {
  const { project, create } = await app(t);
  const entry = await create('Main.swift', view('Screen', 'Detail()'));
  const detail = await create('Detail.swift', view('Detail', 'Text("One")'));
  const state = options();
  const first = await swiftSources(project, [], state);
  assert.match(first[1].source, /One/);
  const updated = await create('Replacement.txt', view('Detail', 'Text("Two")'));
  await fs.unlink(detail);
  await fs.rename(updated, detail);
  const second = await swiftSources(project, [], state);
  assert.match(second[1].source, /Two/);
  const overlays = [{ uri: { scheme: 'file', fsPath: detail }, isDirty: true, getText: () => view('Detail', 'Text("Dirty")') }];
  const dirty = await swiftSources(project, overlays, state);
  assert.match(dirty[1].source, /Dirty/);
  assert.equal(state.cache.has(detail), false);
  assert.ok(state.cache.has(entry));
  assert.match((await swiftSources(project, [], state))[1].source, /Two/);
  await fs.unlink(detail);
  assert.equal((await swiftSources(project, [], state)).length, 1);
  assert.equal(state.cache.has(detail), false);
});

test('focused preview keeps per-file, reachable byte, count and link constraints', async t => {
  const { project, create } = await app(t);
  const chunk = '\n//' + 'a'.repeat(430000);
  for (let i = 0; i < 5; i++) await create(i ? i + '.swift' : 'Main.swift', view('View' + i, 'View' + (i + 1) + '()') + chunk);
  await assert.rejects(swiftSources(project, [], options()), /2 MB/);
  await create('Main.swift', 'x'.repeat(524289));
  await assert.rejects(swiftSources(project, [], options()), /512 KB/);
  for (let i = 0; i < 129; i++) await create(i ? i + '.swift' : 'Main.swift', view('View' + i, 'View' + (i + 1) + '()'));
  await assert.rejects(swiftSources(project, [], options()), /128 Swift files/);
  await fs.link(project.entry, path.join(project.dir, 'Alias.swift'));
  await assert.rejects(swiftSources(project, [], options()), /regular/);
});

test('an optional cache does not change standard app entry behavior', async () => {
  const project = example('swiftui');
  const standard = await swiftSources(project);
  const opts = { cache: new Map() };
  const cached = await swiftSources(project, [], opts);
  assert.deepEqual(cached, standard);
  assert.equal(compile(cached).root.name, 'FocusApp');
  assert.equal(compile(await swiftSources(project, [], { ...opts, mode: 'focused' })).root.name, 'ContentView');
  assert.deepEqual(await swiftSources(project, [], opts), standard);
});

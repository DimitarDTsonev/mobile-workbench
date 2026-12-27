'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { layout, simple, normalizedSplit, issueList } = require('../src/workspace');
const manifest = require('../package.json');

test('workspace profiles resize either Studio column without flattening nested groups', () => {
  for (const mode of ['code','chat','debug','design','compare','external']) {
    const left = layout(mode, 1);
    const right = layout(mode, 2);
    assert.ok(simple(left));
    assert.deepEqual(left.groups, right.groups.reverse());
    assert.equal(left.groups[0].size + left.groups[1].size, 1);
  }
  assert.equal(layout('unknown', 1), undefined);
  assert.equal(layout('design', 3), undefined);
  assert.ok(!simple({orientation:0,groups:[{size:.5,groups:[]},{size:.5}]}));
  assert.ok(!simple({orientation:0,groups:[{size:1}]}));
});

test('project problem cards only expose diagnostics for the selected local project', () => {
  const dir = path.resolve('example');
  const row = { range: { start: {line:2} }, severity:0, message:'Missing property\ninternal trace' };
  const entry = name => [{scheme:'file',fsPath:path.join(dir,name)}, [row]];
  const rows = [entry('Focus/Main.swift'), entry('../example-other/Test.swift'), [{scheme:'http'}, [row]]];
  const result = issueList({dir}, rows);
  assert.equal(result.length, 1);
  assert.equal(result[0].message, 'Missing property');
  assert.equal(result[0].line, 3);
  assert.deepEqual(issueList({dir,sample:true},rows), []);
});

test('compiler matchers preserve drive letters and line numbers', () => {
  const [native,kotlin] = manifest.contributes.problemMatchers;
  for (const [pattern, line] of [
    [native, 'C:/app/lib/main.dart:42:6: Error: Expected a name'],
    [native, '/Work/Focus.swift:42:6: warning: Missing return'],
    [kotlin, 'e: file:///C:/app/MainActivity.kt:42:6 Missing name']
  ]) {
    const m = new RegExp(pattern.pattern.regexp).exec(line);
    assert.equal(m[pattern.pattern.line], '42');
    assert.equal(m[pattern.pattern.column], '6');
    assert.ok(m[pattern.pattern.message]);
  }
});

test('save pixel widths from VS Code and restore them as a relative split', () => {
  const snapshot = {orientation:0,groups:[{size:390},{size:610}]};
  const ratio = normalizedSplit(snapshot);
  assert.deepEqual(ratio, {orientation:0,groups:[{size:.39},{size:.61}]});
  assert.deepEqual(normalizedSplit(ratio), ratio);
  assert.equal(snapshot.groups[0].size, 390);
  for (const bad of [null, {}, [null, null], [{size:0},{size:1}], [{size:200},{size:50,groups:[{}]}]]) {
    assert.equal(normalizedSplit({orientation:1,groups:bad}), undefined);
  }
});

test('auto-hide only affects the active terminal of a successful Workbench process', async () => {
  const { Desktop } = require('../src/workspace');
  let started, finished, hidden = 0;
  const terminal = { name:'Mobile Workbench: Demo', processId:Promise.resolve(41), hide:() => hidden++ };
  const host = { window:{ activeTerminal:terminal }, languages:{ onDidChangeDiagnostics(){} },
    debug:{ onDidChangeActiveDebugSession(){}, onDidChangeBreakpoints(){} },
    tasks:{ onDidStartTaskProcess(fn){started=fn;}, onDidEndTaskProcess(fn){finished=fn;} } };
  const context = { subscriptions:[], workspaceState:{get:key => key === 'hideSuccessfulTasks'} };
  const desktop = new Desktop(context, host, () => undefined, () => {});
  async function simulate(processId, exitCode, type = 'mobileWorkbench') {
    const execution = {task:{definition:{type}, name:terminal.name}};
    started({execution,processId});
    finished({execution,exitCode});
    await Promise.resolve();
  }
  await simulate(41,1);
  await simulate(41,0,'unrelated');
  await simulate(43,0);
  assert.equal(hidden,0);
  await simulate(41,0);
  assert.equal(hidden,1);
  desktop.dispose();
});

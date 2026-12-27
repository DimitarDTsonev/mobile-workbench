'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lex, evaluate, split, argumentsOf } = require('../src/swift-values');

const value = (source, scope = {}) => evaluate(lex(source), name => Object.hasOwn(scope, name) ? scope[name] : undefined);
const words = tokens => tokens.map(t => t.value);

test('Swift groups preserve lines, Unicode, escaped strings, labels and operators', () => {
  const tokens = lex('/* outer /* nested */ */\r\n@State var брой = 1 // example\nTextField("a, \\"b\\"", text: $name) { брой += 1; брой -= 2 }');
  assert.deepEqual(words(tokens), ['@', 'State', 'var', 'брой', '=', '1', 'TextField', '(', '{']);
  assert.equal(tokens[0].line, 2);
  assert.equal(tokens.at(-1).line, 3);
  const args = argumentsOf(tokens[7].items);
  assert.equal(args[0].label, undefined);
  assert.equal(args[0].tokens[0].value, '"a, \\"b\\""');
  assert.equal(args[1].label, 'text');
  assert.equal(args[1].tokens[0].value, '$name');
  assert.deepEqual(split(tokens[8].items, ';').map(words), [['брой', '+=', '1'], ['брой', '-=', '2']]);
  assert.deepEqual(words(lex('0..<2, 1...4, 1.5, 2 >= 1 && x != y')), ['0', '..<', '2', ',', '1', '...', '4', ',', '1.5', ',', '2', '>=', '1', '&&', 'x', '!=', 'y']);
});

test('Focus Swift source lexes as a complete file and its actual timer formula counts down', () => {
  const file = path.join(__dirname, '../src/templates/swiftui/Focus/ContentView.swift');
  const tokens = lex(fs.readFileSync(file, 'utf8'));
  const content = tokens.find(t => t.value === '{').items;
  const formula = content.find(t => t.value === '{').items;
  for (const [seconds, label] of [[1500, '25:00'], [1499, '24:59'], [65, '01:05'], [0, '00:00']]) {
    const timerLabel = evaluate(formula, key => key === 'seconds' ? seconds : undefined);
    assert.equal(value('seconds == 1500 ? "25:00" : timerLabel', { seconds, timerLabel }), label);
  }
});

test('Swift arithmetic, conditionals and booleans use precedence and lazy evaluation', () => {
  assert.equal(value('-7 / 3 + 2 * (3 + 1)'), 6);
  assert.equal(value('0xFF - 0b10 + 0o10'), 261);
  assert.equal(value('3.5 / 2'), 1.75);
  assert.equal(value('4 <= 3 || (!false && 5 % 2 == 1)'), true);
  assert.equal(value('true ? false ? 1 : 2 : 3'), 2);
  assert.equal(value('false ? 1 : true ? 2 : 3'), 2);
  assert.equal(value('Int("5") ?? 12'), 5);
  assert.equal(value('Int("bad") ?? 12'), 12);
  assert.equal(value('min(10, max(abs(-3), 9))'), 9);
  assert.equal(value('self.count + 1', { count: 6 }), 7);
  for (const source of ['false && missing', 'true || missing', 'true ? "ok" : missing', 'false ? missing : "ok"', '42 ?? missing']) {
    assert.doesNotThrow(() => evaluate(lex(source), () => assert.fail('short-circuited variable')));
  }
});

test('Swift strings support nested interpolation and limited format conversion', () => {
  assert.equal(value('"Здравей, \\(name.uppercased())! \\(1 + 1)"', { name: 'Ива' }), 'Здравей, ИВА! 2');
  assert.equal(value('"\\(done ? "Yes" : "No") · \\(String(format: "%02d", 3))"', { done: true }), 'Yes · 03');
  assert.equal(value('"\\u{1F600}\\n\\t\\\\(count)"'), '😀\n\t\\(count)');
  assert.equal(value('"x😀".count'), 2);
  assert.equal(value('String(format: "%.2f%%", 3.125)'), '3.13%');
  assert.equal(value('key.lowercased().hasPrefix("a")', { key: 'ABC' }), true);
  assert.equal(value('"".isEmpty'), true);
});

test('Swift ranges and flat arrays remain bounded', () => {
  assert.deepEqual(value('0..<3'), [0, 1, 2]);
  assert.deepEqual(value('1...3'), [1, 2, 3]);
  assert.equal(value('[String]().isEmpty'), true);
  assert.deepEqual(value('[1, 2] + [3]'), [1, 2, 3]);
  assert.equal(value('[1, 2] == [1, 2]'), true);
  assert.equal(value('["x", "y"][1]'), 'y');
  assert.equal(value('[1, 2, 3].contains(2)'), true);
  assert.equal(value('["a", "b"].last'), 'b');
  assert.deepEqual(value('["a", "b"].indices'), [0, 1]);
  for (const source of ['0...256', '5..<3', '[1][1]', '[[1]]', '1 / 0', '1e1000', '1 + true', '1 ? 2 : 3']) {
    assert.throws(() => value(source));
  }
});

test('Reject host access, unknown functions, malformed tokens and excessive input', () => {
  for (const source of ['process.exit(1)', 'require("node:fs")', '"".constructor()', '"".__proto__', '[1].map(1)',
    'String(format: "%999d", 1)', '"\\(process.env)"', '"\\u{FFFFFF}"', 'x', 'a', '/*', '("abc")}', '"open',
    '"\\(1"', '3 ? 5', '()', '('.repeat(58), '!'.repeat(65) + 'true', '0 '.repeat(22001), 'x'.repeat(524289),
    '"'.concat('x'.repeat(16385), '"')]) {
    assert.throws(() => value(source, { x: () => 1, a: {} }));
  }
  assert.throws(() => value('\n\n1 * unknown'), /Line 3/);
  assert.throws(() => evaluate(undefined), /Missing Swift expression/);
});

test('Computed properties share work and nesting limits even when each expression is small', () => {
  const nested = lex('next');
  const doubling = lex('next + next');
  const run = (tokens, level) => level === 0 ? 1 : evaluate(tokens, () => run(tokens, level - 1));
  assert.throws(() => run(nested, 1000), /too complex/);
  assert.throws(() => run(doubling, 24), /too complex/);
  assert.equal(run(doubling, 3), 8);
});

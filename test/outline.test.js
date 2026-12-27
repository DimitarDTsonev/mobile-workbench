'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseLayout } = require('../src/outline');

function flat(nodes) {
  return nodes.flatMap(node => [node, ...flat(node.children)]);
}

const templates = {
  swiftui: 'Focus/ContentView.swift', compose: 'MainActivity.kt', flutter: 'lib/main.dart'
};
for (const [kind, relative] of Object.entries(templates)) {
  test(kind + ' resolves template rows, static colors and labels and updates on source changes', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/templates', kind, relative), 'utf8');
    const outline = parseLayout(kind, source);
    assert.equal(outline.nodes.length, 1);
    const nodes = flat(outline.nodes);
    const texts = nodes.map(node => node.text).filter(Boolean);
    assert.deepEqual(texts, ['TODAY', 'Focus', 'Focus session', '25:00', 'Start', 'My tasks',
      'Plan the day', '10 min', 'Design a screen', '25 min', 'Test on device', '15 min']);
    assert.equal(nodes.find(n => n.text === 'Start').alternate, 'Pause');
    assert.equal(nodes.filter(n => n.type === 'checkbox').length, 3);
    const card = nodes.find(n => n.style.background?.toLowerCase() === '#aef2cb');
    assert.equal(card.style.radius, 28);
    assert.deepEqual(card.style.padding, [22, 22, 22, 22]);
    const changed = parseLayout(kind, source.replace(/(["'])Focus\1/, '$1Моят ден$1').replace('Design a screen', 'New screen'));
    assert.equal(flat(changed.nodes).find(n => n.text === 'Моят ден').style.size, 42);
    assert.ok(flat(changed.nodes).some(n => n.text === 'New screen'));
    assert.ok(!flat(changed.nodes).some(n => n.text === 'Focus'));
  });
}

test('SwiftUI preserves sibling and stack order and skips comments, quoted samples and button actions', () => {
  const view = parseLayout('swiftui', String.raw`
    struct Greeting: View {
      var body: some View {
        VStack(spacing: 17) {
          // Text("не")
          Text("Здравей \"Ива\"").font(.title2).foregroundColor(.blue)
          /* Text("пак не") */
          HStack { Spacer(); Button("Да") { Text("callback") } }
        }.padding(.horizontal, 12).background(Color.black)
      }
    }
    #Preview { Greeting() }
  `);
  assert.equal(view.warnings.length, 0);
  assert.equal(view.nodes.length, 1);
  const stack = view.nodes[0];
  assert.deepEqual(stack.style, { gap: 17, padding: [0, 12, 0, 12], background: '#000000' });
  assert.equal(stack.children.length, 2);
  assert.equal(stack.children[0].text, 'Здравей "Ива"');
  assert.deepEqual(stack.children[0].style, { size: 22, color: '#007aff' });
  const row = stack.children[1];
  assert.equal(row.type, 'row');
  assert.equal(row.children[0].type, 'spacer');
  assert.equal(row.children[1].text, 'Да');
  assert.deepEqual(row.children[1].children, []);
});

test('common direct expressions work without a whole file or a compiler', () => {
  const kotlin = parseLayout('compose', 'Text(text = "Код", fontSize = 21.sp, color = Color(0xCC226644))');
  assert.equal(kotlin.nodes[0].text, 'Код');
  assert.deepEqual(kotlin.nodes[0].style, { color: '#226644CC', size: 21 });
  const dart = parseLayout('flutter', "Column(children:[Text('Едно'), SizedBox(height:8), Text('Две')])");
  assert.deepEqual(dart.nodes[0].children.map(n => n.text || n.style.height), ['Едно', 8, 'Две']);
});

test('arbitrary strings are data, and unrecognized colors and style expressions are ignored', () => {
  const outline = parseLayout('swiftui', 'Text("<img src=x>").background("url(file:///test)")');
  assert.equal(outline.nodes[0].text, '<img src=x>');
  assert.deepEqual(outline.nodes[0].style, {});
  assert.equal(JSON.stringify(outline).includes('url('), false);
  const unknown = parseLayout('compose', 'Text(variableName)');
  assert.equal(unknown.nodes[0].text, '…');
  assert.ok(unknown.warnings.length);
});

test('unsupported widgets report omitted details while keeping visible static children', () => {
  const view = parseLayout('flutter', "FancyWidget(child: Text('Поздрав' + ' от телефона'))");
  assert.equal(view.nodes[0].text, 'Поздрав от телефона');
  assert.ok(view.warnings.length);
  const avatar = parseLayout('swiftui', 'Image(systemName: "person.crop.circle")');
  assert.equal(avatar.nodes[0].type, 'image');
});

test('unsupported, incomplete, deeply nested and oversized source return useful diagnostics', () => {
  for (const source of ['import SwiftUI', 'VStack { Text("OK")', '('.repeat(100), 'x'.repeat(160001),
    'struct A: View { var body: some View { VStack { A(); A() } } }']) {
    const outline = parseLayout('swiftui', source);
    assert.ok(outline.warnings.length > 0);
    assert.doesNotThrow(() => JSON.stringify(outline));
  }
});

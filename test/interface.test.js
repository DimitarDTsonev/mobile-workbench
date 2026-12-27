'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const { language, setLanguage } = require('../src/i18n');
const { parseLayout } = require('../src/outline');
const { profiles } = require('../media/devices');
const manifest = require('../package.json');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('localization follows the live preference and preserves project text', () => {
  const view = () => parseLayout('swiftui', 'Text("Документ")');
  try {
    assert.equal(language(), 'en');
    assert.match(parseLayout('swiftui', '').warnings[0], /No supported/);
    setLanguage('bg');
    assert.match(parseLayout('swiftui', '').warnings[0], /Няма разпознати/);
    assert.equal(view().nodes[0].text, 'Документ');
    setLanguage('unknown');
    assert.equal(language(), 'en');
    assert.equal(view().nodes[0].text, 'Документ');
  } finally { setLanguage('en'); }
});

test('VS Code contributions include translations, four themes and every handset', () => {
  const fallback = require('../package.nls.json');
  const bg = require('../package.nls.bg.json');
  for (const [,key] of JSON.stringify(manifest.contributes).matchAll(/"%([\w.]+)%"/g)) {
    assert.ok(fallback[key] && bg[key], key);
  }
  const themes = manifest.contributes.themes;
  for (const type of ['vs', 'vs-dark']) assert.ok(themes.filter(t => t.uiTheme === type).length >= 2);
  for (const theme of themes) assert.equal(JSON.parse(read(theme.path)).name, theme.label);
  const props = manifest.contributes.configuration.properties;
  assert.equal(props['mobileWorkbench.language'].default, 'en');
  assert.deepEqual(props['mobileWorkbench.device'].enum, Object.keys(profiles));
});

test('studio text, tooltips and script strings have Bulgarian translations', () => {
  const html = read('media/index.html');
  const locale = read('media/locale.js');
  const dictionary = JSON.parse(locale.match(/const translations = (\{[\s\S]*?\n\});/)[1]);
  const check = key => assert.ok(Object.hasOwn(dictionary, key) && dictionary[key].trim(), key);
  for (const [,key] of html.matchAll(/(?:title|aria-label|alt)="([^"]+)"/g)) check(key);
  for (const [,key] of html.matchAll(/>([^<>]+)</g)) {
    const value = key.trim();
    if (/^[A-Z]/.test(value) && !/^(?:Mobile Workbench|Mobile|Workbench|English|SwiftUI|Compose|Flutter|Midnight|Nordic|Cloud|Linen|Text|Expo Go|React Native · Expo|VS Code Marketplace|Cloudflare Pages ↗|Expo Submit ↗|Apple ↗)$/.test(value)) check(value);
  }
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const [,file] of html.matchAll(/src="\{\{base\}\}\/(.+?\.js)"/g)) {
    const code = read('media/' + file);
    new vm.Script(code, { filename: file });
    for (const [,key] of code.matchAll(/\btr\('([^']+)'\)/g)) check(key);
  }
});

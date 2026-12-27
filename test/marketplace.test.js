'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { checkRelease, inputs } = require('../scripts/marketplace');
const pkg = require('../package.json');

test('only the intended publisher, repository and matching release tag pass validation', () => {
  const tag = 'v' + pkg.version;
  checkRelease(pkg, tag);
  for (const other of ['', 'v0.0.1', pkg.version, tag + '-beta', tag + '/more']) {
    assert.throws(() => checkRelease(pkg, other));
  }
  for (const change of [{ publisher: 'local-tools' }, { repository: { url: 'https://example.org' } },
    { name: 'another-project' }, { dependencies: { runtime: '*' } }]) {
    assert.throws(() => checkRelease({ ...pkg, ...change }, tag));
  }
});

test('published files contain the linked guides, screenshots, template assets and license', async () => {
  const { extension, development } = await inputs();
  const files = new Set([...extension, ...development]);
  assert.equal(files.size, extension.length + development.length);
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'media/icon.png', 'vendor/qrcode.js',
    'src/templates/compose/gradle/wrapper/gradle-wrapper.jar', 'docs/phones.png', 'docs/focus.png']) {
    assert.ok(extension.includes(file), file);
  }
  for (const file of ['.github/workflows/publish.yml', 'package-lock.json', 'scripts/marketplace.js']) {
    assert.ok(development.includes(file) && !extension.includes(file), file);
  }
  for (const file of files) {
    assert.doesNotMatch(file, /(^|\/)(?:node_modules|\.work|dist|\.env|\.git|my-app|my-swiftui|focus-swiftui|focus-flutter)(\/|$)|\.(?:apk|ipa|log|mobileconfig|pem|vsix)$/i);
    if (!file.endsWith('.md')) continue;
    const text = await fs.readFile(path.join(__dirname, '..', file), 'utf8');
    for (const [, target] of text.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:https?:|#)/.test(target)) continue;
      const local = path.posix.join(path.posix.dirname(file), target.split('#')[0]);
      assert.ok(files.has(local), file + ' links to missing ' + local);
    }
  }
});

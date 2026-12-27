'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { HomeLink } = require('../src/home-link');
const { homeAssets, publicIcon } = require('../src/home-screen');
const { webClipProfile, addWebClipDownload } = require('../src/web-clip');

const token = 'A_-5'.repeat(8);
const url = 'http://192.168.10.1:1024/' + token + '/';
const key = dir => new HomeLink({}, { kind: 'swiftui', dir }).key;
const icon = readFileSync(path.resolve(__dirname, '../media/icon.png'));
const app = { name: 'Focus', icon, url, projectKey: key('private-project') };

function strings(xml, field) {
  const pattern = new RegExp('<key>' + field + '</key>\\s*<string>([^<]*)</string>', 'g');
  return [...xml.matchAll(pattern)].map(match => match[1]);
}

test('one removable full-screen Web Clip points to the app with its sanitized name and PNG', () => {
  const note = Buffer.from([0,0,0,4,116,69,88,116,80,73,73,33,0,0,0,0]);
  const annotated = Buffer.concat([icon.subarray(0, 33), note, icon.subarray(33)]);
  const xml = webClipProfile({ ...app, icon: annotated, name: ' Тест 🕒\0\u202e</string><key>&"\'\uffff\ud800' });
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.equal(xml.match(/<array>/g).length, 1);
  assert.equal(xml.match(/<dict>/g).length, 2);
  assert.deepEqual(strings(xml, 'PayloadType'), ['Configuration', 'com.apple.webClip.managed']);
  assert.equal(xml.match(/<key>PayloadVersion<\/key>\s*<integer>1<\/integer>/g).length, 2);
  assert.deepEqual(strings(xml, 'Label'), ['Тест 🕒 &lt;/string&gt;&lt;key&gt;&amp;&quot;&apos;\ufffd\ufffd']);
  assert.deepEqual(strings(xml, 'URL'), [url]);
  assert.equal(xml.split(token).length, 2);
  assert.match(xml, /<key>FullScreen<\/key>\s*<true\/>/);
  assert.match(xml, /<key>IsRemovable<\/key>\s*<true\/>/);
  assert.doesNotMatch(xml, /PayloadRemovalDisallowed|IgnoreManifestScope|private-project/);
  assert.ok(!xml.includes(app.projectKey));
  const encoded = xml.match(/<key>Icon<\/key>\s*<data>([^<]+)<\/data>/)[1];
  assert.deepEqual(Buffer.from(encoded, 'base64'), publicIcon(icon).bytes);
  assert.throws(() => webClipProfile({ ...app, icon: Buffer.alloc(20) }), /PNG/);
});

test('profile and clip identifiers follow the project across edits, reinstalls and new links', () => {
  function identity(input) {
    const xml = webClipProfile(input);
    return [...strings(xml, 'PayloadIdentifier'), ...strings(xml, 'PayloadUUID')];
  }
  const ids = identity(app);
  assert.equal(new Set(ids).size, 4);
  for (const id of ids.slice(0, 2)) assert.match(id, /^[a-z]+(\.[a-z0-9-]+)+$/);
  for (const uuid of ids.slice(2)) assert.match(uuid, /^[a-f0-9]{8}(-[a-f0-9]{4}){2}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(webClipProfile(app), webClipProfile(app));
  assert.deepEqual(identity({ ...app, name: 'New', url: 'http://10.1.1.1:65535/' + 'Z'.repeat(32) + '/' }), ids);
  const other = identity({ ...app, projectKey: key('other-project') });
  assert.equal(new Set([...ids, ...other]).size, 8);
  assert.throws(() => webClipProfile({ ...app, projectKey: '' }));
});

test('profiles require a canonical local Home Screen URL', () => {
  for (const invalid of [undefined, url + 'file', url + '?a=1', url + '#a', url.slice(0, -1), url + '\n',
    url.replace('http:', 'https:'), url.replace('192.', 'user@192.'), url.replace('192.168.10.1', '8.8.8.8'),
    url.replace(':1024', ':1023'), url.replace(':1024', ':65536'), url.replace(':1024', ':01024'),
    url.replace(token, token.slice(1)), url.replace(token, '../' + token), url.replace(token, '<'.repeat(32))]) {
    assert.throws(() => webClipProfile({ ...app, url: invalid }), /Invalid Home Screen link/);
  }
});

test('a different session token cannot publish a profile into the active preview', () => {
  const home = homeAssets(app, 'Z'.repeat(32));
  const before = [...home.files.keys()];
  assert.throws(() => addWebClipDownload(home, url, app, app.projectKey), /Invalid Home Screen link/);
  assert.deepEqual([...home.files.keys()], before);
});

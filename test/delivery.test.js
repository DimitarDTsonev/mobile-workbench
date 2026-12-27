'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { snapshot, validateSelection, commitSnapshot, api, changes } = require('../src/publish');
const { matchesWorkflow, cloudAction } = require('../src/ios-cloud');
const { Delivery, apkPath, expiryDate } = require('../src/delivery');

async function app(t, kind = 'swiftui') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-phone-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const project = { dir, kind };
  const host = { workspace: { isTrusted: true, workspaceFolders: [{ uri: { scheme: 'file', fsPath: dir } }] },
    window: { showTextDocument() {} }, env: {}, Uri: { file: f => f } };
  if (kind !== 'compose') await cloudAction(project, 'prepare', {}, host);
  async function add(name, value = 'file') {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, value);
    return file;
  }
  return { project, add };
}

test('device snapshots select only app sources and stock workflow, preserving captured bytes', async t => {
  const { project, add } = await app(t);
  const a = await add('Focus/App.swift', 'import SwiftUI');
  const required = ['Focus/App.swift', 'Focus.xcodeproj/project.pbxproj', 'Focus.xcodeproj/xcshareddata/xcschemes/Focus.xcscheme',
    'Focus/Assets.xcassets/Contents.json', '.github/workflows/ios-device.yml'];
  for (const name of required.slice(1, -1)) await add(name);
  for (const name of ['.env', '.github/workflows/custom.yml', '.git/config', 'secret.plist', 'build/App.swift', 'Session.p12',
    'App.mobileprovision', 'Token.json', 'GoogleService-Info.plist', 'credentials.swift', 'docs/readme.md']) await add(name);
  const privateItem = await add('MyFile.swift');
  await fs.link(privateItem, path.join(project.dir, 'other.swift'));
  const files = await snapshot(project, matchesWorkflow);
  assert.deepEqual(files.map(f => f.path).sort(), required.sort());
  validateSelection(project, files);
  await fs.writeFile(a, 'something else');
  assert.equal(files.find(f => f.path === 'Focus/App.swift').bytes.toString(), 'import SwiftUI');
  assert.throws(() => validateSelection(project, files.filter(f => !f.path.endsWith('.yml'))));
  await add('.github/workflows/ios-device.yml', 'name: edited');
  await assert.rejects(snapshot(project, matchesWorkflow), /workflow/);
});

test('Flutter snapshot keeps only supported files and rejects embedded private keys', async t => {
  const { project, add } = await app(t, 'flutter');
  for (const name of ['pubspec.yaml', 'lib/main.dart', 'ios/Runner/Info.plist', 'lib/firebase_options.dart', 'ios/Flutter/Generated.xcconfig', 'ios/Runner/GeneratedPluginRegistrant.m', 'docs/secret.png', 'assets/photo.png']) await add(name);
  const files = await snapshot(project, matchesWorkflow);
  assert.equal(files.length, 5);
  validateSelection(project, files);
  assert.throws(() => validateSelection(project, files.filter(f => !f.path.endsWith('.dart'))));
  await add('lib/key.dart', '-----BEGIN PRIVATE KEY-----');
  await assert.rejects(snapshot(project, matchesWorkflow), /credentials/);
});

test('snapshot commits reviewed bytes to dedicated private repo, updates only unchanged private head', async () => {
  const repo = 'tester/focus';
  const info = { id: 17, full_name: repo, private: true, default_branch: 'main' };
  const files = [{ path: 'image.png', bytes: Buffer.from([255, 0]) }, { path: 'a.swift', bytes: Buffer.from('Hello') }];
  let head = 'a'.repeat(40);
  const log = [];
  const call = async (route, body, method) => {
    log.push({ route, body, method });
    if (route === '/user/repos' || route === '/repos/' + repo) return info;
    if (route.endsWith('/git/ref/heads/main')) return { object: { sha: head } };
    if (route.endsWith('/git/commits/' + head)) return { sha: head, tree: { sha: 'c'.repeat(40) } };
    if (route.endsWith('/git/trees/' + 'c'.repeat(40) + '?recursive=1')) return { sha: 'c'.repeat(40), tree: [], truncated: false };
    if (route.endsWith('/git/refs/heads/main')) return { object: { sha: body.sha } };
    return { sha: 'b'.repeat(40) };
  };
  const saved = await commitSnapshot(call, repo, files);
  assert.deepEqual(log[0].body, { name: 'focus', private: true, auto_init: true });
  assert.equal(log[2].body.encoding, 'base64');
  assert.equal(log[3].body.tree[1].content, 'Hello');
  assert.equal(log.at(-1).method, 'PATCH');
  assert.equal(log.at(-1).body.force, false);
  assert.equal(saved.commit, 'b'.repeat(40));
  await assert.rejects(commitSnapshot(call, repo, files, saved), /changed/);
  head = saved.commit;
  await commitSnapshot(call, repo, files, saved);
  info.private = false;
  await assert.rejects(commitSnapshot(call, repo, files, saved), /changed/);
  assert.equal(log.at(-1).body, undefined);
});

test('upload API never redirects credentials or includes response body in errors', async () => {
  const call = api({ accessToken: 'example' }, async (url, opts) => {
    assert.equal(url, 'https://api.github.com/user');
    assert.equal(opts.redirect, 'error');
    return { status: 403, ok: false, text: () => 'example' };
  });
  await assert.rejects(call('/user'), error => /403/.test(error.message) && !error.message.includes('example'));
});

test('delivery restricts package types and keeps paths private and detects replaced packages', async t => {
  const { project, add } = await app(t, 'compose');
  const delivery = new Delivery({ workspaceState: { get() {} } }, project, () => {});
  assert.equal(apkPath(project), path.join(project.dir, 'app/build/outputs/apk/debug/app-debug.apk'));
  assert.ok(apkPath({ ...project, kind: 'flutter' }).endsWith('app-debug.apk'));
  assert.equal(apkPath({ ...project, sample: true }), undefined);
  const apk = await add('release.apk', Buffer.from([80,75,3,4,0]));
  await assert.rejects(delivery.savePackage(apk, 'ios', 'picked'));
  await delivery.savePackage(apk, 'android', 'picked');
  const state = await delivery.state();
  assert.deepEqual(state.packages.android, { name: 'release.apk', size: 5, source: 'picked' });
  assert.equal((await delivery.checkedPackage('android')).file, apk);
  await fs.appendFile(apk, 'changed');
  await assert.rejects(delivery.checkedPackage('android'), /changed/);
  assert.equal(expiryDate('2028-02-29'), '2028-02-29');
  assert.equal(expiryDate('2027-02-29'), undefined);
});

test('cloud selection is cleared after changing repositories and does not erase the downloaded file', async t => {
  const { project, add } = await app(t);
  const local = await add('download.ipa', Buffer.from([80,75,3,4,0]));
  const saved = { repository: 'tester/app', branch: 'main', runId: 123, ipa: local };
  const ctx = { workspaceState: { get: key => key.startsWith('mobileWorkbench.ios.') ? saved : undefined } };
  const delivery = new Delivery(ctx, project, () => {});
  await delivery.savePackage(local, 'ios', 'cloud');
  assert.equal((await delivery.state()).packages.ios.name, 'download.ipa');
  delete saved.ipa;
  delete saved.runId;
  saved.repository = 'tester/different';
  assert.equal((await delivery.state()).packages.ios, undefined);
  await assert.rejects(delivery.checkedPackage('ios'), /Select/);
  assert.ok((await fs.stat(local)).isFile());
});

test('GitHub sign-in and file upload require two independent approvals, with only the workflow preselected', async t => {
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const entry = require.resolve('../src/publish');
  const local = createRequire(entry);
  const { project, add } = await app(t, 'flutter');
  project.name = 'project';
  await add('lib/main.dart');
  await add('pubspec.yaml');
  await add('assets/ignored.png', 'DO NOT SEND');
  const saved = new Map(), requests = [], logins = [];
  const ctx = { workspaceState: { get: key => saved.get(key), update: (key, value) => saved.set(key, value) } };
  const context = {
    module: {}, Buffer, AbortSignal,
    require(id) {
      if (id === 'vscode') return { ProgressLocation: {}, window: {
        showQuickPick(items) {
          assert.deepEqual(Array.from(items).filter(i => i.picked).map(i => i.label), ['.github/workflows/ios-device.yml']);
          return items.filter(i => !i.label.endsWith('.png'));
        },
        showInputBox() { return 'focus'; },
        showInformationMessage() {},
        withProgress(_, fn) { return fn(); }
      } };
      if (id === './ios-cloud') return { ...local(id), githubSession() {
        logins.push('login');
        return { accessToken: 'test-secret' };
      } };
      if (id === './actions') return { confirm: () => approvals.shift() };
      return local(id);
    },
    fetch(url, opts) {
      const route = new URL(url).pathname;
      requests.push({ route, body: opts.body });
      const response = {
        '/user': { login: 'owner' },
        '/user/repos': { private: true, id: 33, full_name: 'owner/focus', default_branch: 'main' },
        '/repos/owner/focus/git/ref/heads/main': { object: { sha: 'a'.repeat(40) } },
        '/repos/owner/focus/git/refs/heads/main': { object: { sha: 'b'.repeat(40) } }
      }[route] || { sha: 'b'.repeat(40) };
      return { ok: true, json: () => response };
    }
  };
  vm.runInNewContext(await fs.readFile(entry, 'utf8'), context, { filename: entry });
  const approve = () => context.module.exports.publish(project, ctx);
  let approvals = [false];
  await approve();
  assert.equal(logins.length + requests.length, 0);
  approvals = [true, false];
  await approve();
  assert.equal(logins.length, 1);
  assert.deepEqual(requests.map(r => r.route), ['/user']);
  assert.equal(saved.size, 0);
  approvals = [true, true];
  await approve();
  assert.equal(requests.filter(r => r.route === '/user/repos').length, 1);
  assert.ok(!JSON.stringify(requests).includes('DO NOT SEND'));
  assert.ok(!JSON.stringify([...saved]).includes('test-secret'));
  const info = await require('../src/ios-cloud').cloudInfo(project, ctx);
  assert.equal(info.repository, 'owner/focus');
  assert.equal(info.sha, 'b'.repeat(40));
});

test('project ignore files support nested and root rules, recursive globs, classes, escaped names and negation', async t => {
  const { project, add } = await app(t);
  await add('.gitignore', [
    '# ignored comment', '/Local.swift', 'Draft?.swift', 'Box/**/Dev*.swift', 'Ignore/',
    'Box/**/*.plist', 'Test[0-9].swift', '\\#Example.swift', '\\!Demo.swift', '*Backup.swift   ',
    'Admin/**', '!Admin/Open.swift', '!Ignore/NotRestored.swift'
  ].join('\r\n'));
  await add('Box/.gitignore', '!Public.plist\nNested/*.swift\n!Nested/Visible.swift\n');
  const excluded = ['Local.swift', 'Draft5.swift', 'Box/Dev.swift', 'Box/a/b/DevFix.swift',
    'Ignore/NotRestored.swift', 'Box/Config.plist', 'Box/X/More.plist', 'Test9.swift',
    '#Example.swift', '!Demo.swift', 'Admin/Other.swift', 'Box/Nested/Test.swift', 'SomeBackup.swift'];
  const expected = ['Sibling/Local.swift', 'Box/Public.plist', 'Box/Nested/Visible.swift',
    'Admin/Open.swift', 'Sibling/Nested/Test.swift', 'Box/TestS.swift', 'Box/Draft22.swift'];
  for (const name of excluded) await add(name, '-----BEGIN PRIVATE KEY-----');
  for (const name of expected) await add(name);
  const files = await snapshot(project, matchesWorkflow);
  assert.deepEqual(files.map(f => f.path).sort(), ['.github/workflows/ios-device.yml', ...expected].sort());
  await fs.appendFile(path.join(project.dir, '.gitignore'), '\n.github/workflows/\n');
  await assert.rejects(snapshot(project, matchesWorkflow), /excluded by .gitignore/);
  await add('.gitignore', 'S[[:digit:]].swift\n');
  await assert.rejects(snapshot(project, matchesWorkflow), { code: 'USE_EXISTING_REPOSITORY' });
});

test('quick upload refuses links to ignore files, embedded configuration secrets, nested repositories and oversized assets', async t => {
  const { project, add } = await app(t, 'flutter');
  const file = await add('lib/main.dart', 'const apiKey = "sample-value-012345";');
  await assert.rejects(snapshot(project, matchesWorkflow), /Possible credentials/);
  await add('lib/main.dart', 'class User {}');
  await add('ios/App.plist', '<key>ClientSecret</key><string>sample12345</string>');
  await assert.rejects(snapshot(project, matchesWorkflow), /Possible credentials/);
  await add('.gitignore', 'ios/\n');
  const oversized = await add('assets/picture.png', Buffer.alloc(4 * 1024 * 1024 + 1));
  await assert.rejects(snapshot(project, matchesWorkflow), { code: 'USE_EXISTING_REPOSITORY' });
  await fs.unlink(oversized);
  await add('lib/module/.git', 'example');
  await assert.rejects(snapshot(project, matchesWorkflow), /Nested Git/);
  await fs.link(file, path.join(project.dir, 'lib/.gitignore'));
  await assert.rejects(snapshot(project, matchesWorkflow), /safely apply/);
});

test('private update compares immutable tree entries and sends only new bytes after checking the head again', async () => {
  const { createHash } = require('node:crypto');
  const sha = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  const repo = 'tester/focus';
  const base = '/repos/' + repo;
  const previous = { repository: repo, id: 17, branch: 'main', commit: 'a'.repeat(40) };
  const top = 'b'.repeat(40);
  const image = Buffer.from([255, 0, 3, 4]);
  const files = [
    { path: 'image.png', bytes: image },
    { path: 'update.swift', bytes: Buffer.from('new text') },
    { path: 'added.swift', bytes: Buffer.from('new file') }
  ];
  const entries = [
    { path: 'image.png', mode: '100644', type: 'blob', sha: sha(image) },
    { path: 'update.swift', mode: '100644', type: 'blob', sha: sha(Buffer.from('old text')) },
    { path: 'removed.swift', mode: '100644', type: 'blob', sha: sha(Buffer.from('old file')) }
  ];
  const diff = changes(files, new Map(entries.map(e => [e.path, e.sha])));
  assert.deepEqual(diff, { added: ['added.swift'], modified: ['update.swift'], removed: ['removed.swift'], unchanged: ['image.png'], bytes: 16 });
  const uploads = [];
  let truncated = false, changeHead = false, heads = 0;
  const call = async (route, body) => {
    if (route === base) return { full_name: repo, id: 17, default_branch: 'main', private: true };
    if (route === base + '/git/ref/heads/main') {
      heads++;
      return { object: { sha: changeHead && heads > 1 ? 'd'.repeat(40) : previous.commit } };
    }
    if (route === base + '/git/commits/' + previous.commit) return { sha: previous.commit, tree: { sha: top } };
    if (route === base + '/git/trees/' + top + '?recursive=1') return { sha: top, tree: entries, truncated };
    uploads.push({ route, body });
    if (route.endsWith('/git/refs/heads/main')) return { object: { sha: body.sha } };
    return { sha: 'c'.repeat(40) };
  };
  truncated = true;
  await assert.rejects(commitSnapshot(call, repo, files, previous), /changed/);
  truncated = false;
  heads = 0;
  changeHead = true;
  await assert.rejects(commitSnapshot(call, repo, files, previous), /changed/);
  assert.equal(uploads.length, 0);
  changeHead = false;
  await commitSnapshot(call, repo, files, previous);
  assert.equal(uploads[0].route, base + '/git/trees');
  assert.equal(uploads[0].body.tree[0].sha, sha(image));
  assert.equal(uploads[0].body.tree[0].content, undefined);
  assert.equal(uploads[0].body.tree[1].content, 'new text');
  assert.equal(uploads[0].body.tree[2].content, 'new file');
  assert.equal(uploads.some(row => row.route.endsWith('/git/blobs')), false);
  assert.equal(uploads.at(-1).body.force, false);
  assert.ok(!JSON.stringify(uploads).includes('removed.swift'));
  uploads.length = 0;
  entries.splice(1);
  assert.deepEqual(await commitSnapshot(call, repo, files.slice(0, 1), previous), previous);
  assert.equal(uploads.length, 0);
});

test('reviewing removals can be cancelled at the file list and at the final modal with no remote changes', async t => {
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const entry = require.resolve('../src/publish');
  const local = createRequire(entry);
  const { project, add } = await app(t, 'flutter');
  project.name = 'project';
  await add('lib/main.dart');
  await add('pubspec.yaml');
  await add('assets/ignored.png', 'DO NOT SEND');
  await add('.gitignore', 'assets/ignored.png\n');
  const previous = { repository: 'owner/focus', id: 33, branch: 'main', commit: 'a'.repeat(40) };
  const ctx = { workspaceState: { get: () => previous, update: () => assert.fail('Unexpected local modification') } };
  const modals = [], lists = [];
  let proceed = false;
  const context = {
    module: {}, Buffer, AbortSignal,
    require(id) {
      if (id === 'vscode') return { ProgressLocation: {}, window: {
        showQuickPick(items, options) {
          if (options.canPickMany) {
            assert.ok(!items.some(row => row.label.includes('ignored.png')));
            return items;
          }
          lists.push(items);
          return proceed ? items[0] : undefined;
        },
        showInputBox() { return 'focus'; },
        withProgress() { assert.fail('Unexpected upload'); }
      } };
      if (id === './ios-cloud') return { ...local(id), githubSession: () => ({ accessToken: 'test-secret' }) };
      if (id === './actions') return { confirm: (title, detail, label) => {
        modals.push({ title, detail, label });
        return label === 'Continue to GitHub';
      } };
      return local(id);
    },
    fetch(url, opts) {
      assert.equal(opts.method, 'GET');
      const route = new URL(url).pathname;
      const response = {
        '/user': { login: 'owner' },
        '/repos/owner/focus': { private: true, id: 33, full_name: 'owner/focus', default_branch: 'main' },
        '/repos/owner/focus/git/ref/heads/main': { object: { sha: previous.commit } },
        ['/repos/owner/focus/git/commits/' + previous.commit]: { sha: previous.commit, tree: { sha: 'b'.repeat(40) } },
        ['/repos/owner/focus/git/trees/' + 'b'.repeat(40)]: { sha: 'b'.repeat(40), truncated: false, tree: [
          { type: 'blob', mode: '100644', path: 'old.swift', sha: 'd'.repeat(40) },
          { type: 'blob', mode: '100644', path: 'lib/main.dart', sha: 'c'.repeat(40) }
        ] }
      }[route];
      assert.ok(response);
      return { ok: true, json: () => response };
    }
  };
  vm.runInNewContext(await fs.readFile(entry, 'utf8'), context, { filename: entry });
  await context.module.exports.publish(project, ctx);
  assert.equal(lists.length, 1);
  assert.ok(lists[0].some(row => row.description === 'Remove' && row.label === 'old.swift'));
  assert.ok(lists[0].some(row => row.description === 'Change' && row.label === 'lib/main.dart'));
  assert.ok(lists[0].some(row => row.description === 'Add' && row.label === 'pubspec.yaml'));
  assert.equal(modals.length, 1);
  proceed = true;
  await context.module.exports.publish(project, ctx);
  assert.equal(modals.length, 3);
  assert.match(modals.at(-1).detail, /old\.swift/);
  assert.equal(modals.at(-1).label, 'Upload and remove 1');
});

test('Flutter quick upload includes local package roots and ignores unrelated source folders', async t => {
  const { project, add } = await app(t, 'flutter');
  const eligible = ['pubspec.yaml', 'lib/main.dart', 'packages/timer/pubspec.yaml', 'packages/timer/lib/api.dart',
    'modules/clock/pubspec.yaml', 'modules/clock/assets/icon.png', 'modules/clock/ios/Classes/SwiftPlugin.swift'];
  for (const name of eligible) await add(name);
  await add('modules/clock/.gitignore', 'lib/local.dart\n');
  await add('modules/clock/lib/local.dart', '-----BEGIN PRIVATE KEY-----');
  await add('packages/timer/test/test.dart');
  await add('examples/other/pubspec.yaml');
  await add('vendor/package/lib/file.dart');
  const files = await snapshot(project, matchesWorkflow);
  assert.deepEqual(files.map(item => item.path).sort(), ['.github/workflows/ios-device.yml', ...eligible].sort());
  validateSelection(project, files);
});

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setLanguage } = require('../src/i18n');
const { createNative } = require('../src/native-projects');
const { safeFile, inspectField, changeField, editSetting, validValue, review } = require('../src/release-metadata');
const { artwork, exportArtwork } = require('../src/release-artwork');
const { releaseState, releaseAction, updateHistory, history, resolveOutput, routes } = require('../src/release');

async function app(t, kind = 'compose') {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-release-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const project = await createNative(parent, 'sample', kind);
  const files = new Map();
  const context = { workspaceState: { get: (name, fallback) => files.get(name) || fallback, update: (name, value) => files.set(name, value) } };
  const host = {
    env: {}, Uri: { file: f => f, parse: url => url },
    workspace: { isTrusted: true, workspaceFolders: [{ uri: { scheme: 'file', fsPath: parent } }] }, window: {}
  };
  return { parent, project, context, host };
}

test('template checks show release issues and avoid turning basic metadata detection into signing verification', async t => {
  for (const kind of ['compose', 'flutter', 'swiftui']) {
    const { project, context } = await app(t, kind);
    const result = await releaseState(project, context);
    assert.equal(result.review.rows.length, kind === 'flutter' ? 1 : 3);
    assert.ok(result.review.rows.every(row => row.value));
    assert.equal(result.review.rows.filter(row => row.placeholder).length, kind === 'flutter' ? 0 : 1);
    assert.equal(result.review.checks.filter(row => row.label.includes('Signing') && row.detected).length, 0);
    assert.equal(result.libraries.length >= 10, true);
    assert.equal((await releaseState({ ...project, sample: true }, context)).review, undefined);
  }
  assert.equal(await releaseState({ kind: 'web' }, {}), undefined);
  for (const url of Object.values(routes)) assert.match(url, /^https:\/\//);
});

test('release edits preserve CRLF, iOS Debug/Release and Android namespace, and reject computed or ambiguous fields', () => {
  const apple = 'PRODUCT_BUNDLE_IDENTIFIER = "org.example.demo";\r\nPRODUCT_BUNDLE_IDENTIFIER = org.example.demo;\r\n';
  assert.equal(changeField('iosId', apple, 'org.user.app'), apple.replaceAll('org.example.demo', 'org.user.app'));
  assert.equal(inspectField('iosId', apple + 'PRODUCT_BUNDLE_IDENTIFIER = other.demo;'), undefined);
  assert.equal(inspectField('iosId', apple + 'isa = PBXNativeTarget;\nisa = PBXNativeTarget;'), undefined);
  const android = 'android {\r\n  namespace = "org.example.demo"\r\n  applicationId = "org.example.demo" // saved\r\n}';
  assert.equal(changeField('androidId', android, 'com.company.app'), android.replace('applicationId = "org.example.demo"', 'applicationId = "com.company.app"'));
  assert.equal(changeField('androidName', "    versionName '1.0'", '1.1'), "    versionName '1.1'");
  assert.equal(changeField('androidCode', '    versionCode 5', '20'), '    versionCode 20');
  assert.equal(inspectField('androidCode', 'versionCode = project.version'), undefined);
  assert.equal(inspectField('androidName', 'versionName = "1.0" + variant'), undefined);
  assert.equal(validValue('androidCode', '2100000001'), false);
  assert.equal(validValue('iosId', 'foo.bar"; shell'), false);
  assert.equal(validValue('androidId', 'abc.def-ghi'), false);
  assert.equal(validValue('iosId', 'abc.def-ghi'), true);
  assert.equal(validValue('constructor', 'abc'), false);
  assert.equal(changeField('flutterVersion', 'name: test\nversion: 1.0.0+1 # ok\n', '2.0.1+2'), 'name: test\nversion: 2.0.1+2 # ok\n');
  assert.throws(() => changeField('flutterVersion', 'version: 1.0.0+4', '2.0.0+0'));
});

test('permission reports show names only. Keys, team identifiers, permission prompts and project bodies stay private', async t => {
  const { project } = await app(t, 'swiftui');
  const pbx = path.join(project.dir, 'Focus.xcodeproj/project.pbxproj');
  await fs.appendFile(pbx, '\nDEVELOPMENT_TEAM = PRIVATEABC123;\nINFOPLIST_KEY_NSCameraUsageDescription = "private text";\n');
  await fs.writeFile(path.join(project.dir, 'Focus/Info.plist'), '<key>NSLocationWhenInUseUsageDescription</key><string>hidden</string>');
  const report = await review(project);
  assert.deepEqual(report.permissions, ['NSCameraUsageDescription', 'NSLocationWhenInUseUsageDescription']);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATEABC123|private text|hidden/);
  const other = await app(t);
  await fs.appendFile(path.join(other.project.dir, 'app/build.gradle.kts'), '\nsigningConfig = signingConfigs.getByName("debug")\nval password = "secret123"');
  await fs.writeFile(path.join(other.project.dir, 'app/src/main/AndroidManifest.xml'),
    '<!-- <uses-permission android:name="android.permission.CAMERA" /> -->\n<uses-permission android:name="android.permission.INTERNET" />');
  const android = await review(other.project);
  assert.deepEqual(android.permissions, ['android.permission.INTERNET']);
  const signing = android.checks.find(item => item.label.includes('Signing'));
  assert.equal(signing.detected, false);
  assert.match(signing.hint, /Debug/);
  assert.doesNotMatch(JSON.stringify(android), /secret123/);
});

test('release review avoids overwriting dirty files, cancelled edits and concurrent file updates', async t => {
  const { project, host } = await app(t, 'flutter');
  const pub = path.join(project.dir, 'pubspec.yaml');
  const text = await fs.readFile(pub, 'utf8');
  const document = { version: 1, getText: () => text, languageId: 'yaml', positionAt: offset => offset };
  let approved = false, change = false, draft, replacement;
  host.workspace.getConfiguration = () => ({ get: () => 'off' });
  host.workspace.openTextDocument = value => {
    if (typeof value === 'string') return document;
    draft = value.content;
    return value;
  };
  host.Range = class { constructor(from, to) { Object.assign(this, { from, to }); } };
  host.window.showInputBox = () => '2.0.0+3';
  host.window.showInformationMessage = (title, opts, label) => {
    assert.equal(opts.modal, true);
    assert.match(opts.detail, /1\.0\.0\+1 → 2\.0\.0\+3/);
    if (change) document.version++;
    return approved ? label : undefined;
  };
  host.window.showTextDocument = () => ({
    edit(fn) { fn({ replace(range, value) { replacement = text.slice(0, range.from) + value + text.slice(range.to); } }); return true; },
    revealRange() {}
  });
  const edit = () => editSetting(project, 'flutterVersion', host);
  await edit();
  assert.equal(replacement, undefined);
  approved = true;
  change = true;
  await assert.rejects(edit(), /changed/);
  change = false;
  document.isDirty = true;
  await edit();
  assert.equal(replacement, undefined);
  assert.match(draft, /version: 2\.0\.0\+3/);
  document.isDirty = false;
  await edit();
  assert.equal(replacement, draft);
  assert.equal(await fs.readFile(pub, 'utf8'), text);
  host.workspace.isTrusted = false;
  await assert.rejects(edit(), /trusted/);
});

test('output inventory tracks changed files without deleting builds and only permits an approved project path', async t => {
  const { project, parent, context, host } = await app(t);
  const dir = path.join(project.dir, 'app/build/outputs/apk/debug');
  await fs.mkdir(dir, { recursive: true });
  const apk = path.join(dir, 'app-debug.apk');
  await fs.writeFile(apk, 'PK\x03\x04apk');
  await fs.writeFile(path.join(parent, 'outside.apk'), 'outside');
  await fs.link(path.join(parent, 'outside.apk'), path.join(dir, 'hardlink.apk'));
  assert.equal(await safeFile(project.dir, '../outside.apk'), undefined);
  assert.equal(await updateHistory(project, context), 1);
  const [first] = history(project, context);
  assert.deepEqual(await releaseAction(project, { action: 'use', id: first.id }, context, host), { platform: 'android', packageFile: apk });
  await fs.appendFile(apk, 'update');
  await assert.rejects(resolveOutput(project, context, first.id), /changed/);
  await updateHistory(project, context);
  assert.equal(history(project, context).length, 2);
  assert.equal(history(project, context)[1].stale, true);
  await assert.rejects(resolveOutput(project, context, '../outside.apk'), /changed/);
  await releaseAction(project, { action: 'clear' }, context, host);
  assert.equal(history(project, context).length, 0);
  assert.equal(await fs.readFile(apk, 'utf8'), 'PK\x03\x04apkupdate');
});

test('artwork kits export only into new folders and never overwrite user assets', async t => {
  const { parent } = await app(t);
  const png = await fs.readFile(path.join(__dirname, '../media/icon.png'));
  const files = artwork('compose', png, '#1100aa');
  assert.ok(files['android/res/drawable-nodpi/mw_brand.png'].length);
  assert.match(files['android/res/values/mw_colors.xml'], /#1100aa/);
  assert.throws(() => artwork('swiftui', png, '#1100aa'), /1024/);
  assert.throws(() => artwork('compose', png, '#BAD&URL'));
  const generated = await exportArtwork(parent, files);
  await assert.rejects(exportArtwork(parent, files), /already exists/);
  await assert.rejects(exportArtwork(parent, { '../old.png': png }), /Invalid output/);
  assert.match(await fs.readFile(path.join(generated, 'README.md'), 'utf8'), /Image Asset Studio/);
  // Simulate the size field to exercise resource names without a binary fixture.
  const large = Buffer.from(png);
  large.writeUInt32BE(1024, 16);
  large.writeUInt32BE(1024, 20);
  const both = artwork('flutter', large, '#112233');
  assert.equal(JSON.parse(both['ios/Workbench.xcassets/WorkbenchIcon.appiconset/Contents.json']).images[0].size, '1024x1024');
  assert.match(both['ios/WorkbenchLaunch.storyboard'], /WorkbenchMark/);
  assert.ok(both['android/res/values-v31/mw_launch.xml']);
  try {
    setLanguage('bg');
    assert.match(artwork('compose', png, '#112233')['README.md'], /Икона/);
  } finally { setLanguage('en'); }
});

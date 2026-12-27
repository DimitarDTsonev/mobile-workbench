'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createNative, inspectNative } = require('../src/native-projects');
const { dependencyEdit } = require('../src/dependencies');

async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-native-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

for (const kind of ['swiftui', 'compose', 'flutter']) {
  test(kind + ' creates an editable app and reopens it without regenerating files', async t => {
    const root = await workspace(t);
    const project = await createNative(root, 'my-app', kind);
    const read = relative => fs.readFile(path.join(project.dir, relative), 'utf8');
    assert.equal(project.dir, path.join(root, 'my-app'));
    assert.equal(project.kind, kind);
    assert.equal(project.name, 'my-app');
    assert.ok(path.isAbsolute(project.entry));
    const code = await fs.readFile(project.entry, 'utf8');
    assert.match(code, /My tasks/);
    assert.match(code, /Pause/);
    assert.match(await read('.gitignore'), /build\//);

    if (kind === 'swiftui') {
      assert.equal(project.bundleId, 'dev.workbench.app-my-app');
      assert.match(code, /#Preview/);
      assert.match(await read('Focus/FocusApp.swift'), /@main/);
      const pbx = await read('Focus.xcodeproj/project.pbxproj');
      const scheme = await read('Focus.xcodeproj/xcshareddata/xcschemes/Focus.xcscheme');
      const ids = [...pbx.matchAll(/^\s*(\w{24}) = \{/gm)].map(match => match[1]);
      assert.equal(ids.length, new Set(ids).size);
      for (const id of pbx.match(/\b\d{24}\b/g)) assert.ok(ids.includes(id), 'unresolved project reference ' + id);
      const target = pbx.match(/(\d{24}) = \{\s*isa = PBXNativeTarget;/)[1];
      assert.ok(scheme.includes('BlueprintIdentifier="' + target + '"'));
      assert.match(pbx, /path = ContentView\.swift;/);
    } else if (kind === 'compose') {
      assert.equal(project.hasWrapper, true);
      const wrapper = await fs.readFile(path.join(project.dir, 'gradle/wrapper/gradle-wrapper.jar'));
      assert.equal(require('node:crypto').createHash('sha256').update(wrapper).digest('hex'),
        '81a82aaea5abcc8ff68b3dfcb58b3c3c429378efd98e7433460610fecd7ae45f');
      assert.match(await read('gradle/wrapper/gradle-wrapper.properties'), /distributionSha256Sum=20f1b1/);
      assert.equal(project.applicationId, 'dev.workbench.appmy_app');
      assert.match(code, /@Preview/);
      assert.equal(code.split('\n')[0].trim(), 'package ' + project.applicationId);
      assert.match(await read('app/src/main/AndroidManifest.xml'), /android.intent.category.LAUNCHER/);
      assert.ok((await read('app/build.gradle.kts')).includes('namespace = "' + project.applicationId + '"'));
      const pkgPath = project.applicationId.replaceAll('.', '/');
      assert.match(await read('app/src/test/java/' + pkgPath + '/FocusTest.kt'), /@Test/);
    } else {
      assert.equal(project.packageName, 'app_my_app');
      assert.match(code, /void main\(\)/);
      assert.match(await read('test/widget_test.dart'), /package:app_my_app\/main\.dart/);
    }

    await fs.appendFile(project.entry, '\n// custom\n');
    assert.deepEqual(await inspectNative(project.dir, kind), project);
    await assert.rejects(createNative(root, 'my-app', kind));
    assert.match(await fs.readFile(project.entry, 'utf8'), /custom/);
  });
}

test('rejects invalid names, kinds, existing paths and incompatible project types', async t => {
  const root = await workspace(t);
  await assert.rejects(createNative(root, '../elsewhere', 'compose'));
  await assert.rejects(createNative(root, 'other', 'constructor'));
  assert.deepEqual(await fs.readdir(root), []);
  const project = await createNative(root, 'example', 'flutter');
  await assert.rejects(inspectNative(project.dir, 'swiftui'));
  await assert.rejects(inspectNative(project.dir, 'compose'));
  await assert.rejects(createNative(root, 'example', 'compose'));
});

test('recognizes alternative SwiftUI and Kotlin source locations', async t => {
  const root = await workspace(t);
  const swift = await createNative(root, 'ios', 'swiftui');
  const screen = path.join(swift.dir, 'HomeView.swift');
  await fs.rename(swift.entry, screen);
  assert.equal((await inspectNative(swift.dir, 'swiftui')).entry, screen);
  const kotlin = await createNative(root, 'android', 'compose');
  const sibling = path.join(kotlin.dir, 'app/src/main/kotlin');
  await fs.mkdir(sibling);
  const alt = path.join(sibling, 'Dashboard.kt');
  await fs.rename(kotlin.entry, alt);
  assert.equal((await inspectNative(kotlin.dir, 'compose')).entry, alt);
});

test('native projects do not open linked source folders, linked metadata or hardlinks', async t => {
  const root = await workspace(t);
  const project = await createNative(root, 'example', 'flutter');
  const moved = path.join(root, 'moved');
  const lib = path.dirname(project.entry);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  await fs.rename(lib, moved);
  await fs.symlink(moved, lib, linkType);
  await assert.rejects(inspectNative(project.dir, 'flutter'));
  await assert.rejects(createNative(lib, 'other', 'flutter'));

  const other = await createNative(root, 'other', 'compose');
  await fs.link(other.entry, path.join(root, 'link.kt'));
  await assert.rejects(inspectNative(other.dir, 'compose'));
  const swift = await createNative(root, 'ios', 'swiftui');
  await fs.link(path.join(swift.dir, 'Focus.xcodeproj/project.pbxproj'), path.join(root, 'link.pbxproj'));
  await assert.rejects(inspectNative(swift.dir, 'swiftui'));
});

test('direct package edits preserve indentation and line endings, reject duplicates or code', () => {
  for (const [kind, source, value, line] of [
    ['flutter', 'dependencies:\r\n    flutter:\r\n        sdk: flutter\r\n', 'http: ^1.2.0', '    http: ^1.2.0\r\n'],
    ['compose', 'plugins {}\ndependencies {\n}\n', 'dev.test:sample:1.0', '    implementation("dev.test:sample:1.0")\n']
  ]) {
    const { offset, text } = dependencyEdit(kind, source, value);
    assert.equal(text, line);
    const updated = source.slice(0, offset) + text + source.slice(offset);
    assert.throws(() => dependencyEdit(kind, updated, value.replace('1.', '2.')));
    assert.throws(() => dependencyEdit(kind, source, value + '"\nother()'));
    assert.throws(() => dependencyEdit(kind, source.repeat(2), value));
    assert.throws(() => dependencyEdit(kind, 'dependencies {}', value));
  }
});

for (const kind of ['swiftui', 'compose', 'flutter']) {
  test(kind + ' creates a blank, previewable app while preserving a separate demo', async t => {
    const { outlineFor } = require('../src/screens');
    const root = await workspace(t);
    const demo = await createNative(root, 'sample', kind);
    const original = await fs.readFile(demo.entry, 'utf8');
    const blank = await createNative(root, 'hello-world', kind, true);
    const source = await fs.readFile(blank.entry, 'utf8');
    assert.doesNotMatch(source, /TaskRow|25:00/);
    const view = await outlineFor(blank);
    assert.match(JSON.stringify(view.outline.nodes), /Hello, world!/);
    if (kind === 'swiftui') {
      const file = name => fs.readFile(path.join(blank.dir, 'Focus.xcodeproj', name), 'utf8');
      assert.match(await file('project.pbxproj'), /CFBundleDisplayName = "hello-world"/);
      assert.match(await file('xcshareddata/xcschemes/Focus.xcscheme'), /BlueprintName="Focus"/);
    }
    if (kind === 'compose') assert.ok(blank.hasWrapper);
    if (kind === 'flutter') {
      const tests = await fs.readFile(path.join(blank.dir, 'test/widget_test.dart'), 'utf8');
      assert.match(tests, /package:app_hello_world\/main.dart/);
    }
    await assert.rejects(createNative(root, 'sample', kind, true));
    assert.equal(await fs.readFile(demo.entry, 'utf8'), original);
  });
}

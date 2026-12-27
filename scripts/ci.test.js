'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { main, temporary, generate, selectSimulator, swiftBuild, androidBuild } = require('./ci');

function write(filename, data) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, data, { flag: 'wx' });
}

test('the offline verifier generates both project variants and refuses unsolicited native actions', async () => {
  await main('verify');
  await assert.rejects(main('unknown'), /explicitly/);
});

test('both Android jobs check package identity, launchability and debug signature', async () => {
  await temporary(async root => {
    for (const kind of ['compose', 'flutter']) {
      const project = await generate(root, kind);
      const steps = [];
      const run = (cwd, file, args) => {
        assert.equal(cwd, project.dir);
        steps.push([path.basename(file), ...args]);
        if (file === './gradlew') {
          write(path.join(cwd, 'app/build/test-results/testDebugUnitTest/TEST-FocusTest.xml'), 'example test result');
          write(path.join(cwd, 'app/build/outputs/apk/debug/app-debug.apk'), 'example apk');
        }
        if (file === 'flutter' && args[0] === 'build') write(path.join(cwd, 'build/app/outputs/flutter-apk/app-debug.apk'), 'example apk');
        if (path.basename(file) === 'aapt') return "package: name='" + (project.applicationId || 'flutter.app') + "'\nlaunchable-activity: name='Main'";
      };
      await androidBuild(project, path.join(root, 'sdk'), run);
      assert.ok(steps.some(([cmd, arg]) => cmd === 'apksigner' && arg === 'verify'));
      if (kind === 'flutter') assert.ok(steps.some(([cmd, arg]) => cmd === 'flutter' && arg === 'test'));
      else assert.ok(steps[0].includes(':app:testDebugUnitTest'));
    }
  });
});

test('iOS job chooses an available simulator and shuts it down on launch failure', async () => {
  const udid = '01234567-abcd-0123-4567-abcdefabcdef';
  const phone = { name: 'iPhone 16 Pro', isAvailable: true, state: 'Shutdown', udid };
  assert.throws(() => selectSimulator({ 'test.iOS-18-0': [{ ...phone, state: 'Booted' }] }));
  assert.throws(() => selectSimulator({ 'test.iOS-18-0': [{ ...phone, udid: '../unknown' }] }));
  await temporary(async root => {
    const project = await generate(root, 'swiftui');
    const events = [];
    const run = (cwd, file, args) => {
      if (file === 'xcodebuild' && args.includes('build')) {
        assert.ok(args.includes('platform=iOS Simulator,id=' + udid));
        write(path.join(cwd, 'DerivedData/Build/Products/Debug-iphonesimulator/Focus.app/Focus'), 'simulator binary');
      }
      if (file !== 'xcrun') return;
      events.push(args[1]);
      if (args[1] === 'list') return JSON.stringify({ devices: { 'test.iOS-18-0': [phone] } });
      if (args[1] === 'launch') throw Error('mock launch failure');
    };
    await assert.rejects(swiftBuild(project, run), /mock launch failure/);
    assert.deepEqual(events, ['list', 'bootstatus', 'install', 'launch', 'shutdown']);
  });
});

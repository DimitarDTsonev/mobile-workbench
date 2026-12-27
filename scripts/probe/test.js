'use strict';
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');

// The driver supplies a fresh, empty workspace and a private rendezvous folder.
// Never change a file from a normal VS Code session, even if launched by hand.
exports.run = async function run() {
  const root = process.env.MOBILE_WORKBENCH_TEST_ROOT;
  assert.ok(root && path.isAbsolute(root) && /^mw-test-[\w-]{6}$/.test(path.basename(root)));
  const workspace = path.join(root, 'workspace');
  const signal = name => path.join(root, name);
  const flag = name => fs.access(signal(name)).then(() => true, () => false);
  try {
    assert.equal(vscode.workspace.workspaceFolders?.length, 1);
    assert.equal(path.relative(workspace, vscode.workspace.workspaceFolders[0].uri.fsPath), '');
    assert.equal(vscode.workspace.isTrusted, true);
    assert.equal((await fs.readdir(workspace)).length, 0);
    const id = process.env.MOBILE_WORKBENCH_TEST_ID;
    assert.match(id, /^[a-z0-9][a-z0-9_-]*\.[a-z0-9][a-z0-9_-]*$/);
    const extension = vscode.extensions.getExtension(id);
    assert.ok(extension, id + ' is absent in the temporary profile');
    assert.equal(extension.id.toLowerCase(), id);
    assert.equal(extension.packageJSON.version, process.env.MOBILE_WORKBENCH_TEST_VERSION);
    assert.equal(path.dirname(path.relative(root, extension.extensionPath)), 'extensions');
    const cpu = process.cpuUsage(), start = performance.now(), initialRSS = process.memoryUsage().rss;
    await vscode.commands.executeCommand('mobileWorkbench.open');
    assert.ok(extension.isActive);
    assert.ok((await vscode.commands.getCommands()).includes('mobileWorkbench.devices'));
    await fs.writeFile(signal('ready'), extension.packageJSON.version);
    const activationMs = Math.round(performance.now() - start);
    let sampled = false;
    let editor, saved = false, openedDevices = false, ranLocal = false;
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      if (await flag('stop')) return;
      if (!sampled && await flag('measure')) {
        sampled = true;
        const used = process.cpuUsage(cpu);
        await fs.writeFile(signal('metrics'), JSON.stringify({
          activationMs, elapsedMs: Math.round(performance.now() - start),
          cpuMs: Math.round((used.user + used.system) / 1000),
          initialRSS, finalRSS: process.memoryUsage().rss
        }));
      }
      if (!editor) {
        const file = path.join(workspace, 'mobile-check', 'Focus', 'ContentView.swift');
        editor = vscode.window.visibleTextEditors.find(item => path.relative(file, item.document.fileName) === '');
        if (editor) {
          const otherGroup = vscode.window.tabGroups.all.find(group => group.viewColumn !== editor.viewColumn &&
            group.activeTab?.input instanceof vscode.TabInputWebview);
          assert.ok(otherGroup, 'Expected preview and Swift source in adjacent editor groups');
          await fs.writeFile(signal('editor'), 'ok');
        }
      }
      if (editor && !saved && await flag('change')) {
        const document = editor.document;
        const needle = '"Focus"';
        const offset = document.getText().indexOf(needle);
        assert.ok(offset >= 0, 'Template title missing in Swift source');
        const range = new vscode.Range(document.positionAt(offset), document.positionAt(offset + needle.length));
        editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        assert.ok(await editor.edit(edit => edit.replace(range, '"New screen"')));
        assert.ok(await document.save());
        saved = true;
        await fs.writeFile(signal('saved'), 'ok');
      }
      if (!openedDevices && await flag('devices')) {
        openedDevices = true;
        await vscode.commands.executeCommand('mobileWorkbench.devices');
      }
      if (!ranLocal && await flag('run-local')) {
        ranLocal = true;
        const app = path.join(workspace, 'separate-app');
        const folder = path.join(app, 'Sources');
        await fs.mkdir(folder, { recursive: true });
        await fs.cp(path.join(workspace, 'mobile-check', 'Focus.xcodeproj'), path.join(app, 'Focus.xcodeproj'), { recursive: true });
        await fs.writeFile(path.join(folder, 'Demo.swift'), `import SwiftUI
@main struct Demo: App { var body: some Scene { WindowGroup { RootView() } } }
struct RootView: View {
  @State var name = ""
  var body: some View {
    NavigationStack {
      VStack(spacing: 16) {
        TextField("Име", text: $name)
        NavigationLink("Продължи") { Detail(name: name) }
      }.padding()
    }
  }
}`);
        const detail = path.join(folder, 'Detail.swift');
        await fs.writeFile(detail, `import SwiftUI
struct Detail: View {
  let name: String
  var body: some View { Text("Здравей, " + name) }
}`);
        const target = vscode.Uri.file(detail);
        await vscode.window.showTextDocument(target, { viewColumn: editor.viewColumn, preview: false });
        await vscode.commands.executeCommand('mobileWorkbench.runSwiftLocal', target);
      }
      await sleep(100);
    }
    throw Error('Timed out waiting for the integration test driver');
  } catch (error) {
    await fs.writeFile(signal('error'), error.stack || String(error));
    throw error;
  }
};

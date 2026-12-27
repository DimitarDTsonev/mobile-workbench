'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const { cloudAction, cloudInfo, rememberRepository, validRepository, validBranch, matchesWorkflow } = require('../src/ios-cloud');
const { github, workflow, template, artifactName } = require('../src/ios-cloud-api');
const { createNative } = require('../src/native-projects');
const { setLanguage } = require('../src/i18n');

const repository = 'example/mobile';
const branch = 'release/ios';
const sha = 'a'.repeat(40);
const session = { accessToken: 'mock-session' };
const file = fs.readFile(template);
const uri = fsPath => ({ fsPath, scheme: 'file' });
const json = value => new Response(JSON.stringify(value));
const ipa = Buffer.from('PK\x03\x04' + '\x00'.repeat(26) + 'Payload/Focus.app/');
const digest = 'sha256:' + createHash('sha256').update(ipa).digest('hex');
const item = { id: 7, name: artifactName, size_in_bytes: ipa.length, expired: false, digest };
const storage = 'https://test.blob.core.windows.net/ipa?sig=test';

async function fixture(t, kind = 'swiftui') {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mw-ipa-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const project = await createNative(base, 'my-ios', kind);
  const destination = path.join(base, 'my-unsigned.ipa');
  const workspaceState = new Map();
  workspaceState.update = (key, value) => workspaceState.set(key, value);
  const context = { workspaceState };
  const calls = [], browser = [], sessions = [], opened = [];
  const vscode = {
    Uri: { file: uri, parse: url => url },
    env: { openExternal: url => browser.push(url) },
    ProgressLocation: { Notification: 1 },
    workspace: { isTrusted: true, workspaceFolders: [{ uri: uri(base) }] },
    window: {
      showTextDocument: u => opened.push(u.fsPath),
      showInformationMessage: (_, opts, action) => action,
      showWarningMessage: (_, opts, action) => action,
      showInputBox: opts => opts.value,
      showQuickPick: items => items[0],
      showSaveDialog: () => uri(destination),
      withProgress: (_, fn) => fn({ report() {} }, { onCancellationRequested: () => ({ dispose() {} }) })
    },
    authentication: { getSession: (...args) => { sessions.push(args); return session; } }
  };
  const run = {
    id: 123, head_sha: sha, head_branch: branch, path: workflow, event: 'workflow_dispatch',
    repository: { full_name: repository }, display_title: 'iPhone · ' + kind + ' · unsigned · ' + branch,
    status: 'completed', conclusion: 'success'
  };
  const remote = { file: await file, dispatch: () => json({ workflow_run_id: run.id }), item, run };
  const previous = global.fetch;
  t.after(() => { global.fetch = previous; });
  global.fetch = async (target, options) => {
    const url = String(target);
    calls.push({ url, ...options });
    const base = 'https://api.github.com/repos/' + repository;
    switch (url) {
      case base + '/branches/release%2Fios': return json({ commit: { sha } });
      case base + '/contents/' + workflow + '?ref=' + sha: return json({ type: 'file', encoding: 'base64', content: remote.file.toString('base64') });
      case base + '/actions/workflows/ios-device.yml/dispatches': return remote.dispatch();
      case base + '/actions/workflows/ios-device.yml/runs?event=workflow_dispatch&per_page=20&branch=release%2Fios': return json({ workflow_runs: [run] });
      case base + '/actions/runs/123': return json(run);
      case base + '/actions/runs/123/artifacts': return json({ artifacts: [remote.item] });
      case base + '/actions/artifacts/7/zip': return Response.redirect(remote.redirect || storage);
      case storage: return new Response(remote.data || ipa);
      default: return new Response(null, { status: 404 });
    }
  };
  const act = key => cloudAction(project, key, context, vscode);
  const info = () => cloudInfo(project, context);
  const remember = () => rememberRepository(project, context, repository, branch);
  return { base, context, project, destination, act, info, remember, vscode, calls, browser, sessions, opened, remote };
}

test('GitHub paths accept plain repository names and safe branch names', () => {
  for (const id of [repository, 'a/b', 'mobile-group/ios_app.test']) assert.ok(validRepository(id));
  for (const id of [null, {}, 'https://github.com/x/y', 'x/y/z', 'x/..', 'a/@user', '../abc', 'a?x=b/y', 'a/b\n']) assert.ok(!validRepository(id));
  for (const name of [branch, 'main', 'v2.0', 'ios-build']) assert.ok(validBranch(name));
  for (const name of ['', 'a/../b', 'a/b.lock', '.hidden', 'refs/heads/main', 'a?x=y', 'a/#', 'origin//main']) assert.ok(!validBranch(name));
});

test('workflow preparation is local, repeatable and protects user files', async t => {
  const { project, info, act, opened, calls, sessions } = await fixture(t);
  const target = path.join(project.dir, workflow);
  assert.equal((await info()).workflow, false);
  await act('prepare');
  await act('prepare');
  assert.deepEqual(opened, [target, target]);
  assert.ok((await info()).workflow);
  assert.ok(await matchesWorkflow(project, (await file).toString().replace(/\r?\n/g, '\r\n')));
  const yml = await fs.readFile(target, 'utf8');
  assert.match(yml, /workflow_dispatch:/);
  assert.doesNotMatch(yml, /secrets\.|\b(push|pull_request|schedule):|iphonesimulator/);
  assert.match(yml, /persist-credentials: false/);
  assert.equal((yml.match(/uses: actions\/[a-z-]+@[0-9a-f]{40}/g) || []).length, 2);
  assert.match(yml, /generic\/platform=iOS.*-sdk iphoneos/);
  assert.match(yml, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(yml, /--platforms=ios --no-pub/);
  assert.match(yml, /build ios --release --no-codesign/);
  assert.match(yml, /-verify_arch arm64/);
  assert.match(yml, /archive: false/);
  assert.ok(yml.includes(artifactName));
  await fs.writeFile(target, 'my workflow');
  assert.equal((await info()).workflow, false);
  await assert.rejects(act('prepare'), /already exists/);
  assert.equal(await fs.readFile(target, 'utf8'), 'my workflow');
  assert.deepEqual([calls.length, sessions.length], [0, 0]);
});

test('trust, workspace containment and workflow directory links are checked before writing', async t => {
  const { project, act, vscode, base } = await fixture(t);
  vscode.workspace.isTrusted = false;
  await assert.rejects(act('prepare'), /trusted/);
  vscode.workspace.isTrusted = true;
  vscode.workspace.workspaceFolders = [];
  await assert.rejects(act('prepare'), /workspace/);
  vscode.workspace.workspaceFolders.push({ uri: uri(base) });
  await fs.symlink(base, path.join(project.dir, '.github'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(act('prepare'), /links/);
  await assert.rejects(fs.stat(path.join(base, 'workflows')), { code: 'ENOENT' });
});

test('connecting and opening the browser make no authenticated API requests', async t => {
  const { act, vscode, browser, info, calls, sessions } = await fixture(t);
  const responses = [repository, branch];
  vscode.window.showInputBox = () => responses.shift();
  await act('connect');
  assert.deepEqual(await info(), { workflow: false, repository, branch });
  await act('browser');
  assert.deepEqual(browser, ['https://github.com/' + repository + '/actions/workflows/ios-device.yml']);
  vscode.window.showInformationMessage = () => undefined;
  await act('status');
  assert.deepEqual([calls.length, sessions.length], [0, 0]);
});

for (const kind of ['swiftui', 'flutter']) {
  test(kind + ' dispatch checks the remote workflow, pins the revision and tracks its run', async t => {
    const { act, info, remember, browser, calls, context, remote, vscode, project } = await fixture(t, kind);
    await remember();
    const approve = vscode.window.showWarningMessage;
    vscode.window.showWarningMessage = () => undefined;
    await act('dispatch');
    const original = remote.file;
    remote.file = Buffer.from('name: changed');
    vscode.window.showWarningMessage = approve;
    await assert.rejects(act('dispatch'), /differs/);
    assert.ok(!calls.some(c => c.method === 'POST'));
    remote.file = original;
    await act('dispatch');
    const inputs = { framework: kind, expected_sha: sha };
    if (kind === 'swiftui') Object.assign(inputs, { scheme: 'Focus', container: 'Focus.xcodeproj' });
    else await assert.rejects(fs.stat(path.join(project.dir, 'ios')), { code: 'ENOENT' });
    assert.deepEqual(JSON.parse(calls.at(-1).body), { ref: branch, inputs });
    assert.equal((await info()).runId, 123);
    assert.equal((await info()).status, 'queued');
    await act('status');
    assert.equal((await info()).status, 'success');
    assert.ok(!JSON.stringify([...context.workspaceState.values()]).includes(session.accessToken));
    await act('browser');
    assert.deepEqual(browser, ['https://github.com/' + repository + '/actions/runs/123']);
    remote.run.head_sha = 'f'.repeat(40);
    await assert.rejects(act('download'), /does not match/);
    assert.ok(!calls.some(c => c.url.endsWith('/artifacts')));
  });
}

test('manual or 204 dispatch allows selecting a run, downloading and verifying the raw IPA', async t => {
  const { act, remember, info, destination, calls, remote } = await fixture(t);
  remote.dispatch = () => new Response(null, { status: 204 });
  remote.run.path = workflow + '@' + branch;
  await remember();
  await act('dispatch');
  assert.equal((await info()).runId, undefined);
  remote.data = new ReadableStream({
    start(controller) {
      for (let i = 0; i < ipa.length; i += 9) controller.enqueue(ipa.subarray(i, i + 9));
      controller.close();
    }
  });
  assert.equal(await act('download'), destination);
  assert.equal((await info()).ipa, destination);
  assert.deepEqual(await fs.readFile(destination), ipa);
  assert.equal(calls.at(-2).headers.Authorization, 'Bearer ' + session.accessToken);
  assert.equal(calls.at(-1).headers, undefined);
  assert.equal(calls.at(-1).url, storage);
  assert.ok(calls.every(c => c.redirect === 'manual'));
  remote.data = ipa;
  await fs.writeFile(destination, 'existing file');
  await assert.rejects(act('download'), /unchanged/);
  assert.equal(await fs.readFile(destination, 'utf8'), 'existing file');
});

test('invalid artifacts, redirects, stale checksums and cancelled saves leave no partial files', async t => {
  const { act, remember, calls, destination, remote, base, vscode } = await fixture(t);
  await remember();
  remote.item = { ...item, expired: true };
  await assert.rejects(act('download'), /No current IPA/);
  remote.item = { ...item, name: '../../x.ipa' };
  await assert.rejects(act('download'), /No current IPA/);
  remote.item = item;
  remote.redirect = 'https://example.org/package?token=hidden';
  await assert.rejects(act('download'), /GitHub request/);
  assert.ok(!calls.some(c => c.url.includes('example.org')));
  remote.redirect = storage;
  remote.data = Buffer.alloc(ipa.length);
  await assert.rejects(act('download'), /SHA-256/);
  remote.data = Buffer.alloc(ipa.length + 100);
  await assert.rejects(act('download'), /SHA-256/);
  remote.data = ipa;
  vscode.window.showSaveDialog = () => undefined;
  assert.equal(await act('download'), undefined);
  assert.deepEqual(await fs.readdir(base), ['my-ios']);
  await assert.rejects(fs.stat(destination), { code: 'ENOENT' });
  assert.throws(() => github(session, 'https://attacker.invalid'), /permissions/);
});

test('a cancelled transfer removes its partial file and a disabled authentication provider offers the browser in Bulgarian', async t => {
  const { act, remember, vscode, base, info, remote } = await fixture(t);
  await remember();
  remote.data = new ReadableStream({
    start(controller) {
      controller.enqueue(ipa.subarray(0, 10));
      controller.enqueue(ipa.subarray(10));
      controller.close();
    }
  });
  let cancel;
  const token = { onCancellationRequested(fn) { cancel = fn; return { dispose() {} }; } };
  vscode.window.withProgress = (_, fn) => fn({ report() { token.isCancellationRequested = true; cancel(); } }, token);
  assert.equal(await act('download'), undefined);
  assert.equal((await info()).ipa, undefined);
  assert.deepEqual(await fs.readdir(base), ['my-ios']);
  setLanguage('bg');
  t.after(() => setLanguage('en'));
  vscode.authentication.getSession = () => { throw Error('provider is disabled'); };
  await assert.rejects(act('status'), /браузъра/);
});

test('a reviewed upload cannot accidentally download a run for an earlier revision', async t => {
  const { project, context, act, info } = await fixture(t, 'swiftui');
  const commit = 'e'.repeat(40);
  await rememberRepository(project, context, repository, branch, commit);
  assert.equal((await info()).sha, commit);
  await assert.rejects(act('status'), /No matching/);
});

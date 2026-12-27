'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');

// Exercise the VS Code boundary without launching any real terminal, installer or store.
function mockActions(approve, installed = []) {
  const calls = [];
  const vscode = {
    commands: { executeCommand: (...args) => calls.push(['command', ...args]) },
    extensions: { getExtension: id => installed.find(ext => ext.id === id) },
    window: {
      showWarningMessage(question, options, label) {
        assert.equal(options.modal, true);
        calls.push(['question', question, options.detail]);
        return approve ? label : undefined;
      },
      createTerminal(options) {
        calls.push(['terminal', options.cwd]);
        return { show() {}, sendText: input => calls.push(['text', input]) };
      }
    }
  };
  const entry = require.resolve('../src/actions');
  const localRequire = createRequire(entry);
  const scope = {
    module: {}, process,
    require: module => module === 'vscode' ? vscode : localRequire(module)
  };
  vm.runInNewContext(fs.readFileSync(entry, 'utf8'), scope, { filename: entry });
  return { ...scope.module.exports, calls };
}

test('invalid actions and unsafe names cannot become terminal input', async () => {
  const { runExpo, toolAction, calls } = mockActions(true);
  for (const key of ['constructor', '__proto__', 'expo start', 'go && dir']) {
    await runExpo('app', key);
    await toolAction(key, {}, 'app');
  }
  await runExpo('app', 'create', 'bad&dir');
  assert.equal(calls.length, 0);
});

test('declining installs or a cloud submission never invokes a command', async () => {
  const { runExpo, toolAction, calls } = mockActions(false);
  await runExpo('app', 'submit');
  await toolAction('expo', {}, 'app');
  await toolAction('node', { winget: true }, 'app');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call[0] === 'question'));
});

test('only approved package identifiers and exact terminal commands are dispatched', async () => {
  const { runExpo, toolAction, calls } = mockActions(true);
  await toolAction('expo', {}, 'app');
  assert.deepEqual(calls[1], ['command', 'workbench.extensions.installExtension', 'expo.vscode-expo-tools']);
  await runExpo('path with spaces', 'go');
  assert.deepEqual(calls[3], ['terminal', 'path with spaces']);
  assert.match(calls[4][1], /^npx(\.cmd)? expo start --go$/);
  assert.ok(calls[2][2].includes(calls[4][1]));
});

test('installed agent opens its own panel without a prompt or code payload', async () => {
  const ext = { id: 'openai.chatgpt', packageJSON: { contributes: { commands: [{ command: 'chatgpt.openSidebar' }] } } };
  const { toolAction, calls } = mockActions(true, [ext]);
  await toolAction('codex', {}, 'app');
  assert.deepEqual(calls, [['command', 'chatgpt.openSidebar']]);
});

test('tool labels, descriptions and confirmation prompts follow the current language', async t => {
  const { setLanguage } = require('../src/i18n');
  t.after(() => setLanguage('en'));
  const { listTools, toolAction, calls } = mockActions(false);
  for (const [locale, title, install] of [['en', 'Swift for VS Code', 'Install'], ['bg', 'Swift за VS Code', 'Инсталирай'], ['en', 'Swift for VS Code', 'Install']]) {
    setLanguage(locale);
    const tools = listTools({});
    const swift = tools.find(item => item.key === 'swift');
    assert.equal(swift.title, title);
    assert.equal(swift.label, install);
    if (locale === 'en') assert.doesNotMatch(JSON.stringify(tools), /[а-яА-Я]/);
    await toolAction('swift', {}, 'app');
    assert.equal(calls.at(-1)[0], 'question');
    assert.ok(calls.at(-1)[1].includes(title));
  }
});

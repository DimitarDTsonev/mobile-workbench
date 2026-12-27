'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { validName, localUrl, lanChoices, createWeb, validateProject } = require('../src/projects');

async function workspace(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-test-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  return temp;
}

test('project names are safe single path components and command arguments', () => {
  for (const name of ['', 'a/b', 'a b', '2_app', '..', 'test&&dir', 'a\nb', 'con', 'nul', 'lpt1', 'a'.repeat(49)]) {
    assert.equal(validName(name), false, name);
  }
  assert.equal(validName('my-app-1'), true);
});

test('both templates are editable in their own public directory and existing files are preserved', async t => {
  const base = await workspace(t);
  for (const name of ['blank', 'example']) {
    const project = await createWeb(base, name, name === 'example' ? path.resolve(__dirname, '../starter') : undefined);
    await validateProject(project, [base]);
    assert.equal(project.dir, path.join(base, name, 'web'));
    const html = path.join(project.dir, 'index.html');
    assert.match(await fs.readFile(html, 'utf8'), /app\.js/);
    await fs.writeFile(html, 'local edits');
    await assert.rejects(createWeb(base, name));
    assert.equal(await fs.readFile(html, 'utf8'), 'local edits');
  }
  await assert.rejects(createWeb(base, '../outside'));
});

test('existing projects are validated against the open workspace and project type', async t => {
  const base = await workspace(t);
  const dir = path.join(base, 'one');
  await fs.mkdir(dir);
  const expo = { kind: 'expo', dir };
  await fs.writeFile(path.join(dir, 'package.json'), '{}');
  await assert.rejects(validateProject(expo, [base]));
  await fs.writeFile(path.join(dir, 'package.json'), '{"dependencies":{"expo":"^58"}}');
  await validateProject(expo, [base]);
  await assert.rejects(validateProject({ kind: 'web', dir }, [base]));
  await assert.rejects(validateProject(expo, [path.join(base, 'on')]));
  await validateProject({ kind: 'local', url: 'http://localhost:9000/', dir }, [base]);
});

test('server addresses must be local and network choices exclude public IPs and loopback', () => {
  for (const url of ['file:///C:/test', 'https://localhost:8081/', 'javascript:1', 'http://user@localhost:5173/',
    'http://localhost:80/', 'http://192.168.1.1:8080', 'http://localhost.other:8081/']) assert.equal(localUrl(url), undefined);
  assert.equal(localUrl('http://127.0.0.1:5173'), 'http://127.0.0.1:5173/');
  const ips = ['10.0.0.1', '192.168.0.1', '172.20.21.1', '172.32.0.1', '127.0.0.1', '1.1.1.1'];
  const choices = lanChoices({ 'Wi-Fi': ips.map(address => ({ family: 'IPv4', address })) });
  assert.deepEqual(choices.map(c => c.description), ips.slice(0, 3));
});

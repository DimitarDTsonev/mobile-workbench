'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const pkg = require('../package.json');

const root = path.resolve(__dirname, '..');
const repository = 'DimitarDTsonev/mobile-workbench';
const base = 'https://github.com/' + repository;
const stem = pkg.name + '-' + pkg.version;

function checkRelease(manifest, tag) {
  assert.equal(manifest.publisher, 'DimitarTsonev', 'Check the Marketplace publisher');
  assert.equal(manifest.name, 'mobile-workbench');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  if (tag !== undefined) assert.equal(tag, 'v' + manifest.version, 'Release tag must match the package version');
  assert.equal(manifest.repository.url, base + '.git');
  assert.equal(manifest.bugs.url, base + '/issues');
  assert.equal(manifest.pricing, 'Free');
  assert.equal(manifest.preview, true);
  assert.equal(manifest.license, 'SEE LICENSE IN LICENSE');
  assert.equal(Object.keys(manifest.dependencies || {}).length, 0, 'Review runtime dependencies before packaging');
}

// Keep developer tools, user projects and SDK caches outside the VSCE scan.
// The source archive adds only files needed to develop, test and publish.
async function inputs() {
  const extension = ['package.json', 'package.nls.json', 'package.nls.bg.json', 'README.md',
    'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md', 'LICENSE', 'vendor/qrcode.js'];
  const rules = await fs.readFile(path.join(root, '.vscodeignore'), 'utf8');
  for (const match of rules.matchAll(/^!(docs\/[\w-]+\.(?:md|png))\r?$/gm)) extension.push(match[1]);
  const development = ['.gitignore', '.vscodeignore', '.vscode/launch.json', 'package-lock.json',
    '.github/workflows/check.yml', '.github/workflows/publish.yml'];

  async function collect(dir, target, allowed) {
    const folder = path.join(root, dir);
    assert.ok((await fs.lstat(folder)).isDirectory(), 'Expected a regular directory: ' + dir);
    for (const item of await fs.readdir(folder, { withFileTypes: true })) {
      const file = dir + '/' + item.name;
      assert.match(item.name, /^[\w-][\w.-]*$/, 'Unexpected release input: ' + file);
      if (item.isDirectory()) await collect(file, target, allowed);
      else {
        assert.ok(item.isFile() && allowed.test(file), 'Review unexpected release input: ' + file);
        target.push(file);
      }
    }
  }
  await collect('src', extension, /\.(js|swift|yml|kt|dart|kts|xml|yaml|properties|pbxproj|xcscheme|txt)$|^src\/templates\/compose\/(gradlew(\.bat)?|gradle\/wrapper\/gradle-wrapper\.jar)$/);
  await collect('media', extension, /\.(css|js|json|html|png|svg)$/);
  await collect('starter', extension, /\.(css|js|html|svg)$/);
  await collect('scripts', development, /\.(js|json|ps1)$/);
  await collect('test', development, /\.test\.js$/);
  return { extension: extension.sort(), development: development.sort() };
}

function checkArchive(zip, files, revision) {
  // VSCE normalizes these three names when writing the Marketplace assets.
  const names = { LICENSE: 'LICENSE.txt', 'README.md': 'readme.md', 'CHANGELOG.md': 'changelog.md' };
  const expected = files.map(file => 'extension/' + (names[file] || file));
  expected.push('extension.vsixmanifest', '[Content_Types].xml');
  assert.deepEqual(zip.getEntries().map(e => e.entryName).sort(), expected.sort(), 'Unexpected VSIX contents');
  const metadata = zip.readAsText('extension.vsixmanifest');
  assert.match(metadata, /<GalleryFlags>Public Preview<\/GalleryFlags>/);
  assert.ok(metadata.includes('Publisher="' + pkg.publisher + '"') && metadata.includes('Version="' + pkg.version + '"'));
  assert.ok(metadata.includes('Microsoft.VisualStudio.Services.Content.License'));
  assert.match(zip.readAsText('extension/LICENSE.txt'), /^MIT License/);
  checkRelease(JSON.parse(zip.readAsText('extension/package.json')), 'v' + pkg.version);
  for (const page of ['README.md', 'CHANGELOG.md']) {
    const markdown = zip.readAsText('extension/' + names[page]);
    for (const [, url] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
      assert.match(url, /^(https:\/\/|#)/, 'Unresolved ' + page + ' link: ' + url);
    }
    if (page === 'README.md') {
      for (const image of ['focus.png', 'phones.png']) {
        assert.ok(markdown.includes('/' + revision + '/docs/' + image), 'Missing public screenshot: ' + image);
      }
    }
  }
}

async function build() {
  const env = process.env;
  const hosted = env.GITHUB_ACTIONS === 'true';
  const revision = hosted ? env.GITHUB_SHA : 'main';
  if (hosted) {
    assert.match(revision, /^[a-f0-9]{40}$/);
    if (env.GITHUB_EVENT_NAME === 'release') {
      assert.equal(env.GITHUB_REPOSITORY, repository);
      assert.equal(env.GITHUB_REF_TYPE, 'tag');
      checkRelease(pkg, env.GITHUB_REF_NAME || '');
    }
  }
  checkRelease(pkg);
  const { createVSIX } = require('@vscode/vsce');
  const Zip = require('adm-zip');
  // Match the fixed timestamp used for offline builds so a rebuild can be compared.
  env.SOURCE_DATE_EPOCH ??= '946684800';
  env.TZ = 'UTC';
  const timestamp = new Date(Number(env.SOURCE_DATE_EPOCH) * 1000);
  const { extension, development } = await inputs();
  const dist = path.join(root, 'dist');
  await fs.mkdir(dist, { recursive: true });
  assert.ok((await fs.lstat(dist)).isDirectory());
  const stage = await fs.mkdtemp(path.join(dist, '.candidate-'));
  try {
    const source = new Zip();
    for (const file of [...extension, ...development]) {
      const original = path.join(root, file);
      const info = await fs.lstat(original);
      assert.ok(info.isFile() && info.nlink === 1 && await fs.realpath(original) === original, 'Unexpected file: ' + file);
      const bytes = await fs.readFile(original);
      source.addFile(file, bytes).header.time = timestamp;
      if (extension.includes(file) || file === '.vscodeignore') {
        const target = path.join(stage, file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, bytes, { flag: 'wx' });
      }
    }
    const candidate = path.join(stage, stem + '.vsix');
    await createVSIX({ cwd: stage, packagePath: candidate, dependencies: false, githubBranch: revision });
    const bytes = await fs.readFile(candidate);
    checkArchive(new Zip(bytes), extension, revision);
    const filename = stem + '.vsix';
    const digest = createHash('sha256').update(bytes).digest('hex') + '  ' + filename + '\n';
    for (const [file, contents] of [[filename, bytes], [filename + '.sha256', digest], [stem + '-source.zip', source.toBuffer()]]) {
      const destination = path.join(dist, file);
      const prior = await fs.lstat(destination).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      assert.ok(!prior || (prior.isFile() && prior.nlink === 1), 'Unexpected output path: ' + file);
      await fs.writeFile(destination, contents);
    }
    console.log('Checked ' + extension.length + ' extension files. Outputs in dist/\n' + digest.trim());
  } finally {
    if (path.dirname(stage) === dist && /^\.candidate-[a-zA-Z0-9_-]{6}$/.test(path.basename(stage)) &&
        (await fs.lstat(stage)).isDirectory()) await fs.rm(stage, { recursive: true, maxRetries: 5 });
  }
}

module.exports = { checkRelease, inputs, checkArchive };
if (require.main === module) build().catch(error => { console.error(error); process.exitCode = 1; });

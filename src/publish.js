'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const caseSensitive = require('node:os').platform() === 'linux';
const { t } = require('./i18n');
const { contains } = require('./projects');

const workflow = '.github/workflows/ios-device.yml';
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const safeName = name => typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,87}$/.test(name) && !/\.git$/i.test(name);
const skip = /^(?:build|DerivedData|Pods|Carthage|vendor|node_modules|xcuserdata|ephemeral|android|linux|macos|windows|web|coverage|SourcePackages|.*\.(?:framework|xcframework|app|bundle))$/i;
const unsafe = /\$\(|[\x00-\x1f\x7f\\:\u202a-\u202e\u2066-\u2069]|secret|credential|\.(?:p12|pfx|mobileprovision|pem|jks|keystore|env)(?:$|\.)|(?:^|[.\-_])(?:auth|token|keychain|oauth)\.(?:plist|xcconfig)|firebase_options|google[-_]?service|private[-_]?key|signing[-_]?key|password|token\.json|generated\.xcconfig|generatedpluginregistrant|api[-_]?key|service[-_]?account|(?:^|[.-])local\.(?:xcconfig|plist)/i;

function include(relative, flutter) {
  if (relative === workflow) return true;
  if (relative.split('/').some(p => !p || p.startsWith('.') || unsafe.test(p) || skip.test(p))) return false;
  if (flutter && !/^(?:(?:packages|modules)\/[^/]+\/)?(?:pubspec\.(?:yaml|lock)$|(?:ios|lib|assets|fonts|images|l10n)\/)/.test(relative)) return false;
  return /(?:^|\/)(?:Podfile|Podfile\.lock|Package\.resolved|project\.pbxproj|contents\.xcworkspacedata|pubspec\.(?:yaml|lock))$|\.(?:swift|[mh]|mm|dart|plist|strings(?:dict)?|xcstrings|xcconfig|xcscheme|storyboard|xib|entitlements|xcprivacy|png|jpe?g|webp|svg|ttf|otf|arb)$/i.test(relative) ||
    /(?:^|\/)[^/]+\.xcassets\/(?:.*\/)?Contents\.json$/i.test(relative);
}

// Local, conservative subset of Git ignore rules for the snapshot root.
// Wildcards never execute a project-supplied regular expression or Git command.
const useGit = (en, bg) => Object.assign(Error(t(en, bg)), { code: 'USE_EXISTING_REPOSITORY' });
const invalidIgnore = file => useGit(
  'Cannot safely apply ' + file + '. Review your changes with Git and choose Connect existing.',
  'Не мога надеждно да приложа ' + file + '. Прегледай промените чрез Git и избери „Свържи хранилище“.');

function segment(pattern, file, exact) {
  if (pattern === '**') return '**';
  const tokens = [];
  for (let i = 0; i < pattern.length; i++) {
    let c = pattern[i];
    if (c === '*') {
      if (tokens.at(-1) !== '*') tokens.push('*');
      continue;
    }
    if (c === '?') { tokens.push(() => true); continue; }
    if (c === '[') {
      const end = pattern.indexOf(']', i + 1);
      const group = pattern.slice(i + 1, end);
      if (end < 0 || !/^!?[a-zA-Z0-9._ -]+$/.test(group)) throw invalidIgnore(file);
      const chars = group.replace(/^!/, '^');
      try {
        const single = new RegExp('^[' + chars + ']$', exact ? '' : 'i');
        tokens.push(value => single.test(value));
      } catch { throw invalidIgnore(file); }
      i = end;
      continue;
    }
    if (c === '\\') {
      c = pattern[++i];
      if (!c) throw invalidIgnore(file);
    }
    tokens.push(exact ? value => c === value :
      value => c.toLowerCase() === value.toLowerCase());
  }
  return value => {
    let p = 0, v = 0, star = -1, rewind = 0;
    while (v < value.length) {
      if (tokens[p] === '*') { star = p++; rewind = v; }
      else if (p < tokens.length && tokens[p](value[v])) { p++; v++; }
      else if (star >= 0) { p = star + 1; v = ++rewind; }
      else return false;
    }
    while (tokens[p] === '*') p++;
    return p === tokens.length;
  };
}

function ignoreRule(raw, prefix, file) {
  if (raw.length > 1024) throw invalidIgnore(file);
  const pattern = raw.replace(/(?<!\\) +$/, '');
  if (!pattern || pattern.startsWith('#')) return;
  const include = pattern.startsWith('!');
  const directory = pattern.endsWith('/');
  const local = pattern.slice(include ? 1 : 0, directory ? -1 : undefined);
  if (!local) return;
  if (local.length > 512 || local.includes('\\/') || local.includes('//')) throw invalidIgnore(file);
  const anchored = local.includes('/');
  // Git's wildmatch treats filenames as bytes. Prefer an extra exclusion if
  // project case settings differ from the host, never a broader exception.
  const bytes = text => /[^\x00-\x7f]/.test(text) ? Buffer.from(text).toString('latin1') : text;
  const pieces = bytes(local.replace(/^\//, '')).split('/').map(piece => segment(piece, file, include || caseSensitive));
  return { include, directory, match: (name, rel) => {
    if (!anchored) return pieces[0] === '**' || pieces[0](bytes(name));
    const path = bytes(rel.slice(prefix.length)).split('/');
    let p = 0, v = 0, star = -1, rewind = 0;
    while (v < path.length) {
      if (pieces[p] === '**') {
        if (p === pieces.length - 1) return true;
        star = p++; rewind = v;
      } else if (p < pieces.length && pieces[p](path[v])) { p++; v++; }
      else if (star >= 0) { p = star + 1; v = ++rewind; }
      else return false;
    }
    // A terminal /** only matches descendants, not the directory itself.
    return p === pieces.length;
  } };
}

async function rulesFor(root, dir, prefix, inherited, entries) {
  const matches = entries.filter(item => item.name.toLowerCase() === '.gitignore');
  if (matches.length > 1) throw invalidIgnore(prefix + '.gitignore');
  const [entry] = matches;
  if (!entry) return inherited;
  const filename = path.join(dir, entry.name);
  const name = prefix + entry.name;
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536 ||
      !contains(root, await fs.realpath(filename))) throw invalidIgnore(name);
  const handle = await fs.open(filename, 'r');
  const bytes = Buffer.alloc(stat.size);
  try {
    const opened = await handle.stat();
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || !opened.isFile() || opened.nlink !== 1 || opened.size !== stat.size) throw invalidIgnore(name);
    if ((await handle.read(bytes, 0, bytes.length, 0)).bytesRead !== stat.size) throw invalidIgnore(name);
  } finally { await handle.close(); }
  const content = bytes.toString('utf8');
  if (!Buffer.from(content).equals(bytes) || content.includes('\0')) throw invalidIgnore(name);
  const list = [...inherited];
  for (const raw of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const rule = ignoreRule(raw, prefix, name);
    if (rule) list.push(rule);
    if (list.length > 1000) throw invalidIgnore(name);
  }
  return list;
}

function ignored(rules, item, relative) {
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i];
    if (rule.directory && !item.isDirectory()) continue;
    if (rule.match(item.name, relative)) return !rule.include;
  }
  return false;
}

function looksSensitive(bytes) {
  const text = bytes.toString('utf8');
  return /-----BEGIN [\w ]*PRIVATE KEY-----|github_pat_[a-zA-Z0-9_]{24,}|gh[pousr]_[a-zA-Z0-9]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:proj-)?[a-zA-Z0-9_-]{24,}|AIza[\w-]{35}|\bBearer\s+[a-zA-Z0-9._-]{16,}/.test(text)
    || /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password|private[_-]?key)\b["']?\s*[:=]\s*["'][^"'$\r\n]{8,}["']/i.test(text)
    || /<key>\s*(?:password|api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key)\s*<\/key>\s*<string>[^<$]{8,}<\/string>/i.test(text);
}

// Capture the exact bytes reviewed by the user. Never send the working tree or .git history.
async function snapshot(project, matchesWorkflow) {
  const root = await fs.realpath(project.dir);
  const items = [];
  let size = 0, visited = 0;
  const limit = () => useGit('Quick upload supports up to 500 files, 4 MiB each, 24 MiB total. For larger projects use Git and Connect existing.', 'Бързото качване поддържа до 500 файла по 4 MiB и общо 24 MiB. За по-голям проект използвай Git и „Свържи хранилище“.');
  async function walk(dir, prefix, depth, inherited = []) {
    if (depth > 24) throw limit();
    const entries = await fs.readdir(dir, { withFileTypes: true });
    if (prefix && entries.some(item => item.name.toLowerCase() === '.git')) {
      throw useGit('Nested Git project. Review it in Git and choose Connect existing.', 'Открит е вложен Git проект. Прегледай го в Git и избери „Свържи хранилище“.');
    }
    const rules = await rulesFor(root, dir, prefix, inherited, entries);
    for (const item of entries) {
      if (++visited > 10000) throw limit();
      const rel = prefix + item.name;
      const file = path.join(dir, item.name);
      if (item.isSymbolicLink() || unsafe.test(item.name) || skip.test(item.name)) continue;
      if (item.name.startsWith('.') && rel !== '.github') continue;
      if (rel.startsWith('.github') && ![workflow, '.github', '.github/workflows'].includes(rel)) continue;
      if (ignored(rules, item, rel)) {
        if (workflow.startsWith(rel + '/') || rel === workflow) throw useGit(
          'The device workflow is excluded by .gitignore. Review your rules or choose Connect existing.',
          'Конфигурацията за iPhone е изключена от .gitignore. Провери правилата или избери „Свържи хранилище“.');
        continue;
      }
      if (item.isDirectory()) {
        if (contains(root, await fs.realpath(file))) await walk(file, rel + '/', depth + 1, rules);
        continue;
      }
      if (!item.isFile() || !include(rel, project.kind === 'flutter')) continue;
      const before = await fs.lstat(file);
      if (!before.isFile() || before.nlink !== 1 || !contains(root, await fs.realpath(file))) continue;
      if (before.size > 4 * 1024 * 1024 || items.length >= 500) throw limit();
      const handle = await fs.open(file, 'r');
      let bytes;
      try {
        const stat = await handle.stat();
        if (stat.dev !== before.dev || stat.ino !== before.ino || !stat.isFile() || stat.nlink !== 1 || stat.size !== before.size) throw limit();
        bytes = Buffer.alloc(stat.size);
        if ((await handle.read(bytes, 0, bytes.length, 0)).bytesRead !== stat.size) throw limit();
      } finally { await handle.close(); }
      if (bytes.length !== before.size || (size += bytes.length) > 24 * 1024 * 1024) throw limit();
      if (looksSensitive(bytes)) {
        throw Error(t('Possible credentials in ', 'Възможни поверителни данни във файл ') + rel);
      }
      items.push({ path: rel, bytes });
    }
  }
  await walk(root, '', 0);
  const config = items.find(row => row.path === workflow);
  if (!config || !await matchesWorkflow(project, config.bytes)) throw Error(t('Prepare the original device workflow first. Customized workflows require your own repository.', 'Подготви оригиналната конфигурация за iPhone. За собствена конфигурация свържи свое хранилище.'));
  return items.sort((a, b) => a.path.localeCompare(b.path));
}

function validateSelection(project, files) {
  const has = rel => files.some(f => f.path === rel);
  const valid = project.kind === 'flutter' ? has('pubspec.yaml') && has('lib/main.dart') :
    files.some(f => /^[^/]+\.xcodeproj\/project\.pbxproj$/.test(f.path)) && files.some(f => f.path.endsWith('.swift'));
  if (!valid || !has(workflow)) throw Error(t('Select the workflow and project sources, including your Xcode project or Flutter entry point.', 'Избери конфигурацията, кода и проекта за Xcode или началния файл на Flutter.'));
}

function api(session, request = fetch) {
  return async (route, body, method = body ? 'POST' : 'GET') => {
    const response = await request('https://api.github.com' + route, {
      method, redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + session.accessToken, Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json', 'User-Agent': 'Mobile-Workbench-VSCode' },
      body: body && JSON.stringify(body)
    });
    if (!response.ok) throw Error('GitHub · HTTP ' + response.status + ' · ' +
      t('Check repository name, permissions and connectivity. Check GitHub before retrying. A private repository may already exist.', 'Провери името, правата и връзката. В GitHub вече може да има създадено частно хранилище.'));
    return response.json();
  };
}

const changedTarget = () => Error(t('The private repository, branch or commit changed. Check GitHub before continuing.',
  'Частното хранилище, клонът или версията са променени. Провери GitHub.'));

// A Git object ID is used only to compare bytes with immutable tree entries.
// It never authenticates the GitHub session or authorizes a push.
function blobId(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}

async function target(call, repo, previous) {
  const root = '/repos/' + repo;
  const info = previous ? await call(root) : await call('/user/repos', { name: repo.split('/')[1], private: true, auto_init: true });
  const branch = info.default_branch;
  if (info.private !== true || info.full_name !== repo || !Number.isSafeInteger(info.id) || typeof branch !== 'string' ||
      !/^[a-zA-Z0-9][\w.-]*$/.test(branch) || (previous &&
        (branch !== previous.branch || repo !== previous.repository || info.id !== previous.id))) throw changedTarget();
  const head = await call(root + '/git/ref/heads/' + branch);
  const parent = head.object?.sha;
  if (!sha(parent) || (previous && previous.commit !== parent)) throw changedTarget();
  return { root, branch, id: info.id, parent };
}

async function previousTree(call, repo, previous) {
  if (!previous) throw changedTarget();
  const { root, parent } = await target(call, repo, previous);
  const commit = await call(root + '/git/commits/' + parent);
  if (commit.sha !== parent || !sha(commit.tree?.sha)) throw changedTarget();
  const tree = await call(root + '/git/trees/' + commit.tree.sha + '?recursive=1');
  if (tree.sha !== commit.tree.sha || tree.truncated !== false || !Array.isArray(tree.tree)) throw changedTarget();
  const original = new Map();
  for (const entry of tree.tree) {
    if (entry.type === 'tree') continue;
    if (entry.type !== 'blob' || entry.mode !== '100644' || !sha(entry.sha) || typeof entry.path !== 'string' ||
        /[\x00-\x1f\x7f\\\u202a-\u202e\u2066-\u2069]/.test(entry.path) ||
        entry.path.split('/').some(part => !part || part === '.' || part === '..') || original.has(entry.path)) throw changedTarget();
    original.set(entry.path, entry.sha);
  }
  return original;
}

function changes(files, original = new Map()) {
  const removed = new Set(original.keys());
  const added = [], modified = [], unchanged = [];
  let bytes = 0;
  for (const item of files) {
    const prior = original.get(item.path);
    removed.delete(item.path);
    if (prior === blobId(item.bytes)) unchanged.push(item.path);
    else {
      (prior ? modified : added).push(item.path);
      bytes += item.bytes.length;
    }
  }
  return { added, modified, removed: [...removed], unchanged, bytes };
}

function totals(diff) {
  return [
    '+' + diff.added.length + t(' added', ' добавени'),
    '~' + diff.modified.length + t(' modified', ' променени'),
    '−' + diff.removed.length + t(' removed', ' премахнати'),
    '=' + diff.unchanged.length + t(' unchanged', ' непроменени')
  ].join(' · ');
}

async function reviewChanges(window, repo, diff) {
  const choices = [
    { label: t('Continue to confirmation', 'Към потвърждение'), description: totals(diff), proceed: true }
  ];
  for (const [label, names] of [
    [t('Remove', 'Премахване'), diff.removed], [t('Change', 'Промяна'), diff.modified],
    [t('Add', 'Добавяне'), diff.added], [t('Reuse', 'Повторна употреба'), diff.unchanged]
  ]) {
    for (const file of names) choices.push({ label: file, description: label });
  }
  const picked = await window.showQuickPick(choices, {
    title: t('Review the exact snapshot changes · ', 'Преглед на точните промени · ') + repo,
    matchOnDescription: true,
    placeHolder: t('Review the list, then select the first row. Select a filename or press Esc to cancel.',
      'Прегледай списъка и избери първия ред. Изборът на файл или Esc отменя операцията.')
  });
  return picked?.proceed === true;
}

async function commitSnapshot(call, repo, files, previous, reviewedTree) {
  // For updates, refuse to upload anything until the approved private head has
  // been checked again. The immutable tree from that head may be reused.
  const original = previous ? reviewedTree || await previousTree(call, repo, previous) : new Map();
  const { root, branch, id, parent } = await target(call, repo, previous);
  const diff = changes(files, original);
  if (previous && !diff.added.length && !diff.modified.length && !diff.removed.length) return previous;
  const tree = [];
  for (const item of files) {
    const entry = { mode: '100644', type: 'blob', path: item.path };
    const prior = original.get(item.path);
    if (prior && prior === blobId(item.bytes)) entry.sha = prior;
    else {
      const utf8 = item.bytes.toString('utf8');
      if (item.bytes.length <= 128 * 1024 && !utf8.includes('\0') && Buffer.from(utf8).equals(item.bytes)) entry.content = utf8;
      else {
        const blob = await call(root + '/git/blobs', { content: item.bytes.toString('base64'), encoding: 'base64' });
        if (!sha(blob.sha)) throw changedTarget();
        entry.sha = blob.sha;
      }
    }
    tree.push(entry);
  }
  // The full path table includes old blob IDs, without sending unchanged bytes.
  // Removed paths were reviewed before omitting them from this dedicated branch.
  const created = await call(root + '/git/trees', { tree });
  if (!sha(created.sha)) throw changedTarget();
  const commit = await call(root + '/git/commits', { message: 'Mobile Workbench · iPhone device build', tree: created.sha, parents: [parent] });
  if (!sha(commit.sha)) throw changedTarget();
  const result = await call(root + '/git/refs/heads/' + branch, { sha: commit.sha, force: false }, 'PATCH');
  if (result.object?.sha !== commit.sha) throw changedTarget();
  return { repository: repo, branch, id, commit: commit.sha };
}

async function publish(project, context) {
  const { window, ProgressLocation } = require('vscode');
  const { githubSession, matchesWorkflow, rememberRepository, validRepository } = require('./ios-cloud');
  const { confirm } = require('./actions');
  const id = 'deviceUpload:' + project.dir;
  let files;
  try { files = await snapshot(project, matchesWorkflow); }
  catch (error) {
    if (error.code !== 'USE_EXISTING_REPOSITORY') throw error;
    const connect = t('Connect existing', 'Свържи хранилище');
    const chosen = await window.showInformationMessage(error.message, {
      modal: true, detail: t('No files sent. Review and push the app with your Git tools. Connect a repository with the app and device workflow at its root. Connection only saves a local choice.',
        'Не са изпратени файлове. Прегледай и качи приложението чрез Git. Свържи хранилище с приложението и конфигурацията за iPhone в корена. Свързването само запазва локален избор.')
    }, connect);
    if (chosen === connect) await require('./ios-cloud').cloudAction(project, 'connect', context);
    return;
  }
  const selected = await window.showQuickPick(files.map(item => ({
    label: item.path, description: item.bytes.length + ' B', picked: item.path === workflow, item
  })), { title: t('Select saved app files to send to GitHub · Exclude private data', 'Избери записаните файлове за GitHub · Изключи поверителните данни'), canPickMany: true,
    placeHolder: t('Local selection · Project .gitignore rules applied. Select all required files, including unchanged ones.', 'Локален избор · Приложени правила от .gitignore на проекта. Избери и непроменените файлове.') });
  if (!selected?.length) return;
  const chosen = selected.map(row => row.item);
  validateSelection(project, chosen);
  if (!await confirm(t('Identify your GitHub account?', 'Да проверя ли профила ти в GitHub?'),
    t('VS Code requests repo and workflow access. For an update, read the private branch and file list for comparison. File upload requires a separate confirmation.', 'VS Code иска достъп repo и workflow. За обновяване ще се прочетат частният клон и списъкът с файлове за сравнение. Качването изисква отделно потвърждение.'),
    t('Continue to GitHub', 'Към GitHub'))) return;
  const session = await githubSession();
  if (!session) return;
  const call = api(session);
  const { login } = await call('/user');
  const previous = context.workspaceState.get(id);
  const canUpdate = previous && validRepository(previous.repository) && previous.repository.split('/')[0] === login;
  const name = await window.showInputBox({
    title: t('Private GitHub repository under ', 'Частно хранилище в GitHub на ') + login,
    value: canUpdate ? previous.repository.split('/')[1] : project.name.replace(/[^\w-]/g, '-').slice(0, 60) + '-iphone',
    prompt: canUpdate ? t('Keep the name to update your snapshot. Enter a new name to create another repository.', 'Запази името за обновяване на копието или избери друго за ново хранилище.') : t('Choose a new, unused name.', 'Избери ново, свободно име.'),
    validateInput: value => safeName(value) ? undefined : t('Start with a letter or digit. Use up to 88 letters, digits, dots, - or _.', 'Започни с буква или цифра. До 88 букви, цифри, точки, - или _.')
  });
  if (!name || !safeName(name)) return;
  const repo = login + '/' + name;
  if (!validRepository(repo)) throw Error(t('Invalid repository.', 'Невалидно хранилище.'));
  const update = canUpdate && repo === previous.repository;
  const original = update ? await previousTree(call, repo, previous) : new Map();
  const diff = changes(chosen, original);
  if (update && !diff.added.length && !diff.modified.length && !diff.removed.length) {
    void window.showInformationMessage(t('All selected files already match the private snapshot. No upload needed.', 'Всички избрани файлове съвпадат с частното копие. Няма нужда от качване.'));
    return;
  }
  if (update && !await reviewChanges(window, repo, diff)) return;
  const detail = [
    project.dir + '\n→ https://github.com/' + repo,
    totals(diff),
    chosen.length + t(' selected files · New content ', ' избрани файла · Ново съдържание ') + Math.ceil(diff.bytes / 1024) + ' KiB',
    diff.removed.length && t('Removed from this branch · ', 'Премахват се от този клон · ') + diff.removed.slice(0, 5).join(', ') +
      (diff.removed.length > 5 ? ' …' : ''),
    update ? t('Replace the branch contents with the selected files. Previous versions remain in Git history.', 'Ще замениш съдържанието на клона с избраните файлове. Историята пази предишните версии.') :
      t('Create a new private repository with these files. The repository will remain on GitHub.', 'Ще създадеш ново частно хранилище с тези файлове. То остава в GitHub.'),
    t('Check for secrets. Only project .gitignore files apply. Starting a build requires a separate confirmation.', 'Провери за тайни. Важат само файловете .gitignore от проекта. Компилацията изисква отделно потвърждение.')
  ].filter(Boolean).join('\n\n');
  const label = diff.removed.length ? t('Upload and remove ', 'Качи и премахни ') + diff.removed.length : t('Upload files', 'Качи файловете');
  if (!await confirm(t('Upload this snapshot to GitHub?', 'Да кача ли това копие в GitHub?'), detail, label)) return;
  const result = await window.withProgress({ location: ProgressLocation.Notification, title: t('Sending selected files to ', 'Качване на избраните файлове в ') + repo },
    () => commitSnapshot(call, repo, chosen, update ? previous : undefined, original));
  await context.workspaceState.update(id, result);
  await rememberRepository(project, context, repo, result.branch, result.commit);
  void window.showInformationMessage(t('Uploaded to private repository ', 'Качено в частното хранилище ') + repo + ' · ' + result.commit.slice(0, 7));
}

module.exports = { publish, snapshot, validateSelection, commitSnapshot, api, changes };

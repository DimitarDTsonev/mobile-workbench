'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { t } = require('./i18n');
const { validateFolder } = require('./projects');
const { github, workflow, template, artifactName, matchesWorkflow, validRepository, validBranch, validId, validSha } = require('./ios-cloud-api');

const stateKey = project => 'mobileWorkbench.ios.' + project.kind + ':' + path.resolve(project.dir);
const supported = project => project?.dir && !project.sample && !project.loose && ['swiftui', 'flutter'].includes(project.kind);
const workflowUrl = repository => 'https://github.com/' + repository + '/actions/workflows/ios-device.yml';
const statusOf = run => run.conclusion || run.status;

async function localWorkflow(project, prepare = false) {
  let dir = project.dir;
  for (const part of ['.github', 'workflows']) {
    dir = path.join(dir, part);
    if (prepare) {
      try { await fs.mkdir(dir); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const stat = await fs.lstat(dir).catch(() => undefined);
    if (!stat?.isDirectory()) {
      if (!prepare) return;
      throw Error(t('Choose a project without links in the workflow path.', 'Избери проект без връзки в пътя до workflow файла.'));
    }
  }
  const dest = path.join(project.dir, workflow);
  if (prepare) {
    try { await fs.copyFile(template, dest, fs.constants.COPYFILE_EXCL); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const stat = await fs.lstat(dest).catch(() => undefined);
  if (stat?.isFile() && stat.nlink === 1 && stat.size <= 64 * 1024 && await matchesWorkflow(project, await fs.readFile(dest))) return dest;
  if (prepare) throw Error(t('A different ios-device.yml already exists. Review it manually. Nothing was replaced.', 'Вече има различен ios-device.yml. Прегледай го ръчно. Няма заменени файлове.'));
}

async function cloudInfo(project, context) {
  const info = { workflow: false, repository: '', branch: 'main' };
  if (!supported(project)) return info;
  info.workflow = Boolean(await localWorkflow(project));
  const saved = context.workspaceState.get(stateKey(project));
  if (!validRepository(saved?.repository) || !validBranch(saved.branch)) return info;
  info.repository = saved.repository;
  info.branch = saved.branch;
  if (validSha(saved.sha)) info.sha = saved.sha;
  if (/^[a-z_]{2,36}$/.test(saved.status || '')) info.status = saved.status;
  if (validId(saved.runId)) {
    info.runId = saved.runId;
    info.runUrl = 'https://github.com/' + info.repository + '/actions/runs/' + info.runId;
    if (typeof saved.ipa === 'string' && path.isAbsolute(saved.ipa) && path.extname(saved.ipa).toLowerCase() === '.ipa'
        && (await fs.lstat(saved.ipa).catch(() => undefined))?.isFile()) info.ipa = saved.ipa;
  }
  return info;
}

async function rememberRepository(project, context, repository, branch = 'main', commit) {
  if (!supported(project) || !validRepository(repository) || !validBranch(branch)) throw Error(t('Choose an iOS project, GitHub repository and branch.', 'Избери проект за iOS, хранилище в GitHub и клон.'));
  await context.workspaceState.update(stateKey(project), { repository, branch, ...(validSha(commit) && { sha: commit }) });
}

async function githubSession(vscode = require('vscode')) {
  try {
    const session = await vscode.authentication.getSession('github', ['repo', 'workflow'], { createIfNone: true });
    if (session?.accessToken) return session;
  } catch { /* The provider can be disabled or sign-in cancelled. */ }
  throw Error(t('Sign in with GitHub in VS Code or run the workflow in your browser.', 'Влез в GitHub чрез VS Code или стартирай компилацията в браузъра.'));
}

async function connect(project, context, window, info) {
  const repository = await window.showInputBox({
    title: t('GitHub.com repository · saved in this workspace', 'Хранилище в GitHub.com · запазва се в тази работна папка'),
    placeHolder: 'owner/repository', value: info.repository,
    validateInput: name => validRepository(name) ? undefined : t('Use owner/repository.', 'Въведи собственик/хранилище.')
  });
  if (!repository) return;
  const branch = await window.showInputBox({
    title: t('Branch with the app at its root', 'Клон с приложението в основната папка'), value: info.branch,
    validateInput: name => validBranch(name) ? undefined : t('Enter a branch such as main or release/ios.', 'Въведи клон като main или release/ios.')
  });
  if (!branch) return;
  await rememberRepository(project, context, repository, branch);
  return { repository, branch };
}

async function buildInputs(project, window) {
  if (project.kind === 'flutter') return { framework: 'flutter' };
  const names = (await fs.readdir(project.dir, { withFileTypes: true }))
    .filter(file => file.isDirectory() && /\.(xcodeproj|xcworkspace)$/.test(file.name)).map(file => file.name);
  if (!names.length) throw Error(t('Select a folder with an Xcode project or workspace.', 'Избери папка с проект или работна среда на Xcode.'));
  const container = names.length === 1 ? names[0] : await window.showQuickPick(names, {
    title: t('Choose the Xcode project or workspace', 'Избери проект или работна среда на Xcode')
  });
  if (!container) return;
  const scheme = await window.showInputBox({
    title: t('Shared Xcode scheme', 'Споделена схема в Xcode'), value: path.parse(container).name,
    validateInput: name => name.trim() && !/^-|[=/\\\x00-\x1f]/.test(name) ? undefined : t('Enter the shared scheme name.', 'Въведи името на споделената схема.')
  });
  if (scheme) return { framework: 'swiftui', container, scheme };
}

function matchesRun(run, project, info) {
  // The GitHub API also returns qualified paths like ios-device.yml@main.
  const paths = [workflow, workflow + '@' + info.branch, workflow + '@refs/heads/' + info.branch, workflow + '@' + run.head_sha];
  return validId(run.id) && validSha(run.head_sha) && run.event === 'workflow_dispatch' && run.head_branch === info.branch
    && paths.includes(run.path) && run.repository?.full_name?.toLowerCase() === info.repository.toLowerCase()
    && run.display_title === 'iPhone · ' + project.kind + ' · unsigned · ' + info.branch
    && (!info.runId || info.runId === run.id) && (!info.sha || info.sha === run.head_sha);
}

async function chooseRun(client, project, info, window) {
  if (info.runId) {
    const run = await client.run(info.runId);
    if (matchesRun(run, project, info)) return run;
    throw Error(t('The run does not match the selected project, workflow or revision.', 'Компилацията не съответства на избрания проект, workflow файл или версия.'));
  }
  const list = await client.runs(info.branch);
  const items = list.workflow_runs.filter(run => matchesRun(run, project, info)).map(run => ({
    label: '#' + run.id + ' · ' + statusOf(run), description: run.head_sha.slice(0, 10) + ' · ' + run.created_at, run
  }));
  if (!items.length) throw Error(t('No matching recent iPhone build. Run ios-device.yml for this branch and framework.', 'Не е намерена скорошна компилация за iPhone. Стартирай ios-device.yml за избрания клон и технология.'));
  return (await window.showQuickPick(items, { title: t('Choose a GitHub Actions run', 'Избери компилация от GitHub Actions') }))?.run;
}

async function download(vscode, client, run) {
  const item = await client.artifact(run.id);
  const selected = await vscode.window.showSaveDialog({
    title: t('Save unsigned IPA · ', 'Запази неподписания IPA файл · ') + Math.ceil(item.size_in_bytes / 1048576) + ' MB · #' + run.id,
    defaultUri: vscode.Uri.file(path.join(os.homedir(), artifactName)), filters: { 'iPhone (.ipa)': ['ipa'] }
  });
  if (!selected) return;
  if (selected.scheme !== 'file') throw Error(t('Choose a local file.', 'Избери локален файл.'));
  return vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, cancellable: true, title: t('Downloading unsigned IPA', 'Изтегляне на неподписан IPA файл')
  }, async (progress, token) => {
    const controller = new AbortController();
    const listener = token.onCancellationRequested(() => controller.abort());
    const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    try {
      await client.download(item, selected.fsPath, controller.signal, increment => progress.report({ increment }));
      return selected.fsPath;
    } catch (error) {
      if (token.isCancellationRequested) return;
      if (controller.signal.aborted) throw Error(t('The download timed out. Try again.', 'Времето за изтегляне изтече. Опитай отново.'));
      throw error;
    } finally { clearTimeout(timer); listener.dispose(); }
  });
}

async function cloudAction(project, key, context, vscode = require('vscode')) {
  const { workspace, window, env, Uri } = vscode;
  if (!workspace.isTrusted || env.remoteName || !supported(project)) {
    throw Error(t('Open a SwiftUI or Flutter project in a trusted local workspace.', 'Отвори проект със SwiftUI или Flutter в доверена локална работна папка.'));
  }
  await validateFolder(project.dir, (workspace.workspaceFolders || []).filter(w => w.uri.scheme === 'file').map(w => w.uri.fsPath));
  if (key === 'prepare') {
    const dest = await localWorkflow(project, true);
    const editor = window.tabGroups?.all.find(group => group.activeTab?.input instanceof vscode.TabInputText);
    await window.showTextDocument(Uri.file(dest), {
      viewColumn: editor?.viewColumn ?? vscode.ViewColumn?.Beside, preview: false, preserveFocus: true
    });
    return;
  }
  if (!['connect', 'dispatch', 'status', 'download', 'browser'].includes(key)) throw Error(t('Unknown GitHub action.', 'Непозната операция в GitHub.'));
  let info = await cloudInfo(project, context);
  if (!info.repository || key === 'connect') {
    info = await connect(project, context, window, info);
    if (!info || key === 'connect') return;
  }
  const { repository, branch } = info;
  if (key === 'browser') {
    await env.openExternal(Uri.parse(info.runUrl || workflowUrl(repository)));
    return;
  }
  const inputs = key === 'dispatch' && await buildInputs(project, window);
  if (key === 'dispatch' && !inputs) return;
  const confirm = t('Continue', 'Продължи');
  const label = { dispatch: t('Check workflow', 'Проверка на workflow файла'), status: t('Check build', 'Проверка на компилацията'), download: t('Find unsigned IPA', 'Откриване на неподписан IPA файл') }[key];
  if (await window.showInformationMessage(label + ' · ' + repository + ' @ ' + branch, {
    modal: true, detail: t('Use the VS Code GitHub session (repo, workflow). This reads GitHub data. No local files will be sent.',
      'Използва се сесията на GitHub във VS Code (repo, workflow). Ще се прочетат данни от GitHub. Няма да се изпращат локални файлове.')
  }, confirm) !== confirm) return;
  const client = github(await githubSession(vscode), repository);
  const save = data => context.workspaceState.update(stateKey(project), { repository, branch, ...data });
  if (key === 'dispatch') {
    const sha = (await client.branch(branch)).commit.sha;
    await client.checkWorkflow(project, sha);
    const start = t('Run on macOS', 'Стартирай на macOS');
    const detail = [repository + ' @ ' + branch, sha, [project.kind, inputs.container, inputs.scheme].filter(Boolean).join(' · '),
      t('Runs the committed code and its dependencies on GitHub Actions. Check your macOS quota and billing. The unsigned IPA is retained for up to three days.',
        'Кодът от GitHub и зависимостите му ще се изпълнят в GitHub Actions. Провери лимита и цените за macOS. Неподписаният IPA файл се пази до три дни.')].join('\n');
    if (await window.showWarningMessage(t('Build an unsigned iPhone app?', 'Да се компилира ли неподписано приложение за iPhone?'), { modal: true, detail }, start) !== start) return;
    if ((await client.branch(branch)).commit.sha !== sha) {
      throw Error(t('The branch changed. Review the new commit before starting the build.', 'Клонът се промени. Прегледай новата версия преди компилацията.'));
    }
    const result = await client.dispatch(branch, { ...inputs, expected_sha: sha });
    const runId = validId(result.workflow_run_id) ? result.workflow_run_id : undefined;
    await save({ runId, status: 'queued', sha });
    return;
  }
  const run = await chooseRun(client, project, info, window);
  if (!run) return;
  const current = { runId: run.id, sha: run.head_sha, status: statusOf(run), ipa: info.ipa };
  await save(current);
  if (key === 'status') return;
  if (current.status !== 'success') throw Error(t('Download after the workflow succeeds. Current status is ', 'Изтегли след успешна компилация. Текущо състояние ') + current.status);
  await client.checkWorkflow(project, current.sha);
  const ipa = await download(vscode, client, run);
  if (ipa) await save({ ...current, ipa });
  return ipa;
}

module.exports = { cloudAction, cloudInfo, githubSession, rememberRepository, validRepository, validBranch, matchesWorkflow };

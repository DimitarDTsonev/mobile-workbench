'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { t } = require('./i18n');
const { contains, validateFolder } = require('./projects');

const presets = { code: .35, chat: .36, debug: .38, design: .68, compare: .73, external: .22 };
function layout(mode, column) {
  if (!Object.hasOwn(presets, mode) || ![1, 2].includes(column)) return;
  return { orientation: 0, groups: [1, 2].map(n => ({ size: column === n ? presets[mode] : 1 - presets[mode] })) };
}
function simple(value) {
  return [0,1].includes(value?.orientation) && Array.isArray(value.groups) && value.groups.length === 2 && value.groups.every(
    group => group && !group.groups && Number.isFinite(group.size) && group.size > 0
  );
}
// VS Code can report serialized grid sizes in pixels. Store the ratio so a
// restored split still fits after the window has moved to another display.
function normalizedSplit(value) {
  if (!simple(value)) return;
  const total = value.groups[0].size + value.groups[1].size;
  if (!Number.isFinite(total)) return;
  return { orientation: value.orientation, groups: value.groups.map(({size}) => ({size: size / total})) };
}
function issueList(project, diagnostics) {
  const issues = [];
  if (project?.sample || !project?.dir) return issues;
  for (const [uri, rows] of diagnostics) {
    if (uri.scheme !== 'file' || !contains(project.dir, uri.fsPath)) continue;
    for (const d of rows) {
      if (![0,1].includes(d.severity) || issues.length >= 100) continue;
      issues.push({ uri, range: d.range, severity: d.severity,
        file: path.relative(project.dir, uri.fsPath), line: d.range.start.line + 1,
        message: String(d.message).split('\n')[0].slice(0, 256) });
    }
  }
  return issues.sort((a,b) => a.severity - b.severity);
}

// Diagnostics use host-side IDs. A webview cannot request arbitrary paths or commands.
class Desktop {
  constructor(context, host, getProject, notify) {
    this.context = context;
    this.host = host;
    this.getProject = getProject;
    this.notify = notify;
    this.issues = new Map();
    this.serial = 0;
    const update = () => {
      if (!this.showing) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.refresh(), 180);
    };
    const taskProcesses = new WeakMap();
    context.subscriptions.push(this, host.languages.onDidChangeDiagnostics(update),
      host.debug.onDidChangeActiveDebugSession(update), host.debug.onDidChangeBreakpoints(update),
      host.tasks.onDidStartTaskProcess(event => {
        if (event.execution.task.definition.type === 'mobileWorkbench' && event.processId > 0) {
          taskProcesses.set(event.execution, event.processId);
        }
      }),
      host.tasks.onDidEndTaskProcess(event => {
        if (event.execution.task.definition.type !== 'mobileWorkbench') return;
        this.lastTask = { name: event.execution.task.name, code: event.exitCode };
        update();
        const pid = taskProcesses.get(event.execution);
        taskProcesses.delete(event.execution);
        if (!pid || event.exitCode !== 0 || !this.autoHide) return;
        const terminal = host.window.activeTerminal;
        // A task tab can include a source prefix. The process identifies the
        // actual terminal even if another tab has the same display name.
        if (terminal) void terminal.processId.then(id => {
          if (id === pid && terminal === host.window.activeTerminal && this.autoHide) terminal.hide();
        }, () => {});
      }));
  }
  get autoHide() { return this.context.workspaceState.get('hideSuccessfulTasks', false); }
  dispose() { clearTimeout(this.timer); this.showing = false; this.issues.clear(); }
  refresh() {
    const { languages, debug } = this.host;
    const project = this.getProject();
    this.issues.clear();
    const issues = issueList(project, languages.getDiagnostics()).map(({uri, range, ...row}, index) => {
      const id = String(++this.serial) + '.' + index;
      this.issues.set(id, {uri, range, project});
      return { id, ...row };
    });
    this.notify({ issues, autoHide: this.autoHide, saved: simple(this.context.workspaceState.get('workspaceSplit')),
      lastTask: this.lastTask, session: debug.activeDebugSession?.name,
      breakpoints: debug.breakpoints.filter(b => b.enabled).length });
  }
  async run(key, panel, edit) {
    const { commands, window, workspace, debug, Uri, ViewColumn } = this.host;
    const project = this.getProject();
    if (!workspace.isTrusted || this.host.env.remoteName || !panel) return;
    if (key?.issue && this.issues.has(key.issue)) {
      const { project: owner, uri, range } = this.issues.get(key.issue);
      if (project !== owner) return;
      const roots = (workspace.workspaceFolders || []).filter(w => w.uri.scheme === 'file').map(w => w.uri.fsPath);
      await validateFolder(project.dir, roots);
      if (!contains(await fs.realpath(project.dir), await fs.realpath(uri.fsPath)) || !(await fs.lstat(uri.fsPath)).isFile()) return;
      return window.showTextDocument(uri, { selection: range, viewColumn: panel.viewColumn === 1 ? ViewColumn.Two : ViewColumn.One });
    }
    if (typeof key !== 'string') return;
    if (key === 'close') return this.dispose();
    if (key === 'refresh') this.showing = true;
    if (key === 'refresh') return this.refresh();
    if (key === 'autoHide') await this.context.workspaceState.update('hideSuccessfulTasks', !this.autoHide);
    if (key === 'problems') return commands.executeCommand('workbench.actions.view.problems');
    if (key === 'debugger') return commands.executeCommand('workbench.view.debug');
    if (key === 'breakpoint') {
      if (!project?.entry || project.sample) return;
      await edit();
      return commands.executeCommand('editor.debug.action.toggleBreakpoint');
    }
    if (key === 'start') {
      if (project.sample || !project.dir) return;
      const folder = workspace.getWorkspaceFolder(Uri.file(project.dir));
      if (!folder) return;
      const configurations = workspace.getConfiguration('launch', folder.uri).get('configurations', []);
      const items = (Array.isArray(configurations) ? configurations : []).filter(c => typeof c?.name === 'string').map(c =>
        ({ label: c.name, description: c.type, config: c.name }));
      if (project.kind === 'flutter' && this.host.extensions.getExtension('Dart-Code.dart-code')) {
        items.unshift({label: 'Flutter · ' + project.name,
          config: { type:'dart', request:'launch', name:'Mobile Workbench · Flutter', cwd: project.dir, program:path.join(project.dir,'lib','main.dart') }});
      }
      if (!items.length) {
        void window.showInformationMessage(t('Add a compatible debugger and a launch configuration in Run and Debug.', 'Добави съвместим дебъгер и конфигурация в Run and Debug.'));
        return commands.executeCommand('workbench.view.debug');
      }
      const selected = await window.showQuickPick(items, { title:t('Choose a debug configuration', 'Избери конфигурация за дебъгване') });
      if (!selected) return;
      const start = t('Start debugging','Стартирай дебъгване');
      if (await window.showWarningMessage(start + ' · ' + selected.label, { modal:true,
        detail: folder.uri.fsPath + '\n' + t('The selected adapter can run project code, tasks and install the app on its target device. Review launch.json and the device selection first.',
          'Дебъгерът може да изпълни кода на проекта, задачи и да инсталира приложението на избраното устройство. Провери launch.json и избраното устройство.')
      }, start) === start) await debug.startDebugging(folder, selected.config);
    }
    const actions = { pause: 'pause', continue: 'continue', step: 'stepOver', into: 'stepInto', out: 'stepOut', stop: 'stop' };
    if (Object.hasOwn(actions, key) && debug.activeDebugSession) return commands.executeCommand('workbench.action.debug.' + actions[key]);
    if (Object.hasOwn(presets, key) || key === 'save' || key === 'restore') {
      if (Object.hasOwn(presets, key) && window.tabGroups.all.length === 1 && project.entry && !project.sample) await edit();
      if (window.tabGroups.all.length === 2 && [1,2].includes(panel.viewColumn)) {
        const previous = normalizedSplit(await commands.executeCommand('vscode.getEditorLayout'));
        if (simple(previous)) {
          if (key === 'save') await this.context.workspaceState.update('workspaceSplit', previous);
          else {
            const next = key === 'restore' ? this.context.workspaceState.get('workspaceSplit') : layout(key, panel.viewColumn);
            if (simple(next)) await commands.executeCommand('vscode.setEditorLayout', next);
          }
        }
      } else if (['save','restore'].includes(key)) {
        void window.showInformationMessage(t('Open exactly two editor groups to save a split.', 'Отвори точно две редакторски групи, за да запазиш разделянето.'));
      }
      if (key === 'chat') await commands.executeCommand('workbench.action.chat.open');
      if (key === 'debug') await commands.executeCommand('workbench.view.debug');
      if (key === 'external' && !project.sample && project.entry) await edit();
    }
    if (this.showing) this.refresh();
  }
}
module.exports = { Desktop, layout, simple, normalizedSplit, issueList };

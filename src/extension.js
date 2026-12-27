'use strict';
const { t, setLanguage, language } = require('./i18n');
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const qr = require('../vendor/qrcode');
const { startServer } = require('./server');
const { exportSite } = require('./export');
const { environment } = require('./catalog');
const { validName, localUrl, lanChoices, contains, validateProject, newProjectPath, createWeb } = require('./projects');
const { confirm, external, terminal, runExpo, listTools, toolAction } = require('./actions');
const { platforms, isNative, example, reopen, fromFile, outlineFor, addWorkflow } = require('./screens');
const { createNative } = require('./native-projects');
const { nativeAction, detectRuntime } = require('./runtime');
const { profiles } = require('../media/devices');
const { initSetup, setupPlans, runSetup, isSettingUp } = require('./setup');
const { highlighter } = require('./highlight');
const { connectEmulator, pngFrame } = require('./emulator');
const { editDependencies } = require('./dependencies');
const { swiftSources, swiftProjectForRun } = require('./swift-sources');
const { HomeLink } = require('./home-link');
const { homeAssets, homeSettings, supportedHome, customizeHome } = require('./home-screen');
const { addWebClipDownload } = require('./web-clip');
const { Desktop } = require('./workspace');
const { releaseState, releaseAction } = require('./release');
const { Hardware } = require('./hardware');
const { Delivery, iosProject, androidProject } = require('./delivery');
const { startSwiftBridge, startFileBridge } = require('./phone-bridge');
const { swiftSession } = require('./swift-session');

const { window, workspace, commands, Uri, ViewColumn } = vscode;
const rootFolders = () => (workspace.workspaceFolders || []).filter(w => w.uri.scheme === 'file').map(w => w.uri.fsPath);
const file = entry => Uri.file(entry);
const scan = async () => Object.assign({}, ...await Promise.all([environment(), detectRuntime()]));
const highlightMode = () => workspace.getConfiguration('mobileWorkbench').get('highlight', 'adaptive');

async function chooseFolder(title, initial) {
  const result = await window.showOpenDialog({
    defaultUri: initial && file(initial), title, canSelectFiles: false,
    canSelectFolders: true, canSelectMany: false
  });
  return result?.[0]?.fsPath;
}

function qrImage(url) {
  const code = qr(0, 'M');
  code.addData(url);
  code.make();
  return code.createDataURL(5);
}

class Workbench {
  constructor(context) {
    this.context = context;
    this.tree = new vscode.EventEmitter();
    context.subscriptions.push(this.tree);
    this.demo = { dir: context.asAbsolutePath('starter'), name: 'Trails', kind: 'demo' };
    this.active = example('swiftui');
    this.paint = highlighter(vscode, context);
    this.hardware = new Hardware({ changed: () => { if (this.panel && this.env) void this.send(); } });
    context.subscriptions.push(this.hardware);
    this.desktop = new Desktop(context, vscode, () => this.active, report =>
      void this.panel?.webview.postMessage({ type: 'bench', channel: this.channel, report }));
    this.projects = context.workspaceState.get('projects', []);
    this.appearance = context.globalState.get('appearance', { hue: 'violet', noGlow: false });
    this.status = window.createStatusBarItem(vscode.StatusBarAlignment.Left, 80);
    this.status.text = t('$(radio-tower) Stop phone sharing', '$(radio-tower) Спри достъпа от телефона');
    this.status.command = 'mobileWorkbench.stop';
    context.subscriptions.push(this.status);
    this.pending = Promise.resolve();
  }

  menu() {
    return [
      ['open', 'device-mobile', t('Open Studio', 'Отвори студиото')],
      ['projects', 'folder-opened', t('Projects and demos', 'Проекти и примери')],
      ['devices', 'radio-tower', t('Devices', 'Устройства')],
      ['setup', 'checklist', t('Set up environment', 'Настрой средата')],
      ['compare', 'split-horizontal', t('Compare devices', 'Сравни устройства')],
      ['release', 'package', t('Release manager', 'Подготовка за издаване')],
      ['tools', 'extensions', t('Tools and libraries', 'Инструменти и библиотеки')],
      ['new', 'new-file', t('New mobile app', 'Ново приложение')],
      ['run', 'play', t('Run app', 'Стартирай')],
      ['language', 'globe', t('Language', 'Език') + '  ·  ' + language().toUpperCase()],
      ['stop', 'radio-tower', t('Stop phone sharing', 'Спри достъпа от телефона')]
    ].map(([command, icon, label]) => {
      const item = new vscode.TreeItem(label);
      item.iconPath = new vscode.ThemeIcon(icon);
      item.command = { command: 'mobileWorkbench.' + command, title: label };
      return item;
    });
  }

  async changeLanguage(key) {
    if (!['en','bg'].includes(key)) return;
    await workspace.getConfiguration('mobileWorkbench').update('language', key, vscode.ConfigurationTarget.Global);
    if (language() !== key) await this.applyLanguage(key);
  }

  async applyLanguage(key) {
    setLanguage(key);
    this.live?.session?.language(key);
    this.tree.fire(undefined);
    this.status.text = t('$(radio-tower) Stop phone sharing', '$(radio-tower) Спри достъпа от телефона');
    if (!this.panel || !this.env) return;
    if (this.screen) this.screen = await this.readScreen(this.active);
    return this.send();
  }

  enqueue(work) {
    this.pending = this.pending.then(work).catch(error => {
      void window.showErrorMessage('Mobile Workbench · ' + error.message);
    });
    return this.pending;
  }

  async open(tab, project, runSwift = false) {
    if (!workspace.isTrusted || vscode.env.remoteName) {
      throw Error(t('Open a trusted local folder in VS Code for desktop.', 'Отвори доверена локална папка в настолната версия на VS Code.'));
    }
    if (this.panel) {
      this.panel.reveal();
      this.tab = tab;
      if (project) {
        await this.use(project, tab);
        if (runSwift) return this.startSwift();
        return;
      }
      return this.send(tab);
    }
    const media = Uri.joinPath(this.context.extensionUri, 'media');
    const template = await fs.readFile(this.context.asAbsolutePath('media/index.html'), 'utf8');
    this.newSplit = window.tabGroups.all.length === 1 && !!window.activeTextEditor;
    const panel = window.createWebviewPanel('mobileWorkbench.preview', 'Mobile Workbench',
      project || window.activeTextEditor ? ViewColumn.Beside : ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] });
    this.panel = panel;
    this.channel = crypto.randomBytes(24).toString('hex');
    this.tab = tab;
    this.requested = project;
    this.requestedRun = runSwift;
    const { webview } = panel;
    panel.iconPath = Uri.joinPath(media, 'icon.png');
    panel.onDidChangeViewState(() => {
      if (!panel.visible) { this.stopMirror(); this.stopSwift(); }
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.closePreview();
      this.active = example('swiftui');
    });
    webview.onDidReceiveMessage(message => {
      if (message && typeof message.action === 'string') {
        if (message.action === 'stop' && this.panel === panel) { this.stopPhone(); void this.send(); }
        else void this.enqueue(() => this.panel === panel && this.handle(message));
      }
    });
    this.env = await scan();
    if (this.panel !== panel) return;
    webview.html = template
      .replaceAll('{{channel}}', this.channel)
      .replaceAll('{{nonce}}', crypto.randomBytes(24).toString('hex'))
      .replaceAll('{{base}}', webview.asWebviewUri(media).toString())
      .replaceAll('{{source}}', webview.cspSource);
  }

  async send(tab, devicePlatform) {
    if (!this.panel) return;
    const { name, kind, url, dir, sample, loose } = this.active;
    const preferred = workspace.getConfiguration('mobileWorkbench').inspect('device');
    const panel = this.panel;
    const tools = listTools(this.env);
    const current = this.active;
    const [setup, delivery, production] = await Promise.all([
      setupPlans(tools, language(), current), this.delivery?.state(), releaseState(current, this.context)
    ]);
    if (panel !== this.panel || current !== this.active) return;
    return panel.webview.postMessage({
      language: language(), setup, installing: isSettingUp(), host: process.platform, type: 'state', channel: this.channel, tab, devicePlatform, name, kind,
      sample, loose, hasWrapper: this.active.hasWrapper, runtime: this.env, highlight: highlightMode(),
      appearance: this.appearance, ...this.screen,
      url: this.server?.url || url, label: kind === 'demo' || sample ? t('Sample project', 'Примерен проект') : workspace.asRelativePath(dir),
      device: preferred?.workspaceFolderValue ?? preferred?.workspaceValue ?? preferred?.globalValue,
      projects: this.projects.map(p => ({ name: p.name, kind: p.kind, label: workspace.asRelativePath(p.dir) })),
      tools, hardware: this.hardware.state(), delivery, production, focusedSources: !!this.focusedSources, home: this.homeInfo && {
        name: this.homeInfo.name, saved: this.homeSaved, custom: this.homeInfo.custom,
        icon: this.homeInfo.custom ? 'data:image/png;base64,' + this.homeInfo.icon.toString('base64') : undefined
      },
      share: this.phone && {
        url: this.phone.url, qr: this.phone.qr, profileQr: this.phone.profileQr, kind: this.phone.kind, expires: this.phone.expires,
        name: this.phone.name, home: this.phone.home, resumed: this.phone.resumed, viewers: this.phone.viewers, downloads: this.phone.downloads
      }
    });
  }

  stopMirror() {
    if (!this.mirror && !this.imageMode) return;
    this.mirror?.stop();
    this.mirror = undefined;
    this.imageMode = false;
    void this.panel?.webview.postMessage({ type: 'frame', channel: this.channel });
  }

  stopSwift(error) {
    if (!this.live) return;
    clearTimeout(this.live.restart);
    this.live.session?.stop();
    this.live = undefined;
    void this.panel?.webview.postMessage({ type: 'swift', channel: this.channel, error });
  }

  swiftOptions() {
    return { mode: this.focusedSources ? 'focused' : 'all', cache: this.swiftCache };
  }

  async startSwift() {
    const panel = this.panel;
    if (!panel || this.active.kind !== 'swiftui' || !workspace.isTrusted || vscode.env.remoteName) return;
    this.stopMirror();
    this.stopSwift();
    const live = this.live = { id: crypto.randomBytes(12).toString('hex') };
    const send = data => {
      if (this.live === live) void panel.webview.postMessage({ type: 'swift', channel: this.channel, id: live.id, ...data });
    };
    send({ loading: true });
    try {
      const current = this.active.sample ? example('swiftui') : await reopen(this.active, rootFolders());
      live.project = await swiftProjectForRun(current, rootFolders());
      const sources = await swiftSources(live.project, workspace.textDocuments, this.swiftOptions());
      if (this.live !== live) return;
      live.session = swiftSession(sources, frame => send({ frame }), error => {
        if (this.live === live) this.stopSwift(error);
      });
    } catch (error) {
      if (this.live === live) this.stopSwift(error.message);
    }
  }

  saved(document) {
    this.refreshScreen(document);
    const live = this.live;
    const project = live?.project;
    const { scheme, fsPath } = document.uri;
    const phone = this.phone;
    if (phone?.kind === 'swift' && scheme === 'file' && fsPath.endsWith('.swift') &&
        (phone.project.loose ? !path.relative(phone.project.entry, fsPath) : contains(phone.project.dir, fsPath))) {
      clearTimeout(phone.refresh);
      phone.refresh = setTimeout(() => this.enqueue(async () => {
        if (phone !== this.phone) return;
        const saved = await reopen(phone.project, rootFolders());
        const sources = await swiftSources(saved, [], this.swiftOptions());
        if (phone === this.phone) phone.reload(sources);
      }), 220);
    }
    if (!project || scheme !== 'file' || !fsPath.endsWith('.swift') ||
        (project.loose ? path.relative(project.entry, fsPath) : !contains(project.dir, fsPath))) return;
    clearTimeout(live.restart);
    live.restart = setTimeout(() => this.enqueue(() => this.live === live && this.startSwift()), 200);
  }

  async connect() {
    const panel = this.panel;
    this.stopMirror();
    const mirror = await connectEmulator(
      frame => panel.webview.postMessage({ type: 'frame', channel: this.channel, frame }),
      error => { this.stopMirror(); void window.showErrorMessage('Android Emulator · ' + error.message); }
    );
    if (!mirror) return;
    if (this.panel !== panel || !panel.visible) return mirror.stop();
    this.mirror = mirror;
    void mirror.start();
  }

  async showPhoto() {
    const selected = await window.showOpenDialog({ title: t('Open a simulator PNG', 'Отвори PNG от симулатор'), filters: { PNG: ['png'] }, canSelectMany: false });
    if (!selected?.length || !this.panel) return;
    const target = selected[0].fsPath;
    const info = await fs.lstat(target);
    if (!info.isFile() || info.size > 12 * 1024 * 1024) throw Error(t('Choose a PNG up to 12 MB.', 'Избери PNG файл до 12 MB.'));
    const frame = pngFrame(await fs.readFile(target));
    this.stopSwift();
    this.stopMirror();
    this.imageMode = true;
    return this.panel?.webview.postMessage({ type: 'frame', channel: this.channel, frame });
  }

  async newNative() {
    const option = await window.showQuickPick(Object.entries(platforms).map(([key, p]) => ({
      label: p.label, description: p.detail, key
    })), { title: t('Choose a mobile framework', 'Избери технология за мобилното приложение') });
    if (!option) return;
    const pick = await window.showQuickPick([
      { label: t('Explore Focus before setup', 'Преглед на Focus преди настройка'), mode: 'demo' },
      { label: t('Create an editable copy of Focus', 'Създай копие на Focus'), mode: 'copy' },
      { label: t('Start blank', 'Започни на чисто'), mode: 'blank' }
    ], { title: option.label });
    if (!pick) return;
    if (pick.mode === 'demo') return this.open('preview', example(option.key));
    return this.create(option.key, pick.mode === 'blank');
  }

  async workflow() {
    const { dir } = this.active;
    if (!await confirm(t('Add a local GitHub Actions workflow?', 'Да добавя ли локален файл за GitHub Actions?'),
      dir + t('\n\nUse this folder as the repository root. You can upload it to GitHub and start the workflow manually. macOS minutes may cost money. Adding this file does not upload code.', '\n\nПриема тази папка за корен на бъдещото хранилище. Стартира се ръчно от GitHub след качване от теб. macOS може да изразходва платени минути. Файлът не качва кода автоматично.'), t('Add file', 'Добави файл'))) return;
    const dest = await addWorkflow(dir);
    await window.showTextDocument(file(dest), { preview: false, viewColumn: ViewColumn.Beside });
  }

  async findDevice() {
    const featured = new Map([
      ['iPhone 17 Pro', 'Ozone · 2026'],
      ...['Galaxy A57 5G', 'HONOR Magic8 Lite 5G', 'Redmi Note 15 Pro+ 5G'].map(id => [id, 'Yettel · 2026']),
      ...['iPhone 15', 'Redmi Note 14 Pro', 'Infinix Note 40 Pro', 'CMF Phone 1 5G'].map(id => [id, 'Yettel · 2025'])
    ]);
    const row = (id, info) => {
      const { brand, width, height } = profiles[id];
      const label = language() === 'bg' ? id.replace(' · Cover', ' · Външен').replace(' · Open', ' · Разгънат') : id;
      return { label, id, description: [brand, width + ' × ' + height, info].filter(Boolean).join('  ·  ') };
    };
    const separator = label => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const pick = await window.showQuickPick([
      separator(t('Bulgarian retailer selections', 'Подбор от български търговци')),
      ...Array.from(featured, ([id, info]) => row(id, info)),
      separator(t('All display profiles', 'Всички екрани')),
      ...Object.keys(profiles).map(id => row(id)),
      { id: 'Custom', label: t('Custom size', 'Размер по избор') }
    ], {
      title: t('Find a display', 'Намери екран'), matchOnDescription: true,
      placeHolder: t('Search by model, brand or logical size', 'Търси по модел, марка или логически размер')
    });
    if (pick) return this.panel?.webview.postMessage({ type: 'device', channel: this.channel, key: pick.id });
  }

  async chooseScreen() {
    const { dir, kind } = this.active;
    const result = await window.showOpenDialog({
      title: t('Select a screen to preview', 'Избери екран за преглед'), defaultUri: file(dir), canSelectMany: false,
      filters: { [platforms[kind].label]: [platforms[kind].ext.slice(1)] }
    });
    if (result?.length) {
      await this.use({ ...this.active, entry: result[0].fsPath });
      if (this.panel) await this.edit();
    }
  }

  async readScreen(project) {
    const document = workspace.textDocuments.find(d => d.uri.scheme === 'file' && !path.relative(d.uri.fsPath, project.entry));
    return outlineFor(project, document);
  }

  refreshScreen(document) {
    const project = this.active;
    if (!this.panel || !isNative(project.kind) || (document && path.relative(project.entry, document.uri.fsPath))) return;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(async () => {
      const version = ++this.update;
      try {
        const next = await this.readScreen(project);
        if (this.active !== project || version !== this.update) return;
        this.screen = next;
        this.paint(project.entry, highlightMode());
        await this.panel?.webview.postMessage({ type: 'layout', channel: this.channel, ...next });
      } catch (error) {
        if (this.active === project) void window.showWarningMessage(t('Preview · ', 'Преглед · ') + error.message);
      }
    }, 170);
  }

  stopPhone() {
    clearTimeout(this.timeout);
    this.status.hide();
    const phone = this.phone;
    this.phone = undefined;
    clearTimeout(phone?.refresh);
    void phone?.close();
  }

  closePreview() {
    this.stopSwift();
    this.stopMirror();
    this.paint(undefined, 'off');
    this.update = 0;
    this.screen = undefined;
    this.desktop.dispose();
    this.swiftCache?.clear();
    this.hardware.stopLogs();
    this.delivery = undefined;
    this.homeLink = this.homeInfo = this.homeSaved = undefined;
    this.stopPhone();
    clearTimeout(this.debounce);
    this.watcher?.dispose();
    this.watcher = undefined;
    void this.server?.close();
    this.server = undefined;
  }

  async use(project, tab = 'preview') {
    const panel = this.panel;
    if (!panel) return;
    const native = isNative(project.kind);
    if (native) {
      project = project.sample ? example(project.kind) : await reopen(project, rootFolders());
    } else if (project !== this.demo) await validateProject(project, rootFolders());
    const screen = native ? await this.readScreen(project) : undefined;
    const link = supportedHome(project) ? new HomeLink(this.context, project) : undefined;
    const appearance = link && await homeSettings(this.context, project, link.key);
    const saved = link && !!(await link.read().catch(() => undefined));
    const serve = ['web', 'demo'].includes(project.kind);
    const server = serve ? await startServer({ root: project.dir }) : undefined;
    if (this.panel !== panel) return server?.close();
    this.closePreview();
    this.active = project;
    this.swiftCache = new Map();
    this.focusedSources = !project.sample && !project.loose && project.kind === 'swiftui' &&
      this.context.workspaceState.get('swiftFocus:' + project.dir, false);
    this.homeLink = link;
    this.homeInfo = appearance;
    this.homeSaved = saved;
    this.delivery = new Delivery(this.context, project, () => this.active === project && this.send());
    this.screen = screen;
    this.server = server;
    if (native && !project.sample) {
      this.paint(project.entry, highlightMode());
      const watcher = workspace.createFileSystemWatcher(new vscode.RelativePattern(file(path.dirname(project.entry)), path.basename(project.entry)));
      watcher.onDidChange(() => this.refreshScreen());
      watcher.onDidCreate(() => this.refreshScreen());
      this.watcher = watcher;
    }
    if (serve) {
      const watcher = workspace.createFileSystemWatcher(new vscode.RelativePattern(file(project.dir), '**/*'));
      const reload = () => {
        clearTimeout(this.debounce);
        this.debounce = setTimeout(() => {
          server.reload();
          if (this.phone?.kind === 'web') this.phone.reload();
        }, 130);
      };
      watcher.onDidCreate(reload);
      watcher.onDidDelete(reload);
      watcher.onDidChange(reload);
      this.watcher = watcher;
    }
    if (project !== this.demo && !project.sample && !project.loose) {
      this.projects = [project, ...this.projects.filter(p => p.dir !== project.dir || p.kind !== project.kind)];
      await this.context.workspaceState.update('projects', this.projects);
    }
    await this.context.workspaceState.update('selectionV2', project === this.demo ? 'webDemo' :
      project.sample || project.loose ? project.kind : 'project');
    await this.send(tab);
  }

  async create(key, blank = false) {
    const roots = rootFolders();
    if (!roots.length) throw Error(t('Open a local folder via File → Open Folder.', 'Отвори локална работна папка от File → Open Folder.'));
    const base = roots.length === 1 ? roots[0] : (await window.showWorkspaceFolderPick())?.uri.fsPath;
    if (!base) return;
    const desired = isNative(key) ? (blank ? 'my-' : 'focus-') + key : 'my-app';
    const used = new Set((await fs.readdir(base)).map(s => s.toLowerCase()));
    let value = desired;
    for (let i = 2; used.has(value); ++i) value = desired + '-' + i;
    const name = await window.showInputBox({
      title: t('New app in ', 'Ново приложение в ') + base, value,
      validateInput: s => used.has(s.toLowerCase()) ? t('Name already in use.', 'Името вече е заето.') : validName(s) ? undefined : t('Start with a lowercase Latin letter. Use up to 48 lowercase letters, digits and hyphens.', 'Започни с малка латинска буква. До 48 букви, цифри и тирета.')
    });
    if (!name) return;
    if (key === 'expo') {
      await newProjectPath(base, name);
      return runExpo(base, 'create', name);
    }
    const project = isNative(key) ? await createNative(base, name, key, blank) :
      await createWeb(base, name, key === 'starter' ? this.demo.dir : undefined);
    if (!this.panel) await this.open('preview', project);
    else await this.use(project);
    if (this.requested === project) return this.editFile(project.entry);
    if (this.panel) await this.edit();
  }

  async attach(kind) {
    const dir = await chooseFolder(isNative(kind) ? t('Select project root · ', 'Избери корена на проекта · ') + platforms[kind].label : {
      web: t('Select a public folder containing index.html', 'Избери публична папка с index.html'), expo: t('Select the Expo folder containing package.json', 'Избери папката с package.json на Expo проекта'),
      local: t('Select the app folder for your local server', 'Избери папката на приложението с локален сървър')
    }[kind], rootFolders()[0]);
    if (!dir) return;
    let url;
    if (kind === 'local') {
      url = await this.askUrl('http://localhost:5173/');
      if (!url) return;
    }
    const name = path.basename(path.basename(dir) === 'web' ? path.dirname(dir) : dir);
    return this.use({ dir, name, kind, url });
  }

  async askUrl(value) {
    const result = await window.showInputBox({
      title: t('Running HTTP server address', 'HTTP адрес на работещия уеб сървър'), value,
      validateInput: s => localUrl(s) ? undefined : t('Use localhost or 127.0.0.1 and a port between 1024 and 65535.', 'Използвай localhost или 127.0.0.1 и порт между 1024 и 65535.')
    });
    return result && localUrl(result);
  }

  async edit() {
    const { dir, kind } = this.active;
    if (kind === 'demo') return this.create('starter');
    if (this.active.sample) return this.create(kind);
    if (isNative(kind)) return this.editFile(this.active.entry);
    const target = kind === 'local' ? (await window.showOpenDialog({ defaultUri: file(dir), canSelectMany: false }))?.[0]
      : file(path.join(dir, kind === 'expo' ? 'package.json' : 'index.html'));
    if (target && target.scheme === 'file') return this.editFile(target.fsPath);
  }

  async editFile(target) {
    if (!target || !this.panel) return;
    const split = window.tabGroups.all.length === 1;
    await window.showTextDocument(file(target), {
      preview: false, viewColumn: this.panel.viewColumn === ViewColumn.One ? ViewColumn.Beside : ViewColumn.One
    });
    if (split) await this.arrange(true);
  }

  async arrange(automatic = false) {
    if (automatic && (this.appearance.layout || 'auto') !== 'auto') return;
    const side = this.panel?.viewColumn;
    if (window.tabGroups.all.length !== 2 || ![1,2].includes(side) ||
        !window.visibleTextEditors.some(ed => ed.viewColumn !== side)) {
      if (!automatic) return window.showInformationMessage(t('Open code next to Studio in exactly two editor groups first.',
        'Първо отвори кода до студиото в точно две редакторски групи.'));
      return;
    }
    try {
      await commands.executeCommand('vscode.setEditorLayout', {
        orientation: 0, groups: [1,2].map(n => ({ size: side === n ? 0.36 : 0.64 }))
      });
    } catch (error) {
      if (!automatic) throw error;
    }
  }

  async homeAction(key) {
    const link = this.homeLink;
    if (!link || this.phone || !this.panel || !supportedHome(this.active)) return;
    if (key === 'share' || key === 'profile') {
      return this.share(this.active.kind === 'swiftui' ? 'swift' : 'web', undefined, true, key);
    }
    if (key === 'forget') {
      if (!await confirm(t('Forget the Home Screen link?', 'Да забравя ли връзката за началния екран?'),
        t('The saved icon will stop working. Next time, add the new link to your Home Screen again.', 'Запазената икона ще спре да работи. Следващия път добави новата връзка към началния екран.'),
        t('Forget link', 'Забрави връзката'))) return;
      await link.forget();
      if (this.homeLink === link) this.homeSaved = false;
    } else if (['icon', 'name', 'reset'].includes(key)) {
      const project = this.active;
      await customizeHome(this.context, project, link.key, key);
      const appearance = await homeSettings(this.context, project, link.key);
      if (this.homeLink === link) this.homeInfo = appearance;
    }
  }

  async share(kind = 'web', platform, stay = false, homeAction) {
    if (this.phone || !this.panel || !workspace.isTrusted || vscode.env.remoteName) return;
    if (kind === 'web' && !this.server) return;
    const current = this.active;
    const panel = this.panel;
    let project, item, warning;
    if (kind === 'swift') {
      if (current.kind !== 'swiftui') return;
      project = current.sample ? example('swiftui') : await reopen(current, rootFolders());
      warning = t('Anyone with the URL can use the supported SwiftUI preview and see rendered data, including updates from saved Swift files. Only use test data.', 'Всеки с адреса може да използва прегледа на поддържаните части от SwiftUI и да вижда показаните данни и промените при запис на Swift файлове. Използвай само тестови данни.');
    } else if (kind === 'package') {
      item = await this.delivery.checkedPackage(platform);
      warning = t('Anyone with the URL on this network can download this file. Copies already downloaded will remain on the device.', 'Всеки в мрежата с адреса може да изтегли този файл. Изтеглените копия ще останат на устройството.');
    } else if (kind === 'web') {
      warning = t('Anyone with the URL can read web files in this folder. Share only public files.', 'Всеки с адреса може да чете уеб файловете от тази папка. Споделяй само публични файлове.');
    } else return;
    const profile = homeAction === 'profile';
    const asApp = profile || homeAction === 'share';
    const link = asApp && this.homeLink;
    const appearance = asApp && this.homeInfo;
    if (asApp && (!link || !appearance || item)) return;
    const saved = link && await link.read();
    const options = lanChoices();
    if (!options.length) throw Error(t('No private IPv4 address found. Connect the phone and computer to the same home network.', 'Не откривам частен IPv4 адрес. Свържи компютъра и телефона към една домашна мрежа.'));
    const network = saved ? options.find(n => n.description === saved.host) :
      options.length === 1 ? options[0] : await window.showQuickPick(options, { title: t('Network used by the phone', 'Мрежата, към която е свързан телефонът') });
    if (saved && !network) throw Error(t('The saved network address is unavailable. Reconnect to that Wi-Fi or choose Forget link and add the new icon.', 'Запазеният адрес липсва. Свържи се към същата мрежа или избери „Забрави връзката“ и добави новата икона.'));
    if (!network) return;
    const detail = [
      item?.file || current.dir, network.label + ' · ' + network.description, warning,
      asApp && (appearance.name + ' · ' + (appearance.custom ? t('Custom PNG', 'Собствен PNG') : t('Default icon', 'Стандартна икона')) + '\n' +
        (saved ? t('This reactivates the saved link for everyone who has it.', 'Връзката отново ще работи за всички, които я имат.') :
          t('Save this link in VS Code secret storage to reuse the icon. Anyone with the link can access the preview whenever you enable it.', 'Запази връзката в защитеното хранилище на VS Code за повторно ползване на иконата. Всеки с тази връзка ще може да отваря прегледа, когато го включиш.'))),
      profile && t('The QR code downloads an unsigned iPhone profile with one removable Web Clip. Check its address and reject any other settings.',
        'QR кодът изтегля неподписан профил за iPhone с една икона (Web Clip), която можеш да премахнеш. Провери адреса и откажи инсталирането, ако има други настройки.'),
      t('HTTP is unencrypted. Use a trusted network and never enter passwords.', 'HTTP е без криптиране. Използвай доверена мрежа и не въвеждай пароли.')
    ].filter(Boolean).join('\n\n');
    const question = profile ? t('Share the icon profile and preview?', 'Да споделя ли профила за иконата и прегледа?') :
      t('Share on the local network?', 'Да споделя ли в локалната мрежа?');
    if (!await confirm(question, detail, t('Enable for 30 minutes', 'Включи за 30 минути')) || this.panel !== panel || this.active !== current) return;
    const host = network.description;
    let phone;
    const onChange = () => { if (phone && this.phone === phone) void this.send(); };
    const home = asApp ? homeAssets(appearance, saved?.token) : undefined;
    const port = saved?.port || 0;
    try {
      if (item) phone = await startFileBridge({ host, file: item.file, approved: item, onChange });
      else if (project) phone = await startSwiftBridge({ host, sources: await swiftSources(project, [], this.swiftOptions()), onChange, home, port });
      else phone = await startServer({ root: current.dir, host, home, port });
      if (this.panel !== panel || this.active !== current) return phone.close();
      phone.qr = qrImage(phone.url);
      if (profile) {
        // Only this session offers the profile. The saved icon always opens the app.
        phone.profileUrl = addWebClipDownload(home, phone.url, appearance, link.key);
        phone.profileQr = qrImage(phone.profileUrl);
      }
      if (home && !saved) await link.save({ host, port: phone.port, token: home.token });
    } catch (error) {
      await phone?.close();
      if (saved && ['EADDRINUSE', 'EADDRNOTAVAIL', 'EACCES'].includes(error.code)) {
        throw Error(t('The saved address is busy. Stop the other preview or use Forget link to create a new Home Screen icon.',
          'Запазеният адрес е зает. Спри другия преглед или избери „Забрави връзката“ за нова икона.'));
      }
      throw error;
    }
    if (this.panel !== panel || this.active !== current) return phone.close();
    if (home) this.homeSaved = true;
    this.phone = Object.assign(phone, { kind, project, name: item?.name || appearance?.name,
      home: asApp, resumed: Boolean(saved), expires: Date.now() + 1800000 });
    this.status.show();
    this.timeout = setTimeout(() => { this.stopPhone(); void this.send(); }, 1800000);
    return this.send(stay ? 'devices' : 'preview');
  }

  async deviceAction(action, key) {
    const delivery = this.delivery;
    const project = this.active;
    if (!delivery || !workspace.isTrusted || vscode.env.remoteName) return;
    try {
      if (action === 'cloud' && iosProject(project)) {
        return await delivery.runCloud(await reopen(project, rootFolders()), key);
      }
      if (action === 'home') return await this.homeAction(key);
      if (action === 'signing') return await delivery.setExpiry(key);
      if (action === 'phonePreview') {
        if (['swift', 'web'].includes(key)) return await this.share(key, undefined, true);
        return;
      }
      if (!key || !['ios', 'android'].includes(key.platform)) return;
      const { platform } = key;
      if (action === 'hardware') {
        const apk = key.action === 'install' && platform === 'android' && delivery.packages.android ?
          (await delivery.checkedPackage('android')).file : undefined;
        const result = await this.hardware.run(key, apk, platform === 'ios' ? project.bundleId : project.applicationId);
        if (result && key.action === 'install') delivery.installed = { platform, id: key.id };
        return;
      }
      switch (key.action) {
        case 'test': return await delivery.testAction(key, this.phone);
        case 'pick': return await delivery.choose(platform);
        case 'reveal': return await commands.executeCommand('revealFileInOS', file((await delivery.checkedPackage(platform)).file));
        case 'share': return await this.share('package', platform, true);
        case 'build': if (platform === 'android' && androidProject(project)) return await delivery.buildApk(await reopen(project, rootFolders()));
      }
    } finally { if (delivery === this.delivery) await this.send(); }
  }

  async export() {
    if (!this.server) return;
    const parent = await chooseFolder(t('Where should the export folder go?', 'Къде да създам папка за публикуване?'), rootFolders()[0]);
    if (!parent) return;
    const dest = path.join(parent, this.active.name + '-site-' + Date.now());
    const { count, skipped } = await exportSite(this.active.dir, dest);
    const choice = await window.showInformationMessage(
      t('Exported files ', 'Експортирани файлове ') + count + t(' · Skipped ', ' · Пропуснати ') + skipped + '\n' + dest, t('Show', 'Покажи'));
    if (choice) await commands.executeCommand('revealFileInOS', file(dest));
  }

  async handle({ action, key }) {
    const { kind, dir, url } = this.active;
    const cwd = kind === 'demo' || this.active.sample ? rootFolders()[0] : dir;
    const native = isNative(kind);
    switch (action) {
      case 'ready': {
        if (this.newSplit) {
          this.newSplit = false;
          await this.arrange(true);
        }
        const selected = this.context.workspaceState.get('selectionV2');
        const requested = this.requested;
        const runSwift = this.requestedRun;
        this.requestedRun = false;
        this.requested = undefined;
        if (requested || (selected === 'project' && this.projects[0])) {
          try {
            await this.use(requested || this.projects[0], this.tab);
            if (runSwift) await this.startSwift();
            return;
          }
          catch (error) { void window.showWarningMessage(t('Opening the demo. ', 'Зареждам примера. ') + error.message); }
        }
        return this.use(selected === 'webDemo' ? this.demo : example(isNative(selected) ? selected : 'swiftui'), this.tab);
      }
      case 'language': return this.changeLanguage(key);
      case 'blankNative': if (isNative(key)) return this.create(key, true); break;
      case 'setup': {
        const refresh = async () => { this.env = await scan(); return this.send(); };
        try {
          await runSetup(key, listTools(this.env), language(), id => toolAction(id, this.env, cwd),
            () => this.enqueue(refresh), this.active);
        } finally { await refresh(); }
        break;
      }
      case 'desktop': return this.desktop.run(key, this.panel, () => this.edit());
      case 'focusedSources':
        if (kind === 'swiftui' && !this.active.sample && !this.active.loose && typeof key === 'boolean') {
          if (this.phone?.kind === 'swift') throw Error(t('Stop the phone preview first.', 'Спри прегледа на телефона първо.'));
          this.stopSwift();
          this.swiftCache?.clear();
          this.focusedSources = key;
          await this.context.workspaceState.update('swiftFocus:' + dir, key);
          return this.send();
        }
        break;
      case 'production': {
        if (!native || !workspace.isTrusted || vscode.env.remoteName) return;
        const project = this.active.sample ? example(kind) : await reopen(this.active, rootFolders());
        const selected = await releaseAction(project, key, this.context);
        if (!this.panel || this.active.dir !== project.dir) return;
        if (!project.sample && !project.loose) {
          const updated = await reopen(project, rootFolders());
          this.active.applicationId = updated.applicationId;
          this.active.bundleId = updated.bundleId;
        }
        if (selected?.packageFile && this.delivery) {
          await this.delivery.savePackage(selected.packageFile, selected.platform, 'picked');
          return this.send('devices', selected.platform);
        }
        return this.send();
      }
      case 'workspaceView': {
        const shortcuts = {
          files: 'workbench.action.toggleSidebarVisibility',
          chat: 'workbench.action.toggleAuxiliaryBar',
          panel: 'workbench.action.terminal.toggleTerminal',
          reset: 'workbench.action.evenEditorWidths'
        };
        if (Object.hasOwn(shortcuts, key)) return commands.executeCommand(shortcuts[key]);
        if (key === 'detach' && this.panel?.active) return commands.executeCommand('workbench.action.moveEditorToNewWindow');
        if (key === 'arrange') return this.arrange();
        break;
      }
      case 'findDevice': return this.findDevice();
      case 'sample': if (isNative(key)) return this.use(example(key)); break;
      case 'screen': if (native && !this.active.sample) return this.chooseScreen(); break;
      case 'redraw': if (native) return this.refreshScreen(); break;
      case 'appearance':
        if (['violet', 'mint', 'coral', 'cyan'].includes(key?.hue)) {
          this.appearance = { hue: key.hue, noGlow: !!key.noGlow,
            scheme: ['midnight','cloud','nordic','linen','system'].includes(key.scheme) ? key.scheme : 'midnight',
            layout: ['compact','auto','wide'].includes(key.layout) ? key.layout : 'auto' };
          return this.context.globalState.update('appearance', this.appearance);
        }
        break;
      case 'highlight':
        if (['adaptive', 'vivid', 'off'].includes(key)) {
          await workspace.getConfiguration('mobileWorkbench').update('highlight', key, vscode.ConfigurationTarget.Global);
          this.paint(this.active.entry, highlightMode());
          return this.send();
        }
        break;
      case 'theme': return commands.executeCommand('workbench.action.selectTheme');
      case 'snapshot': if (native) return this.showPhoto(); break;
      case 'mirror': if (['compose', 'flutter'].includes(kind)) return this.connect(); break;
      case 'gesture': return this.mirror?.input(key);
      case 'unmirror': this.stopSwift(); return this.stopMirror();
      case 'swiftRun': return this.startSwift();
      case 'swiftStop': return this.stopSwift();
      case 'swiftInput':
        if (this.live && this.live.id === key?.session) this.live.session?.input(key.id, key.value);
        return;
      case 'runtime':
      case 'dependencies':
      case 'workflow': {
        if (!native || this.active.sample || this.active.loose) {
          throw Error(t('Create or open a mobile app in Projects first.', 'Първо създай или отвори мобилен проект в раздел „Проекти“.'));
        }
        const current = await reopen(this.active, rootFolders());
        if (action === 'workflow' && kind === 'swiftui') return this.workflow();
        if (action === 'dependencies') return editDependencies(current);
        if (action === 'runtime') return nativeAction(current, key);
        break;
      }
      case 'demo': return this.use(this.demo);
      case 'select': if (Number.isInteger(key) && this.projects[key]) return this.use(this.projects[key]); break;
      case 'forget': {
        if (!Number.isInteger(key) || !this.projects[key]) break;
        if (this.projects[key] === this.active) await this.use(example('swiftui'), 'projects');
        this.projects.splice(key, 1);
        await this.context.workspaceState.update('projects', this.projects);
        return this.send('projects');
      }
      case 'new': if (isNative(key) || ['starter', 'blank', 'expo'].includes(key)) return this.create(key); break;
      case 'attach': if (isNative(key) || ['web', 'expo', 'local'].includes(key)) return this.attach(key); break;
      case 'address': {
        if (kind !== 'local' && kind !== 'expo') break;
        const value = await this.askUrl(url || 'http://localhost:8081/');
        if (value) return this.use({ ...this.active, url: value });
        break;
      }
      case 'edit': return this.edit();
      case 'terminal': return terminal(cwd);
      case 'tasks': return commands.executeCommand('workbench.action.tasks.runTask');
      case 'settings': return commands.executeCommand('workbench.action.openSettings', '@ext:' + this.context.extension.id);
      case 'market': return commands.executeCommand('workbench.view.extensions');
      case 'browser': if (this.server || url) return vscode.env.openExternal(Uri.parse(this.server?.url || url)); break;
      case 'cloud':
      case 'home':
      case 'signing':
      case 'delivery':
      case 'hardware':
      case 'phonePreview': return this.deviceAction(action, key);
      case 'share': return this.share();
      case 'stop': this.stopPhone(); return this.send();
      case 'copy': {
        const address = key === 'profile' ? this.phone?.profileUrl : this.phone?.url;
        if (address) return vscode.env.clipboard.writeText(address);
        break;
      }
      case 'refresh': this.env = await scan(); return this.send();
      case 'tool': await toolAction(key, this.env, cwd); return this.send();
      case 'expo': if (kind === 'expo' && key !== 'create') return runExpo(dir, key); break;
      case 'link': return external(key);
      case 'export': return this.export();
    }
  }
}

let workbench;
function activate(context) {
  setLanguage(workspace.getConfiguration('mobileWorkbench').get('language', 'en'));
  initSetup(context);
  const app = workbench = new Workbench(context);
  const register = (key, fn) => context.subscriptions.push(commands.registerCommand('mobileWorkbench.' + key, () => app.enqueue(fn)));
  register('open', () => app.open('preview'));
  register('projects', () => app.open('projects'));
  register('compare', () => app.open('compare'));
  register('release', () => app.open('release'));
  register('devices', () => app.open('devices'));
  register('setup', () => app.open('setup'));
  register('language', async () => {
    const pick = await window.showQuickPick([{ label: 'English', key: 'en' }, { label: 'Български', key: 'bg' }],
      { title: t('Studio language', 'Език на студиото') });
    if (pick) await app.changeLanguage(pick.key);
  });
  register('tools', () => app.open('tools'));
  register('new', () => app.newNative());
  async function runSwiftEditor(uri) {
    const target = uri || window.activeTextEditor?.document.uri;
    if (target?.scheme === 'file' && target.fsPath.endsWith('.swift')) {
      const project = await fromFile(target.fsPath, rootFolders(), app.projects);
      return app.open('preview', await swiftProjectForRun(project, rootFolders()), true);
    }
    if (app.panel && app.active.kind === 'swiftui') {
      app.panel.reveal();
      return app.startSwift();
    }
    return app.open('preview', example('swiftui'), true);
  }
  context.subscriptions.push(commands.registerCommand('mobileWorkbench.runSwiftLocal', uri => app.enqueue(() => runSwiftEditor(uri))));
  register('run', () => {
    if (process.platform !== 'darwin' && (window.activeTextEditor?.document.uri.fsPath.endsWith('.swift') ||
        (app.panel && app.active.kind === 'swiftui'))) return runSwiftEditor();
    return app.panel && isNative(app.active.kind) && !app.active.sample && !app.active.loose
      ? app.handle({ action: 'runtime', key: 'run' }) : app.open('projects');
  });
  context.subscriptions.push(commands.registerCommand('mobileWorkbench.previewFile', uri => {
    const target = uri || window.activeTextEditor?.document.uri;
    return app.enqueue(async () => {
      if (target?.scheme !== 'file') throw Error(t('Open a local .swift, .kt or .dart file.', 'Отвори локален .swift, .kt или .dart файл.'));
      const project = await fromFile(target.fsPath, rootFolders(), app.projects);
      return app.open('preview', project);
    });
  }));
  context.subscriptions.push(commands.registerCommand('mobileWorkbench.stopLogs', () => { app.hardware.stopLogs(); return app.send(); }));
  context.subscriptions.push(commands.registerCommand('mobileWorkbench.stop', () => app.handle({ action: 'stop' })));
  context.subscriptions.push(
    window.registerTreeDataProvider('mobileWorkbench.start', { onDidChangeTreeData: app.tree.event, getTreeItem: item => item, getChildren: () => app.menu() }),
    workspace.onDidChangeTextDocument(e => { if (e.contentChanges.length) app.refreshScreen(e.document); }),
    workspace.onDidSaveTextDocument(doc => app.saved(doc)),
    window.onDidChangeVisibleTextEditors(() => {
      if (app.panel && isNative(app.active.kind)) app.paint(app.active.entry, highlightMode());
    }),
    window.onDidChangeTextEditorVisibleRanges(e => {
      if (app.panel && app.active.entry === e.textEditor.document.uri.fsPath) app.paint(app.active.entry, highlightMode());
    }),
    vscode.extensions.onDidChange(() => { if (app.panel && app.env) void app.send(); }),
    workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('mobileWorkbench.language')) {
        const next = workspace.getConfiguration('mobileWorkbench').get('language', 'en');
        if (next !== language()) void app.enqueue(() => next !== language() && app.applyLanguage(next));
        return;
      }
      if (app.panel && app.env && e.affectsConfiguration('mobileWorkbench')) {
        app.paint(app.active.entry, highlightMode());
        void app.send();
      }
    }),
    workspace.onDidChangeWorkspaceFolders(() => {
      if (app.panel && !app.active.sample && app.active !== app.demo && !rootFolders().some(folder => contains(folder, app.active.dir))) {
        void app.enqueue(() => app.use(example('swiftui')));
      }
    })
  );
}
function deactivate() {
  workbench?.closePreview();
}

module.exports = { activate, deactivate };

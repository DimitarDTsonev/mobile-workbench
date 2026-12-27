'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { t } = require('./i18n');
const { DeviceChecks } = require('./native-checks');
const { contains } = require('./projects');

const canBuild = project => !project.sample && !project.loose;
const iosProject = project => canBuild(project) && ['swiftui', 'flutter'].includes(project.kind);
const androidProject = project => canBuild(project) && ['compose', 'flutter'].includes(project.kind);

function apkPath(project) {
  if (!androidProject(project)) return;
  return path.join(project.dir, project.kind === 'compose'
    ? 'app/build/outputs/apk/debug/app-debug.apk'
    : 'build/app/outputs/flutter-apk/app-debug.apk');
}

function expiryDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return;
  const time = Date.parse(value + 'T00:00:00Z');
  if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value) return value;
}

// Paths, task callbacks and package identity stay in the extension host.
// Each Studio selection owns a separate instance, even if its display name repeats.
class Delivery {
  constructor(context, project, changed) {
    this.context = context;
    this.project = project;
    this.changed = changed;
    this.packages = {};
    this.checks = new DeviceChecks(context, project);
    this.signingKey = 'iosExpiry:' + project.kind + ':' + project.dir;
  }

  async state() {
    const { project, context } = this;
    const cloud = iosProject(project) ? await require('./ios-cloud').cloudInfo(project, context) : undefined;
    // A previous cloud artifact cannot be reused as the result of a new run.
    if (this.packages.ios?.source === 'cloud' && cloud?.ipa !== this.packages.ios.file) delete this.packages.ios;
    const packages = {};
    for (const [platform, item] of Object.entries(this.packages)) {
      packages[platform] = { name: item.name, size: item.size, source: item.source };
    }
    return {
      packages, build: this.build, installed: this.installed, busy: this.busy,
      checks: { ios: this.checks.view('ios', this.packages.ios), android: this.checks.view('android', this.packages.android) },
      expiry: expiryDate(context.workspaceState.get(this.signingKey)),
      cloud: cloud && { workflow: cloud.workflow, repository: cloud.repository, branch: cloud.branch, revision: cloud.sha?.slice(0, 7), runId: cloud.runId, status: cloud.status }
    };
  }

  async savePackage(file, platform, source) {
    const { inspectPackage } = require('./phone-bridge');
    const info = await inspectPackage(file);
    if (info.extension !== (platform === 'ios' ? '.ipa' : '.apk')) throw Error(t('Choose a matching package type.', 'Избери правилния тип пакет.'));
    this.packages[platform] = { ...info, file, source };
    if (platform === 'android') this.installed = undefined;
  }

  async checkedPackage(platform) {
    const item = this.packages[platform];
    if (!item) throw Error(t('Select a package first.', 'Първо избери пакет.'));
    const { inspectPackage } = require('./phone-bridge');
    if ((await inspectPackage(item.file)).identity !== item.identity) throw Error(t('The package changed. Pick it again.', 'Пакетът е променен. Избери го отново.'));
    return item;
  }

  async choose(platform) {
    const { window, Uri } = require('vscode');
    const ios = platform === 'ios';
    const picked = await window.showOpenDialog({
      title: ios ? t('Choose iPhone IPA', 'Избери IPA за iPhone') : t('Choose Android APK', 'Избери APK за Android'),
      filters: ios ? { IPA: ['ipa'] } : { APK: ['apk'] }, canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
      defaultUri: canBuild(this.project) && this.project.dir ? Uri.file(this.project.dir) : undefined
    });
    if (picked?.[0]?.scheme === 'file') await this.savePackage(picked[0].fsPath, platform, 'picked');
  }

  async buildApk(project) {
    if (!androidProject(project) || this.build === 'running') return;
    const { nativeAction } = require('./runtime');
    const target = apkPath(project);
    const complete = async code => {
      this.build = code === 0 ? 'locating' : 'failed';
      if (code === 0) {
        try {
          if (!contains(await fs.realpath(project.dir), await fs.realpath(target))) throw Error();
          await this.savePackage(target, 'android', 'build');
          this.build = 'ready';
        } catch { this.build = 'missing'; }
      }
      await this.changed();
    };
    const started = await nativeAction(project, 'build', code => {
      void complete(code).catch(() => {});
    });
    if (started && this.build !== 'locating' && !started.ended) {
      this.build = 'running';
      this.installed = undefined;
      delete this.packages.android;
    }
  }

  async runCloud(project, key) {
    if (!iosProject(project) || !['prepare', 'publish', 'connect', 'dispatch', 'status', 'download', 'browser'].includes(key)) return;
    const { cloudAction } = require('./ios-cloud');
    this.busy = key;
    try {
      await this.changed();
      if (key === 'publish') return await require('./publish').publish(project, this.context);
      const result = await cloudAction(project, key, this.context);
      if (key === 'download' && typeof result === 'string') {
        await this.savePackage(result, 'ios', 'cloud');
        const { runId } = await require('./ios-cloud').cloudInfo(project, this.context);
        this.packages.ios.runId = runId;
      }
    } finally { this.busy = undefined; }
  }

  async testAction(request, phone) {
    return this.checks.run(request, phone, platform => this.checkedPackage(platform));
  }

  async setExpiry(key) {
    const { window } = require('vscode');
    const state = this.context.workspaceState;
    if (key === 'clear') return state.update(this.signingKey, undefined);
    if (key !== 'date') return;
    const date = await window.showInputBox({
      title: t('Record the expiration date shown by your signing tool', 'Запиши датата на изтичане от инструмента за подписване'),
      prompt: t('Local note for this project · YYYY-MM-DD', 'Локална бележка за този проект · ГГГГ-ММ-ДД'),
      value: expiryDate(state.get(this.signingKey)),
      validateInput: value => expiryDate(value) ? undefined : t('Use a valid date, e.g. 2027-01-31.', 'Въведи валидна дата, например 2027-01-31.')
    });
    if (expiryDate(date)) await state.update(this.signingKey, date);
  }
}

module.exports = { Delivery, apkPath, expiryDate, iosProject, androidProject };

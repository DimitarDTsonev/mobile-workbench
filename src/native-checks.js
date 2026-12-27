'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { t } = require('./i18n');

const steps = {
  ios: ['sign', 'install', 'launch', 'interact', 'resume'],
  android: ['install', 'launch', 'interact', 'resume'],
  home: ['add', 'standalone', 'scroll', 'interact', 'reconnect']
};
const validText = value => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= 70 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value);
const stale = () => Error(t('Choose the same build again or start a new test.', 'Избери същата компилация или започни нов тест.'));
const inactive = () => Error(t('Start or resume the Home Screen preview first.', 'Първо включи или поднови прегледа за началния екран.'));
const digest = value => createHash('sha256').update(value).digest('hex');

async function fileDigest(item, token) {
  const { inspectPackage } = require('./phone-bridge');
  const hash = createHash('sha256');
  const handle = await fs.open(item.file, 'r');
  try {
    const stat = await handle.stat({ bigint: true });
    const check = () => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('.');
    if (!stat.isFile() || stat.nlink !== 1n || check() !== item.identity) throw stale();
    for await (const chunk of handle.createReadStream({ autoClose: false, end: item.size - 1 })) {
      if (token?.isCancellationRequested) return;
      hash.update(chunk);
    }
    if ((await inspectPackage(item.file)).identity !== item.identity) throw stale();
    return hash.digest('hex');
  } finally { await handle.close(); }
}

function describe(record) {
  const task = steps[record.kind];
  const passed = record.checks.filter(row => row.ok).length;
  return { ...record, steps: task, passed, next: task[passed],
    status: passed === task.length ? 'passed' : record.checks.at(-1)?.ok === false ? 'failed' : 'testing' };
}

// The history contains user observations. Only digest, run number and platform
// identify a build. No source path, link, serial number or Logcat text is retained.
class DeviceChecks {
  constructor(context, project) {
    this.state = context.workspaceState;
    const builtin = !!project.sample || project.kind === 'demo';
    this.key = 'mobileWorkbench.phoneTests.v1.' + digest(JSON.stringify([
      project.kind, builtin, builtin ? '' : path.resolve(project.dir), project.loose ? project.entry : ''
    ]));
    this.active = {};
  }

  history(platform) {
    const saved = this.state.get(this.key + '.' + platform);
    if (!Array.isArray(saved)) return [];
    return saved.filter(row => row && (row.kind === platform || (platform === 'ios' && row.kind === 'home')) &&
      typeof row.id === 'string' && validText(row.device) && validText(row.version) && Array.isArray(row.checks) &&
      row.checks.length <= steps[row.kind].length &&
      row.checks.every((item, index) => item?.step === steps[row.kind][index] && typeof item.ok === 'boolean')).slice(0, 12);
  }

  view(platform, selected) {
    const history = this.history(platform);
    const active = history.find(row => row.id === this.active[platform]?.id);
    const current = active && (active.kind === 'home' || this.active[platform].selected === selected) ? active : undefined;
    return {
      current: current && describe(current),
      history: history.map(describe)
    };
  }

  async put(platform, record) {
    const rows = this.history(platform).filter(r => r.id !== record.id);
    await this.state.update(this.key + '.' + platform, [record, ...rows].slice(0, 12));
  }

  async run(request, phone, packageFor, vscode = require('vscode')) {
    if (!vscode.workspace.isTrusted || vscode.env.remoteName) return;
    const { platform, step, id, result } = request;
    if (!['ios', 'android'].includes(platform)) return;
    const { window } = vscode;
    if (step === 'clear') {
      const approve = t('Clear history', 'Изчисти историята');
      if (await window.showWarningMessage(t('Remove the saved test records for this platform and project?', 'Да изтрия ли запазените тестове за тази платформа и проект?'),
        { modal: true, detail: platform }, approve) !== approve) return;
      await this.state.update(this.key + '.' + platform, undefined);
      delete this.active[platform];
      return;
    }
    if (step === 'export') {
      const records = this.history(platform);
      if (!records.length) return;
      const destination = await window.showSaveDialog({
        title: t('Save manual test results · includes device and version labels', 'Запази резултатите от ръчните тестове · с имената на устройствата и версиите'),
        filters: { JSON: ['json'] }
      });
      if (!destination) return;
      if (destination.scheme !== 'file' || !path.isAbsolute(destination.fsPath) || !/\.json$/i.test(destination.fsPath) ||
          /[:\x00-\x1f]/.test(path.basename(destination.fsPath))) throw Error(t('Choose a local JSON file.', 'Избери локален JSON файл.'));
      const report = { platform, type: 'manual-device-observations', generated: new Date().toISOString(), records: records.map(describe) };
      await fs.writeFile(destination.fsPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
        .catch(error => {
          if (error.code === 'EEXIST') throw Error(t('Choose a new report filename.', 'Избери ново име за отчета.'));
          throw error;
        });
      return;
    }
    if (step === 'native' || step === 'home') {
      const home = step === 'home';
      if (home && (platform !== 'ios' || !phone?.home || phone.expires <= Date.now())) throw inactive();
      let item, sha256;
      if (!home) {
        item = await packageFor(platform);
        sha256 = await window.withProgress({
          location: vscode.ProgressLocation.Notification, cancellable: true,
          title: t('Identify the selected build · SHA-256', 'Идентификация на избрания пакет · SHA-256')
        }, (_, token) => fileDigest(item, token));
        if (!sha256) return;
      }
      const invalid = t('Enter up to 70 characters.', 'Въведи до 70 знака.');
      const validateInput = value => validText(value) ? undefined : invalid;
      const device = await window.showInputBox({
        title: t('Test device and OS version', 'Тестово устройство и версия на ОС'),
        placeHolder: platform === 'ios' ? 'iPhone 16 Pro · iOS …' : 'Galaxy S23 · Android …',
        prompt: t('Saved in this workspace. Omit serial numbers, account names and private data.',
          'Записва се в работната папка. Не въвеждай серийни номера, имена на профили или лични данни.'), validateInput
      });
      if (!validText(device)) return;
      const version = await window.showInputBox({
        title: home ? t('Preview label or revision', 'Име или версия на прегледа') :
          t('App version and build number', 'Версия и номер на компилацията'),
        placeHolder: home ? 'Focus · v1' : '1.2.0 (15)',
        prompt: home ? t('Home Screen test only. Record a label for the screen you tested.',
          'Тест само на началния екран. Въведи име за тествания екран.') : item.name + ' · SHA-256 ' + sha256.slice(0, 12),
        validateInput
      });
      if (!validText(version)) return;
      if (!home && item !== await packageFor(platform)) throw stale();
      const record = {
        id: randomUUID(), device: device.trim(), version: version.trim(), kind: home ? 'home' : platform,
        started: new Date().toISOString(), checks: [],
        ...(!home && { sha256, size: item.size, source: item.source, ...(item.runId && { runId: item.runId }) })
      };
      await this.put(platform, record);
      this.active[platform] = { id: record.id, selected: item, preview: home ? phone.url : undefined, session: phone?.expires };
      return;
    }
    if (step !== 'mark' || !['pass', 'fail'].includes(result)) return;
    const active = this.active[platform];
    const record = this.history(platform).find(r => r.id === id);
    if (!record || active?.id !== id) throw stale();
    const current = describe(record);
    if (!current.next || request.check !== current.next) throw stale();
    if (record.kind === 'home') {
      if (!phone?.home || phone.url !== active.preview || phone.expires <= Date.now()) throw inactive();
      if (current.next === 'reconnect' && result === 'pass' && phone.expires === active.session) {
        throw Error(t('Stop sharing and choose Resume app, then open the saved icon again.',
          'Спри споделянето и избери „Поднови връзката“. Отвори отново запазената икона.'));
      }
    } else if (active.selected !== await packageFor(platform)) throw stale();
    const checks = record.checks.slice(0, current.passed);
    checks.push({ step: current.next, ok: result === 'pass', observed: new Date().toISOString() });
    await this.put(platform, { ...record, checks });
  }
}

module.exports = { DeviceChecks, fileDigest };

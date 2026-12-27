'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { isLocalAddress } = require('./server');
const { locate, toolEnvironment } = require('./runtime');
const { t } = require('./i18n');
const { streamLogcat, severityList, scrubLog } = require('./native-logcat');

const allowed = {
  android: ['scan', 'guide', 'connect', 'pair', 'disconnect', 'install', 'launch', 'logs', 'stream', 'stopLogs', 'version'],
  ios: ['scan', 'guide', 'install', 'launch', 'logs']
};
const windowsProbe = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  // Avoid returning Windows PnP IDs, serials or unrelated devices.
  "Get-PnpDevice -PresentOnly | Where-Object { $_.Class -eq 'WPD' -and $_.FriendlyName -match 'iPhone|iPad' } | ForEach-Object { if ($_.FriendlyName -match 'iPad') { 'iPad' } else { 'iPhone' } }"
].join('\n');

function address(value) {
  const match = typeof value === 'string' && /^([\d.]+):([1-9]\d{0,4})$/.exec(value);
  return !!match && match[1] !== '127.0.0.1' && isLocalAddress(match[1]) && Number(match[2]) <= 65535;
}

function clean(value) {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 100) : '';
}

function androidList(source) {
  const rows = [];
  for (const line of source.split(/\r?\n/)) {
    if (/^\?+\s+no permissions\b/.test(line)) {
      rows.push({ name: 'Android', connection: 'USB', status: 'no permissions', ready: false });
      continue;
    }
    const found = /^([\w][\w.:-]{0,255})\s+(device|unauthorized|offline|no permissions|recovery|bootloader|sideload|rescue|authorizing)\b(.*)$/.exec(line);
    if (!found) continue;
    const [, serial, status, details] = found;
    const name = /\bmodel:([\w.-]+)/.exec(details)?.[1]?.replaceAll('_', ' ');
    const transportId = /\btransport_id:(\d+)\b/.exec(details)?.[1];
    const connection = /^emulator-\d+$/.test(serial) ? 'emulator' :
      address(serial) || /_adb-tls-connect\._tcp\.?$/.test(serial) ? 'wifi' :
        serial.includes(':') ? 'ADB' : 'USB';
    rows.push({ serial, transportId, connection, status, name: clean(name) || 'Android', ready: status === 'device' });
  }
  return rows;
}

function iosList(json) {
  if (!Array.isArray(json?.result?.devices)) throw Error(t('Unexpected Xcode device list.', 'Невалиден списък с устройства от Xcode.'));
  const rows = [];
  for (const row of json.result.devices) {
    // devicectl JSON v5 groups hardware, connection and state under properties.
    const hardware = { ...row?.hardwareProperties, ...row?.properties?.hardware };
    const link = { ...row?.connectionProperties, ...row?.properties?.connection };
    const state = { ...row?.deviceProperties, ...row?.properties?.state };
    const serial = row?.identifier || hardware.udid;
    if (typeof serial !== 'string' || !/^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{8}-[0-9a-f]{16}|[0-9a-f]{40})$/i.test(serial)) continue;
    if (link.transportType === 'sameMachine' || (hardware.reality && hardware.reality !== 'physical')) continue;
    if (!/^(?:iOS|iPadOS)$/i.test(hardware.platform) || !/^i(?:Phone|Pad)/i.test(hardware.productType || hardware.deviceType)) continue;
    const connection = link.transportType === 'wired' ? 'USB' :
      /^(?:wireless|localNetwork)$/i.test(link.transportType) ? 'wifi' : 'Xcode';
    const tunnel = link.tunnelState || link.connectionState;
    const available = /^(connected|available)/i.test(tunnel) ||
      (connection === 'USB' && tunnel !== 'unavailable');
    const status = !available ? 'offline' : (link.pairingState ?? state.pairingState) !== 'paired' ? 'pair' :
      (state.developerModeStatus ?? link.developerModeStatus) === 'disabled' ? 'developer' : 'paired';
    const name = clean(hardware.marketingName) || clean(state.name) || clean(hardware.productType) || 'iOS';
    rows.push({ serial, name, connection, status, ready: status === 'paired' });
  }
  return rows;
}

function publicList(rows) {
  const labels = {
    emulator: t('Emulator', 'Емулатор'), wifi: 'Wi-Fi',
    device: t('Authorized', 'Разрешено'), paired: t('Paired', 'Сдвоено'),
    pair: t('Pair in Xcode', 'Сдвои в Xcode'), developer: t('Enable Developer Mode', 'Включи Developer Mode'),
    detected: t('USB detected only', 'Само откриване по USB'), offline: t('Offline', 'Извън линия'),
    unauthorized: t('Authorize on device', 'Разреши на телефона'), authorizing: t('Waiting for approval', 'Очаква разрешение'),
    'no permissions': t('Permission required', 'Нужно е разрешение')
  };
  return rows.map(({ id, name, connection, status, ready }, index) => ({
    id, name: rows.some((row, i) => row.name === name && i !== index) ? name + ' · ' + (index + 1) : name,
    connection: labels[connection] || connection, status: labels[status] || status, ready, wireless: connection === 'wifi'
  }));
}

// No shell. Pairing codes go only to the child's stdin, never to argv, logs,
// the webview or a command-history terminal.
function installHint(code) {
  const hints = {
    INSTALL_FAILED_UPDATE_INCOMPATIBLE: t('The installed app uses a different signing key. Sign this update with the original key or use a separate debug application ID.',
      'Инсталираното приложение е с друг ключ. Подпиши обновяването с оригиналния ключ или използвай отделен application ID за дебъг.'),
    INSTALL_FAILED_VERSION_DOWNGRADE: t('This build has an older version code. Increase versionCode and rebuild.',
      'Пакетът е с по-стар код на версията. Увеличи versionCode и компилирай отново.'),
    INSTALL_FAILED_INSUFFICIENT_STORAGE: t('Free space on the phone and try again.', 'Освободи място на телефона и опитай отново.'),
    INSTALL_FAILED_NO_MATCHING_ABIS: t('Choose an APK for the CPU architecture of this phone.', 'Избери APK, подходящ за процесора на този телефон.'),
    INSTALL_FAILED_OLDER_SDK: t('Use a device that meets the minimum Android version.', 'Използвай устройство, което поддържа минималната версия на Android.'),
    INSTALL_FAILED_USER_RESTRICTED: t('Check the installation prompt and device policy on Android.', 'Провери потвърждението за инсталиране и ограниченията на телефона.')
  };
  return hints[code] || t('Device command failed. Check the connection, permissions, SDK and signing.',
    'Неуспешна команда. Провери връзката, правата, SDK и подписването.');
}

function execute(file, args, { env, input, timeout = 30000, signal }) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {
      windowsHide: true, cwd: os.homedir(), timeout, signal,
      encoding: 'utf8', maxBuffer: 2 * 1024 * 1024, env: { ...process.env, ...env }
    }, (error, stdout, stderr) => {
      if (error) {
        const code = /\bINSTALL_(?:PARSE_)?FAILED_[A-Z_]+\b/.exec(stderr + '\n' + stdout)?.[0];
        reject(Error((code || path.basename(file)) + ' · ' + installHint(code)));
      } else resolve(stdout);
    });
    if (input && child.stdin) {
      child.stdin.on('error', () => {}); // A tool may exit before reading the PIN.
      child.stdin.end(input + '\n');
    }
  });
}

async function linuxUSB() {
  const root = '/sys/bus/usb/devices';
  const names = [];
  for (const entry of await fs.readdir(root).catch(() => [])) {
    const read = key => fs.readFile(path.join(root, entry, key), 'utf8').then(s => s.trim()).catch(() => '');
    if (await read('idVendor') !== '05ac') continue;
    const product = await read('product');
    const type = /^i(?:Phone|Pad)\b/.exec(product);
    if (type) names.push(type[0]);
  }
  return names;
}

class Hardware {
  constructor(options = {}) {
    this.changed = options.changed || (() => {});
    this.spawn = options.spawn;
    this.logEpoch = 0;
    this.vscode = options.vscode || require('vscode');
    this.host = options.platform || process.platform;
    this.execute = options.execute || execute;
    this.locate = options.locate || locate;
    this.linuxUSB = options.linuxUSB || linuxUSB;
    this.abort = new AbortController();
    this.rows = { android: [], ios: [] };
    this.scanned = { android: false, ios: false };
  }

  state() {
    return { android: publicList(this.rows.android), ios: publicList(this.rows.ios), scanned: { ...this.scanned },
      ...(this.live && { live: this.live.summary }), ...(this.version && { version: this.version }) };
  }

  stopLogs() {
    this.logEpoch++;
    this.live?.stream.stop();
  }

  dispose() {
    this.abort.abort();
    this.stopLogs();
    this.output?.dispose();
    this.rows = { android: [], ios: [] };
    this.scanned = { android: false, ios: false };
  }

  trusted() {
    return !this.abort.signal.aborted && this.vscode.workspace.isTrusted && !this.vscode.env.remoteName;
  }

  command(file, args, options = {}) {
    if (!this.trusted()) throw Error(t('Open a trusted local workspace.', 'Отвори доверена локална папка.'));
    return this.execute(file, args, { ...options, signal: this.abort.signal });
  }

  async confirm(title, detail, action) {
    return (await this.vscode.window.showWarningMessage(title, { modal: true, detail }, action)) === action && this.trusted();
  }

  async guide(platform, logs = false) {
    const url = platform === 'android' ? 'https://developer.android.com/tools/adb' :
      logs ? 'https://support.apple.com/guide/console/view-log-messages-cnsl1012/mac' :
        this.host === 'darwin' ? 'https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices' :
          'https://support.apple.com/en-us/108643';
    return this.vscode.env.openExternal(this.vscode.Uri.parse(url));
  }

  async run(request, hostPath, initialId) {
    const { platform, action, id } = request || {};
    const epoch = this.logEpoch;
    if (platform === 'android' && action === 'stopLogs') { this.stopLogs(); return true; }
    if (!this.trusted() || typeof platform !== 'string' || !Object.hasOwn(allowed, platform) || !allowed[platform].includes(action)) return;
    if (action === 'guide' || (platform === 'ios' && action === 'logs')) return this.guide(platform, action === 'logs');
    const android = platform === 'android';
    if (!android && this.host !== 'darwin' && action !== 'scan') return;
    const selected = this.rows[platform].find(row => row.id === id);
    if (!['scan','pair','connect'].includes(action)) {
      if (!selected || (action === 'disconnect' ? selected.connection !== 'wifi' : !selected.ready)) {
        throw Error(t('Scan again and choose an available device.', 'Сканирай отново и избери достъпно устройство.'));
      }
    }

    const tools = android || this.host === 'darwin' ? await this.locate() : {};
    if (android && !tools.adb) throw Error(t('Add Android Platform-Tools in Setup, then refresh.', 'Добави Android Platform-Tools в „Настройка“ и опресни.'));
    if (!android && this.host === 'darwin' && !tools.xcode) throw Error(t('Choose an Xcode installation in Setup.', 'Избери Xcode в „Настройка“.'));
    const env = toolEnvironment(tools);
    const file = android ? tools.adb : '/usr/bin/xcrun';
    const call = (args, opts) => this.command(file, args, { env, ...opts });
    const describe = args => [file, ...args].map(s => /\s/.test(s) ? JSON.stringify(s) : s).join(' ');
    const api = { call, describe, platform, selected, file, env, epoch };
    if (action === 'scan') return this.scan(api);
    if (['pair','connect','disconnect'].includes(action)) return this.wireless(api, action);
    if (action === 'install') return this.install(api, hostPath);
    return this.appAction(api, action, initialId);
  }

  setRows(platform, rows) {
    if (platform === 'android') { this.stopLogs(); this.version = undefined; }
    this.rows[platform] = rows.map(row => ({ ...row, id: randomUUID() }));
    this.scanned[platform] = true;
    return true;
  }

  async scan({ platform, call, describe }) {
    const android = platform === 'android';
    const list = ['devicectl', 'list', 'devices', '--json-output'];
    const detail = android ? describe(['devices', '-l']) + '\n' + t(
      'ADB may start its local server. Show models, transports and authorization status.',
      'ADB може да стартира локалния си сървър. Показва модели, връзки и разрешения.') :
      this.host === 'darwin' ? describe([...list, '<temp>/devices.json']) + '\n' + t(
        'List iPhones and iPads known to Xcode. Remove the temporary device report after reading it.',
        'Показва iPhone и iPad от Xcode. Временният отчет за устройствата се изтрива след прочитане.') :
        (this.host === 'win32' ? 'Windows PowerShell · Get-PnpDevice -PresentOnly (WPD)' : '/sys/bus/usb/devices') +
        '\n' + t('Look for iPhones and iPads via USB. Detection only. No signing or installation.',
          'Търси iPhone и iPad по USB. Само откриване без подписване и инсталиране.');
    if (!await this.confirm(t('Scan for devices?', 'Да потърся ли устройства?'), detail, t('Scan', 'Сканирай'))) return;
    if (android) { this.stopLogs(); this.version = undefined; }
    this.rows[platform] = [];
    this.scanned[platform] = false;
    if (android) return this.setRows(platform, androidList(await call(['devices', '-l'])));
    if (this.host === 'darwin') {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobile-workbench-devices-'));
      const file = path.join(dir, 'devices.json');
      try {
        await call([...list, file]);
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw Error(t('Invalid Xcode report.', 'Невалиден отчет от Xcode.'));
        const source = await fs.readFile(file, 'utf8');
        let json;
        try { json = JSON.parse(source); }
        catch { throw Error(t('Invalid Xcode report.', 'Невалиден отчет от Xcode.')); }
        return this.setRows(platform, iosList(json));
      } finally {
        await fs.unlink(file).catch(err => { if (err.code !== 'ENOENT') throw err; });
        await fs.rmdir(dir);
      }
    }
    let names;
    if (this.host === 'win32') {
      const root = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0');
      const data = await this.command(path.win32.join(root, 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windowsProbe],
        { env: { PSModulePath: path.win32.join(root, 'Modules') } });
      names = data.split(/\r?\n/).filter(name => /^i(?:Phone|Pad)$/.test(name));
    } else names = await this.linuxUSB();
    return this.setRows(platform, names.map(name => ({ name, connection: 'USB', status: 'detected', ready: false })));
  }

  async wireless({ call, describe, selected }, action) {
    const pair = action === 'pair';
    const titles = {
      pair: t('Pair this Android device?', 'Да сдвоя ли това устройство с Android?'),
      connect: t('Connect over Wi-Fi?', 'Свързване по Wi-Fi?'),
      disconnect: t('Disconnect from this device?', 'Прекъсване на връзката с устройството?')
    };
    const window = this.vscode.window;
    let host = selected?.serial;
    if (action !== 'disconnect') {
      const error = t('Use a private IPv4 address and port, e.g. 192.168.1.23:42001.',
        'Използвай частен IPv4 адрес и порт, например 192.168.1.23:42001.');
      host = await window.showInputBox({
        title: titles[action],
        prompt: pair ? t('Wireless debugging → Pair device with pairing code → IP address and port',
          'Безжично отстраняване на грешки → Сдвояване с код → IP адрес и порт') :
          t('Use the IP address and port on the main Wireless debugging screen. The pairing port is different.',
            'Използвай IP адреса и порта от основния екран за безжично отстраняване на грешки. Портът за сдвояване е друг.'),
        placeHolder: '192.168.1.23:42001', validateInput: value => address(value) ? undefined : error
      });
      if (host === undefined) return;
      if (!address(host)) throw Error(error);
    }
    const args = [action, host];
    const detail = [describe(args), describe(['devices', '-l']), pair ?
      t('Your phone will remember this computer until you choose Forget. Only pair your own device on a trusted network.',
        'Телефонът ще помни компютъра, докато не избереш „Забрави“. Сдвоявай само свои устройства в доверена мрежа.') :
      t('Refresh the device list afterwards.', 'След това ще се обнови списъкът с устройства.')].join('\n');
    if (!await this.confirm(titles[action], detail, t('Continue', 'Продължи'))) return;
    let input;
    if (pair) {
      const error = t('Enter the six-digit pairing code.', 'Въведи шестцифрения код за сдвояване.');
      input = await window.showInputBox({
        title: error, password: true, ignoreFocusOut: true,
        validateInput: value => /^\d{6}$/.test(value) ? undefined : error
      });
      if (input === undefined) return;
      if (!/^\d{6}$/.test(input)) throw Error(error);
    }
    this.stopLogs();
    const result = await call(args, { input });
    if (pair ? !/\bSuccessfully paired\b/i.test(result) : action === 'connect' ?
      !/^(?:already )?connected to /im.test(result) : /failed|error|cannot|unable|no such/i.test(result)) {
      throw Error(t('ADB could not finish. Check Wi-Fi, port and pairing on your phone.',
        'ADB не завърши операцията. Провери Wi-Fi, порта и сдвояването на телефона.'));
    }
    this.rows.android = [];
    this.scanned.android = false;
    this.setRows('android', androidList(await call(['devices', '-l'])));
    if (pair) void window.showInformationMessage(t(
      'Paired. If your device is missing, use Connect with the port on the main Wireless debugging screen.',
      'Сдвоено. Ако устройството липсва, използвай „Свързване“ с порта от основния екран за безжично отстраняване на грешки.'));
    return true;
  }

  async approvedDevice({ platform, selected, call, describe }, title, action, commands, note) {
    const android = platform === 'android';
    const lines = [selected.name + ' · ' + selected.serial, note];
    if (android) lines.push(describe(['devices', '-l']));
    if (!await this.confirm(title, [...lines, ...commands.map(describe)].join('\n\n'), action)) return false;
    const stale = Error(t('Connection changed. Scan again.', 'Връзката е променена. Сканирай отново.'));
    if (!this.rows[platform].includes(selected)) throw stale;
    if (android) {
      const current = androidList(await call(['devices', '-l'])).filter(row => row.serial === selected.serial);
      if (current.length !== 1 || !current[0].ready || current[0].transportId !== selected.transportId) throw stale;
    }
    return true;
  }

  async install(api, hostPath) {
    const { call, platform, selected } = api;
    const android = platform === 'android';
    const title = android ? t('Install this APK?', 'Да инсталирам ли този APK?') :
      t('Install this signed iOS device build?', 'Да инсталирам ли подписаното приложение за iOS?');
    if (hostPath === undefined) {
      const [uri] = await this.vscode.window.showOpenDialog({
        title, canSelectMany: false, canSelectFiles: true, canSelectFolders: !android,
        filters: android ? { APK: ['apk'] } : undefined
      }) || [];
      if (!uri) return;
      if (uri.scheme !== 'file') throw Error(t('Choose a local build.', 'Избери локален файл.'));
      hostPath = uri.fsPath;
    }
    const invalid = Error(android ? t('Choose a single installable .apk file.', 'Избери един инсталационен .apk файл.') :
      t('Choose a signed .app bundle built for a physical iOS device.', 'Избери подписан пакет .app за физическо устройство с iOS.'));
    if (typeof hostPath !== 'string' || !path.isAbsolute(hostPath) || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(hostPath) ||
        !(android ? /\.apk$/i : /\.app$/i).test(hostPath)) throw invalid;
    const inspect = async () => {
      if (android) {
        const { identity } = await require('./phone-bridge').inspectPackage(hostPath);
        return { file: await fs.realpath(hostPath), stamp: identity };
      }
      const stamp = [];
      for (const part of ['', 'Info.plist', '_CodeSignature/CodeResources']) {
        const stat = await fs.lstat(path.join(hostPath, part), { bigint: true }).catch(() => undefined);
        if (part ? !stat?.isFile() : !stat?.isDirectory()) throw invalid;
        stamp.push(stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs);
      }
      return { file: await fs.realpath(hostPath), stamp: stamp.join('/') };
    };
    const { file, stamp } = await inspect();
    const args = android ? ['-s', selected.serial, 'install', '-r', file] :
      ['devicectl', 'device', 'install', 'app', '--device', selected.serial, file];
    if (!await this.approvedDevice(api, title, t('Install', 'Инсталирай'), [args], t(
      'This may replace an existing app. Only install a build you trust. Your device will check the signature.',
      'Може да замени съществуващо приложение. Инсталирай само от доверен източник. Устройството ще провери подписа.'))) return;
    const current = await inspect();
    if (current.file !== file || current.stamp !== stamp) throw invalid;
    if (android) {
      this.stopLogs();
      if (this.version?.id === selected.id) this.version = undefined;
    }
    const result = await call(args, { timeout: 180000 });
    if (android && !/^Success\s*$/m.test(result)) {
      const code = /\bINSTALL_(?:PARSE_)?FAILED_[A-Z_]+\b/.exec(result)?.[0];
      if (code) throw Error(code + ' · ' + installHint(code));
      throw Error(t('ADB did not confirm installation.', 'ADB не потвърди инсталирането.'));
    }
    void this.vscode.window.showInformationMessage(t('Installed on ', 'Инсталирано на ') + selected.name);
    return true;
  }

  async startLogs(api, app) {
    const { selected, call, file, env, epoch } = api;
    const window = this.vscode.window;
    const selectedLevel = await window.showQuickPick(severityList(), { title: t('Minimum Logcat priority', 'Минимално ниво за Logcat') });
    const level = selectedLevel?.level;
    if (!severityList().some(entry => entry.level === level)) return;
    const filter = await window.showInputBox({
      title: t('Filter by text or tag · optional', 'Филтър по текст или таг · незадължително'),
      prompt: t('Case-insensitive text searched locally. Leave blank for all matching lines.',
        'Търси локално без разлика между главни и малки букви. Остави празно за всички съвпадения.'),
      validateInput: text => text.length <= 100 ? undefined : t('Up to 100 characters.', 'До 100 знака.')
    });
    if (typeof filter !== 'string' || filter.length > 100) return;
    const find = ['-s', selected.serial, 'shell', 'pidof', '-s', app];
    const args = pid => ['-s', selected.serial, 'logcat', '--pid=' + pid, '-T', '1', '*:' + level];
    if (!await this.approvedDevice(api, t('Start Live Logcat for 15 minutes?', 'Да включа ли Logcat на живо за 15 минути?'),
      t('Start Logcat', 'Стартирай Logcat'), [find, args('<PID>')], t(
        'Show up to 400 recent lines for the running process in Output. Logs may contain private data. Recheck the device and process every 5 seconds. Use Stop Logcat in Devices to end early.',
        'Показва до 400 последни реда от работещия процес в Output. Могат да съдържат лични данни. Проверява устройството и процеса на 5 секунди. Спри по-рано от „Устройства“ с „Спри Logcat“.'))) return;
    if (epoch !== this.logEpoch || this.live || !this.trusted()) return;
    const pid = (await call(find).catch(() => '')).trim();
    if (!/^[1-9]\d{0,8}$/.test(pid)) throw Error(t('Open the app and check its ID.', 'Отвори приложението и провери идентификатора.'));
    if (epoch !== this.logEpoch || this.live || !this.trusted()) return;
    this.output ||= window.createOutputChannel('Mobile Workbench · Logcat');
    this.output.clear();
    this.output.appendLine(app + ' · ' + selectedLevel.label + ' · ' + t('Waiting for logs…', 'Изчакване на записи…'));
    this.output.show(true);
    const live = { summary: { id: selected.id, app, level, filtered: !!filter.trim() } };
    live.stream = streamLogcat({
      file, env, args: args(pid), filter: filter.trim(), output: this.output, launch: this.spawn,
      alive: async () => {
        if (this.live !== live || !this.trusted() || !this.rows.android.includes(selected)) return false;
        const rows = androidList(await call(['devices', '-l'], { timeout: 5000 })).filter(row => row.serial === selected.serial);
        if (this.live !== live || rows.length !== 1 || !rows[0].ready || rows[0].transportId !== selected.transportId) return false;
        return (await call(find, { timeout: 5000 })).trim() === pid;
      },
      ended: reason => {
        if (this.live !== live) return;
        this.live = undefined;
        if (this.abort.signal.aborted) return;
        const message = reason === 'timeout' ? t('15-minute session ended.', '15-минутната сесия завърши.') :
          reason === 'changed' ? t('Device or process changed. Check the app, scan again and restart Logcat.',
            'Устройството или процесът се промени. Провери приложението, сканирай и стартирай Logcat отново.') :
          reason ? t('Logcat ended. Check your connection and Android Logcat options.',
            'Logcat приключи. Провери връзката и опциите за Logcat на Android.') :
            t('Logcat stopped.', 'Logcat е спрян.');
        this.output.appendLine(message);
        if (reason) void window.showInformationMessage(message);
        if (reason) this.changed();
      }
    });
    this.live = live;
    return true;
  }

  async appAction(api, action, initialId) {
    const { call, platform, selected } = api;
    const logs = action === 'logs' || action === 'stream';
    if (logs && this.live) throw Error(t('Stop Live Logcat before opening another log.', 'Спри Logcat на живо преди да отвориш друг дневник.'));
    const android = platform === 'android';
    const valid = id => typeof id === 'string' && id.length <= 255 && (android ?
      /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/ : /^[a-zA-Z0-9][a-zA-Z0-9-]*(?:\.[a-zA-Z0-9][a-zA-Z0-9-]*)+$/).test(id);
    const error = t('Enter an application ID such as com.example.demo.', 'Въведи идентификатор като com.example.demo.');
    const app = await this.vscode.window.showInputBox({
      title: android ? 'Android · applicationId' : 'iOS · Bundle Identifier',
      prompt: logs ? t('Start the app on your phone first.', 'Първо стартирай приложението на телефона.') : error,
      value: valid(initialId) ? initialId : '', validateInput: value => valid(value) ? undefined : error
    });
    if (app === undefined) return;
    if (!valid(app)) throw Error(error);
    const target = ['-s', selected.serial];
    if (action === 'version') {
      const args = [...target, 'shell', 'dumpsys', 'package', app];
      if (!await this.approvedDevice(api, t('Inspect installed app version?', 'Да проверя ли инсталираната версия?'),
        t('Check version', 'Провери версията'), [args], t('Read package information. Show only the application ID, version name and code.',
          'Прочети информацията за пакета. Покажи само идентификатора, името и кода на версията.'))) return;
      this.version = undefined;
      const result = await call(args);
      const code = /^\s*versionCode=(\d+)\b/m.exec(result)?.[1];
      const name = clean(/^\s*versionName=([^\r\n]+)/m.exec(result)?.[1]);
      if (!code && !name) throw Error(t('No installed version found. Check the application ID and active Android profile.',
        'Не открих инсталирана версия. Провери идентификатора и активния Android профил.'));
      this.version = { id: selected.id, app, code, name };
      return true;
    }
    if (action === 'stream') return this.startLogs(api, app);
    if (logs) {
      const find = [...target, 'shell', 'pidof', '-s', app];
      const read = pid => [...target, 'logcat', '--pid=' + pid, '-d', '-t', '150'];
      if (!await this.approvedDevice(api, t('Read recent Android logs?', 'Да прочета ли последните записи от Android?'),
        t('Read logs', 'Прочети записите'), [find, read('<PID>')], t(
          'Read up to 150 recent lines for the running process. Logs may contain private data and are visible in VS Code Output.',
          'Прочита до 150 записа за работещия процес. Може да включват лични данни и се виждат в изхода на VS Code.'))) return;
      const pid = (await call(find).catch(() => '')).trim();
      if (!/^[1-9]\d{0,8}$/.test(pid)) throw Error(t('Open the app and check its ID.', 'Отвори приложението и провери идентификатора.'));
      const lines = await call(read(pid));
      this.output ||= this.vscode.window.createOutputChannel('Mobile Workbench · Logcat');
      this.output.clear();
      this.output.appendLine(scrubLog(lines.trim()) || t('No recent logs.', 'Няма скорошни записи.'));
      this.output.show(true);
      return true;
    }
    const args = android ? [...target, 'shell', 'am', 'start', '-a', 'android.intent.action.MAIN',
      '-c', 'android.intent.category.LAUNCHER', '-p', app] :
      ['devicectl', 'device', 'process', 'launch', '--device', selected.serial, app];
    if (!await this.approvedDevice(api, t('Launch the installed app?', 'Да стартирам ли инсталираното приложение?'),
      t('Launch', 'Стартирай'), [args], app)) return;
    const result = await call(args);
    if (android && /(?:^|\n)(?:Error|Exception)\b/i.test(result)) throw Error(t(
      'Unable to launch the app. Check its application ID.', 'Неуспешно стартиране. Провери идентификатора на приложението.'));
    void this.vscode.window.showInformationMessage(t('Launch requested on ', 'Изпратена е заявка за стартиране на ') + selected.name);
    return true;
  }
}

module.exports = { Hardware };

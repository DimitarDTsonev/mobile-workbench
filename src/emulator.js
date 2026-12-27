'use strict';
const { t } = require('./i18n');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { adbPath } = require('./runtime');

function emulators(text) {
  return text.split(/\r?\n/).flatMap(line => {
    const serial = /^(emulator-\d{1,5})\s+device\b/.exec(line)?.[1];
    return serial ? [serial] : [];
  });
}

function pngFrame(buffer) {
  if (buffer.length < 33 || buffer.length > 12 * 1024 * 1024 ||
    buffer.toString('hex', 0, 8) !== '89504e470d0a1a0a' || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw Error(t('Expected a PNG up to 12 MB.', 'Очаквам PNG снимка до 12 MB.'));
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height || width * height > 24000000 || Math.max(width, height) > 8192) {
    throw Error(t('Unsupported screenshot dimensions.', 'Неподдържан размер на снимката.'));
  }
  return { width, height, image: 'data:image/png;base64,' + buffer.toString('base64') };
}

function gesture(points, width, height) {
  if (!Array.isArray(points) || ![2, 4].includes(points.length) ||
    !points.every(p => Number.isFinite(p) && p >= 0 && p <= 1)) return;
  const args = points.map((n, i) => String(Math.round(n * ((i % 2 ? height : width) - 1))));
  return args.length === 2 ? ['tap', ...args] : ['swipe', ...args, '320'];
}

// Pull frames only during an explicit, visible emulator session. Never target a physical phone.
async function connectEmulator(onFrame, onError) {
  const { window } = require('vscode');
  const adb = await adbPath();
  if (!adb) throw Error(t('Add Android SDK Platform-Tools in the Android Studio SDK Manager.', 'Добави Android SDK Platform-Tools през SDK Manager в Android Studio.'));
  const approve = await window.showInformationMessage(t('Connect the Android Emulator to the preview?', 'Да свържа ли Android Emulator с прегледа?'), {
    modal: true, detail: adb + t('\n\nChoose a running emulator to view its screen and control it with the mouse. Frames stay in memory until disconnected.', '\n\nЩе изведа списъка с емулатори. Избери един, за да виждаш екрана и да управляваш докосванията с мишката. Кадрите остават в паметта до спиране на връзката.')
  }, t('Choose emulator', 'Избери емулатор'));
  if (!approve) return;
  const options = { windowsHide: true, timeout: 10000, maxBuffer: 12 * 1024 * 1024 };
  const names = emulators((await exec(adb, ['devices'], options)).stdout);
  if (!names.length) throw Error(t('No running Android emulator. Start an AVD and wait for Android to load.', 'Няма работещ Android Emulator. Стартирай AVD и изчакай Android да зареди.'));
  const serial = await window.showQuickPick(names, { title: t('Show the selected emulator screen', 'Покажи екрана на избрания емулатор') });
  if (!names.includes(serial)) return;
  const controller = new AbortController();
  const run = args => exec(adb, ['-s', serial, ...args], { ...options, signal: controller.signal, encoding: 'buffer' });
  let timer, size, busy;
  const stopped = () => controller.signal.aborted;
  const stop = () => { controller.abort(); clearTimeout(timer); };
  function fail(error) {
    if (stopped()) return;
    stop();
    onError(error);
  }
  async function next() {
    if (stopped()) return;
    try {
      const frame = pngFrame((await run(['exec-out', 'screencap', '-p'])).stdout);
      if (stopped()) return;
      size = [frame.width, frame.height];
      await onFrame({ ...frame, serial });
      if (!stopped()) timer = setTimeout(next, 800);
    } catch (error) { fail(error); }
  }
  return {
    stop, start: next,
    async input(points) {
      if (!size || busy || stopped()) return;
      const args = gesture(points, ...size);
      if (!args) return;
      busy = true;
      try { await run(['shell', 'input', ...args]); }
      catch (error) { fail(error); }
      finally { busy = false; }
    }
  };
}

module.exports = { connectEmulator, pngFrame, gesture, emulators };

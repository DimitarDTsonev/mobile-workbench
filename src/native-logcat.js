'use strict';
const { spawn } = require('node:child_process');
const os = require('node:os');
const { t } = require('./i18n');

// Best effort only. Never copy logs to the panel, telemetry, tests or reports.
function scrubLine(text) {
  return text.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
    .replace(/((?:authorization|password|passwd|cookie|secret|(?:api[-_]?key)|(?:[a-z]+[-_]?)?token)["']?\s*[:=]\s*).*/i, '$1[redacted]')
    .replace(/\b(https?:\/\/[^\s/?]+)\/[a-zA-Z0-9_-]{32}(?=\/|$)/ig, '$1/[redacted]')
    .replace(/\b(?:github_pat_[\w-]{15,}|gh[pousr]_[\w-]{15,}|sk-[\w-]{20,})\b/g, '[redacted]');
}

function scrubLog(text) {
  return text.split(/\r?\n/).map(line => scrubLine(line.slice(0, 2048))).join('\n');
}

function severityList() {
  return [
    { level: 'I', label: t('Information and above', 'Информация и по-високи нива') },
    { level: 'W', label: t('Warnings and errors', 'Предупреждения и грешки') },
    { level: 'E', label: t('Errors and fatal', 'Грешки и фатални грешки') },
    { level: 'D', label: t('Debug and above', 'Дебъг и по-високи нива') },
    { level: 'V', label: t('All messages for this process', 'Всички съобщения от този процес') }
  ];
}

// Use a fixed executable and argument array. Filters are applied locally to
// complete lines, even when ADB splits messages across multiple stdout chunks.
function streamLogcat({ file, args, env, filter, output, alive, ended, launch = spawn,
  interval = 5000, timeLimit = 15 * 60 * 1000 }) {
  const proc = launch(file, args, {
    shell: false, windowsHide: true, cwd: os.homedir(), env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'ignore']
  });
  const needle = filter.toLowerCase();
  const lines = [];
  let previous = '', truncated = false, done = false, busy = false, redraw;
  function flush() {
    clearTimeout(redraw);
    redraw = undefined;
    if (lines.length) output.replace(lines.join('\n') + '\n');
  }
  function line(text) {
    const safe = scrubLine(text);
    if (needle && !safe.toLowerCase().includes(needle)) return;
    if (lines.length >= 400) lines.shift();
    lines.push(safe);
    if (!redraw) redraw = setTimeout(flush, 350);
  }
  function onData(data) {
    if (done) return;
    const parts = data.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!truncated) {
        const part = parts[i];
        const max = 2048 - previous.length;
        previous += part.slice(0, max);
        if (part.length > max) { truncated = true; previous += '…'; }
      }
      if (i < parts.length - 1) {
        line(previous.trimEnd());
        previous = '';
        truncated = false;
      }
    }
  }
  function stop(reason) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    clearInterval(health);
    proc.stdout.off('data', onData);
    if (proc.exitCode == null && !proc.killed) proc.kill();
    if (redraw) flush();
    ended(reason);
  }
  const health = setInterval(async () => {
    if (busy || done) return;
    busy = true;
    try {
      if (!await alive()) stop('changed');
    } catch { stop('changed'); }
    finally { busy = false; }
  }, interval);
  const timer = setTimeout(() => stop('timeout'), timeLimit);
  proc.once('error', () => stop('failed'));
  proc.once('close', () => stop('closed'));
  proc.stdout.on('error', () => stop('failed'));
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', onData);
  return { stop };
}

module.exports = { streamLogcat, severityList, scrubLog };

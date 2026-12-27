'use strict';

const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { isLocalAddress, sendAsset } = require('./server');
const { language, t } = require('./i18n');
const { swiftSession } = require('./swift-session');

const token = () => randomBytes(24).toString('base64url');
const escapeHtml = text => String(text).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Exact routes only. Project files, source maps and local interpreter diagnostics
// are never HTTP assets. The two bridges run on independent ports and URL keys.
async function assets(names) {
  return new Map(await Promise.all(names.map(async name => [
    name, await fs.readFile(path.join(__dirname, '../media', name), 'utf8')
  ])));
}

async function listen(host, files, route, release, home, requestedPort = 0) {
  if (!isLocalAddress(host)) throw Error(t('Choose a private LAN IPv4 address.', 'Избери частен IPv4 адрес.'));
  if (home && (typeof home.token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(home.token))) throw Error('Invalid Home Screen link');
  if (requestedPort !== 0 && (!home || !Number.isInteger(requestedPort) || requestedPort < 1024 || requestedPort > 65535)) throw Error('Invalid Home Screen port');
  const prefix = '/' + (home ? home.token : token()) + '/';
  let authority, closed;
  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" +
      (home ? "; manifest-src 'self'; img-src 'self'" : ''));
    if (closed || !isLocalAddress(req.socket.remoteAddress) ||
        req.headers.host !== authority || req.headersDistinct.host?.length !== 1 ||
        (req.headers.origin !== undefined && req.headers.origin !== 'http://' + authority)) {
      return res.writeHead(403).end();
    }
    if (!req.url.startsWith(prefix)) return res.writeHead(404).end();
    const name = req.url.slice(prefix.length);
    if (req.method === 'GET' || req.method === 'HEAD') {
      const appFile = home?.files.get(name);
      if (appFile) return sendAsset(req, res, appFile.type, appFile.body);
      if (files.has(name)) {
        const mime = !name ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : 'text/css';
        return sendAsset(req, res, mime + '; charset=utf-8', files.get(name));
      }
    } else if (req.method !== 'POST' || name !== 'input' || !req.headers.origin) {
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    await route(name, req, res);
  }

  const server = http.createServer({ headersTimeout: 10000, requestTimeout: 15000 }, (req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else res.writeHead(400).end();
    });
  });
  server.maxConnections = 32;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const port = server.address().port;
  authority = host + ':' + port;
  return {
    url: 'http://' + authority + prefix, port,
    close() {
      if (!closed) {
        closed = new Promise(resolve => server.close(resolve));
        release();
        server.closeAllConnections();
      }
      return closed;
    }
  };
}

// A SecureField must never send a password over the LAN. Ignore input and
// suppress its initial value, including any sample data entered on the host.
function controls(nodes) {
  const valid = new Map();
  function visit(node) {
    if (node.type === 'secureField') {
      delete node.action;
      delete node.value;
      node.disabled = true;
    } else if (node.action && !node.disabled) {
      valid.set(node.action, node.type);
    }
    node.children.forEach(visit);
  }
  nodes.forEach(visit);
  return valid;
}

function allowed(type, value) {
  if (!type) return false;
  if (type === 'field') return typeof value === 'string' && value.length <= 4096;
  if (type === 'toggle') return typeof value === 'boolean';
  if (type === 'slider') return Number.isFinite(value);
  return value === undefined;
}

async function readAction(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 24576) throw Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// The controller owns the lifetime of the URL. Each open page gets a separate
// disposable worker, a private input key and a clean start after a saved edit.
async function startSwiftBridge({ host = '127.0.0.1', sources, onChange = () => {}, home, port = 0 }) {
  const files = await assets(['bridge-preview.html', 'bridge.css', 'outline.css', 'swift-live.css', 'swift-live.js', 'bridge.js']);
  const html = files.get('bridge-preview.html').replace('{{lang}}', language());
  files.set('', home ? html.replace(/<title>[^<]*<\/title>/, () => home.head) : html);
  files.delete('bridge-preview.html');
  const viewers = new Set();
  let slots = 12;
  let replenished = Date.now();

  function open(res) {
    // Limit worker churn even when a browser repeatedly reconnects.
    const now = Date.now();
    slots = Math.min(12, slots + (now - replenished) / 1000);
    replenished = now;
    if (slots < 1 || viewers.size >= 3) return res.writeHead(429).end();
    slots--;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write('retry: 3000\n\n');
    const page = { res, start, valid: new Map(), sent: 0, since: 0 };
    viewers.add(page);
    const keepAlive = setInterval(() => {
      if (res.writableLength > 1024 * 1024) return res.destroy();
      res.write(': keepalive\n\n');
    }, 15000);
    res.on('close', () => {
      clearInterval(keepAlive);
      page.worker?.stop();
      if (viewers.delete(page)) onChange();
    });
    function start() {
      page.worker?.stop();
      page.key = token();
      page.valid.clear();
      function emit(message) {
        if (res.destroyed || res.writableLength > 1024 * 1024) return res.destroy();
        res.write('data: ' + JSON.stringify({ key: page.key, ...message }) + '\n\n');
      }
      function fail() {
        page.valid.clear();
        // Source file names, token snippets and errors stay on the desktop.
        emit({ unsupported: true });
      }
      try {
        page.worker = swiftSession(sources, frame => {
          page.valid = controls(frame.nodes);
          emit({ frame });
        }, fail);
      } catch { fail(); }
    }
    start();
    onChange();
  }

  async function route(name, req, res) {
    if (name === 'events' && req.method === 'GET' && req.headers.accept?.includes('text/event-stream')) {
      return open(res);
    }
    if (name !== 'input' || req.method !== 'POST') return res.writeHead(404).end();
    if (req.headers['content-type'] !== 'application/json' || req.headersDistinct['content-type']?.length !== 1) {
      return res.writeHead(415).end();
    }
    if (Number(req.headers['content-length']) > 24576) return res.writeHead(413).end();
    const { key, id, value } = await readAction(req);
    const page = [...viewers].find(v => v.key === key);
    if (!page || !allowed(page.valid.get(id), value)) return res.writeHead(403).end();
    if (Date.now() - page.since > 1000) { page.since = Date.now(); page.sent = 0; }
    if (++page.sent > 120) return res.writeHead(429).end();
    page.worker.input(id, value);
    res.writeHead(204).end();
  }

  const connection = await listen(host, files, route, () => {
    for (const page of viewers) {
      page.worker?.stop();
      page.res.end('data: {"stopped":true}\n\n');
    }
    viewers.clear();
  }, home, port);
  return {
    ...connection, downloads: 0,
    get viewers() { return viewers.size; },
    reload(next = sources) {
      sources = next;
      for (const page of viewers) page.start();
    }
  };
}

function identity(info) {
  if (!info.isFile() || info.nlink !== 1n || info.size < 4n || info.size > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw Error(t('Choose a regular file with no links.', 'Избери обикновен файл без връзки.'));
  }
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('.');
}

function fileChanged() {
  return Error(t('This file has changed. Select it again.', 'Файлът е променен. Избери го отново.'));
}

// Check the opened descriptor as well as the directory entry. Never reopen
// the file by name after the checks to serve its contents.
async function openPackage(file, expected) {
  if (identity(await fs.lstat(file, { bigint: true })) !== expected) throw fileChanged();
  const handle = await fs.open(file, 'r');
  try {
    if (identity(await handle.stat({ bigint: true })) !== expected) throw fileChanged();
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function inspectPackage(file) {
  const name = path.basename(file);
  const extension = path.extname(name).toLowerCase();
  if (!path.isAbsolute(file) || !['.apk', '.ipa'].includes(extension) ||
    /[:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name)) {
    throw Error(t('Select one .ipa or .apk package.', 'Избери един пакет .ipa или .apk.'));
  }
  const stat = await fs.lstat(file, { bigint: true });
  const expected = identity(stat);
  const handle = await openPackage(file, expected);
  try {
    const bytes = Buffer.alloc(4);
    await handle.read(bytes, 0, bytes.length, 0);
    if (bytes.toString('hex') !== '504b0304') {
      throw Error(t('The file has no ZIP package header.', 'Файлът няма заглавна част на ZIP пакет.'));
    }
    return { name, size: Number(stat.size), extension, identity: expected };
  } finally { await handle.close(); }
}

function downloadPage(html, { name, size, extension }) {
  const ios = extension === '.ipa';
  const format = ios ? 'IPA' : 'APK';
  const labels = {
    lang: language(), name, extension, format,
    size: new Intl.NumberFormat(language()).format(size) + t(' bytes', ' байта'),
    heading: t('Save your build', 'Запази пакета'),
    download: t('Download ', 'Изтегли ') + format,
    details: ios
      ? t('This saves the file. Installing the app on iPhone requires valid signing and a separate installation method.',
        'Запазваш файла. За инсталиране на iPhone са нужни валиден подпис и отделен метод за инсталация.')
      : t('On Android, open the downloaded package to review the installation prompt. Install only builds you trust.',
        'На Android отвори изтегления пакет, за да прегледаш заявката за инсталация. Инсталирай само приложения от доверени източници.'),
    note: t('Unencrypted Wi-Fi transfer. Stop sharing in VS Code when done.',
      'Некриптиран пренос по Wi-Fi. Спри споделянето във VS Code, когато приключиш.')
  };
  return html.replace(/\{\{(\w+)\}\}/g, (_, key) => escapeHtml(labels[key]));
}

function rangeOf(range, size) {
  if (!range) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start <= end) return { start, end };
}

async function startFileBridge({ host = '127.0.0.1', file, approved, onChange = () => {} }) {
  const info = await inspectPackage(file);
  const { name, size, extension } = info;
  if (approved && (info.identity !== approved.identity || name !== approved.name)) throw fileChanged();
  const files = await assets(['bridge-download.html', 'bridge.css']);
  files.set('', downloadPage(files.get('bridge-download.html'), info));
  files.delete('bridge-download.html');
  const encoded = encodeURIComponent(name).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16));
  let active = 0, downloads = 0;
  async function route(resource, req, res) {
    if (resource !== 'download' + extension) return res.writeHead(404).end();
    const range = rangeOf(req.headers.range, size);
    if (!range) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
    if (active >= 3) return res.writeHead(429).end();
    const { start, end } = range;
    active++;
    let handle;
    try {
      onChange();
      try { handle = await openPackage(file, info.identity); }
      catch { return res.writeHead(409).end(); }
      if (res.destroyed) return;
      if (req.headers.range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      res.writeHead(req.headers.range ? 206 : 200, {
        'Content-Type': extension === '.apk' ? 'application/vnd.android.package-archive' : 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="Mobile-Workbench' + extension + '"; filename*=UTF-8\'\'' + encoded,
        'Content-Length': end - start + 1,
        'Accept-Ranges': 'bytes'
      });
      if (req.method === 'HEAD') return res.end();
      await pipeline(handle.createReadStream({ start, end }), res);
      if (start === 0 && end === size - 1) downloads++;
    } finally {
      active--;
      await handle?.close();
      onChange();
    }
  }
  const connection = await listen(host, files, route, () => {});
  return {
    ...connection,
    get downloads() { return downloads; },
    get viewers() { return active; }
  };
}

module.exports = { startSwiftBridge, startFileBridge, inspectPackage };

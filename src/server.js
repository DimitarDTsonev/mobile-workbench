'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const { isIPv4 } = require('node:net');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const mime = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}));

function isLocalAddress(host) {
  return isIPv4(host) && (host === '127.0.0.1' || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host));
}

// Only point this server at a public static folder. Filtering common sensitive
// names is a precaution and cannot identify secrets inside an allowed asset.
function blocked(name) {
  return !name || name.startsWith('.') || /[. ]$|[\\/:*?"<>|\x00-\x1f]|~\d/.test(name)
    || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
    || /^(node_modules|package(-lock)?\.json|tsconfig\.json|jsconfig\.json)$/i.test(name)
    || /secret|credential|password|private|api[-_]?key|service[-_]?account|(^|[._-])(env|token|auth)([._-]|$)/i.test(name);
}

// Input is a decoded, slash-separated relative path. Callers must also reject
// symlinks and non-regular files while walking the directory tree.
function publicFile(relativePath) {
  return !relativePath.split('/').some(blocked) && mime.has(path.posix.extname(relativePath).toLowerCase());
}

// Inspect only the first 64 KiB. Latin-1 gives a one-to-one mapping from byte
// offsets to string indices even if the buffer ends inside a UTF-8 character.
async function homeHeader(file, size, head) {
  const buffer = Buffer.alloc(Math.min(size, 65536));
  const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
  const html = buffer.toString('latin1', 0, bytesRead);
  const tags = /<!--[\s\S]*?-->|<!doctype\b[^>]*>|<(\/?)([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const removed = [];
  let insert = html.startsWith('\xef\xbb\xbf') ? 3 : 0;
  let cursor = insert, inHead = false, viewport = false, tag;
  while ((tag = tags.exec(html))) {
    if (html.slice(cursor, tag.index).trim() || tag[1]) break;
    cursor = tags.lastIndex;
    if (tag[0].startsWith('<!--')) continue;
    const type = tag[2]?.toLowerCase();
    if (!type || type === 'html' || type === 'head') {
      if (type === 'head') inHead = true;
      if (!removed.length) insert = cursor;
      continue;
    }
    if (['title', 'script', 'style', 'noscript', 'template'].includes(type)) {
      // Do not mistake text inside scripts, styles or titles for page metadata.
      const end = new RegExp('</' + type + '\\s*>', 'ig');
      end.lastIndex = cursor;
      if (!end.exec(html)) break;
      cursor = tags.lastIndex = end.lastIndex;
      if (type === 'title' && /<title\b/i.test(head)) removed.push([tag.index, cursor]);
      continue;
    }
    if (type === 'base') continue;
    if (!['meta', 'link'].includes(type)) break;
    const attr = /\s([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi;
    for (const [, key, quoted, single, plain] of tag[0].matchAll(attr)) {
      const name = key.toLowerCase();
      const value = (quoted ?? single ?? plain).toLowerCase();
      if (name === 'charset' && !removed.length) {
        inHead = true;
        insert = cursor;
      }
      if (name === 'name' && value === 'viewport') viewport = true;
      if ((type === 'meta' && name === 'name' && /^(?:apple-)?mobile-web-app-(?:capable|title|status-bar-style)$/.test(value)) ||
          (type === 'link' && name === 'rel' && /(?:^|\s)(?:manifest|icon|apple-touch-icon(?:-precomposed)?)(?:\s|$)/.test(value))) {
        removed.push([tag.index, cursor]);
        break;
      }
    }
  }
  const mobile = viewport ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';
  const addition = inHead ? mobile + head : '<head>' + mobile + head + '</head>';
  const parts = [buffer.subarray(0, insert), Buffer.from(addition)];
  for (const [start, end] of removed) {
    parts.push(buffer.subarray(insert, start));
    insert = end;
  }
  parts.push(buffer.subarray(insert, bytesRead));
  return { bytesRead, bytes: Buffer.concat(parts) };
}

async function serveFile(root, rawPath, request, response, script, home) {
  // Reject encoded separators before decoding. Validate path components
  // before path.join can normalize traversal into an otherwise valid path.
  if (/%2f/i.test(rawPath)) return missing(response);
  const asset = decodeURIComponent(rawPath || 'index.html');
  if (!publicFile(asset)) return missing(response);
  const ext = path.posix.extname(asset).toLowerCase();

  let target = root;
  for (const part of asset.split('/')) {
    target = path.join(target, part);
    if ((await fs.lstat(target)).isSymbolicLink()) return missing(response);
  }
  const relative = path.relative(root, await fs.realpath(target));
  if (path.isAbsolute(relative) || relative.split(path.sep).some(blocked)) return missing(response);
  const info = await fs.lstat(target);
  if (!info.isFile() || info.nlink !== 1) return missing(response);

  const file = await fs.open(target, 'r');
  try {
    const opened = await file.stat();
    if (opened.dev !== info.dev || opened.ino !== info.ino || !opened.isFile()) return missing(response);
    const html = ext === '.html';
    const header = html && home ? await homeHeader(file, opened.size, home.head) : undefined;
    const start = header?.bytesRead ?? 0;
    const extra = html ? Buffer.byteLength(script) + (header?.bytes.length ?? 0) - start : 0;
    // Keep root-relative manifest and icon links on this origin even if the
    // project supplies a <base> tag pointing at another site.
    if (header) response.setHeader('Content-Security-Policy', "base-uri 'self'");
    response.writeHead(200, {
      'Content-Type': mime.get(ext),
      'Content-Length': opened.size + extra,
    });
    if (request.method === 'HEAD') return response.end();
    if (header) response.write(header.bytes);
    if (opened.size > start) {
      const source = file.createReadStream({ autoClose: false, start, end: opened.size - 1 });
      await pipeline(source, response, { end: false });
    }
    response.end(html ? script : undefined);
  } finally {
    await file.close();
  }
}

function missing(response) {
  response.writeHead(404).end();
}

// In-memory preview assets. Keep .mobileconfig out of the public file allowlist.
function sendAsset(request, response, type, body) {
  if (type === 'application/x-apple-aspen-config') {
    response.setHeader('Content-Disposition', 'inline; filename="Mobile-Workbench.mobileconfig"');
  }
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body)
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

/** Only an explicitly configured Home Screen preview can reuse a previous URL. */
async function startServer({ root, host = '127.0.0.1', port = 0, home }) {
  if (!isLocalAddress(host)) throw new Error('Choose loopback or a private LAN IPv4 address.');
  if (home !== undefined && (typeof home?.token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(home.token)
      || typeof home.head !== 'string' || !(home.files instanceof Map))) throw new Error('Invalid Home Screen configuration.');
  if (!(await fs.lstat(path.resolve(root))).isDirectory()) throw new Error('A regular web folder is required.');
  const folder = await fs.realpath(root);
  const prefix = '/' + (home?.token ?? randomBytes(24).toString('base64url')) + '/';
  const events = prefix + '_live';
  const script = '\n<script>new EventSource(location.origin + "' + events + '").onmessage = () => location.reload()</script>\n';
  const viewers = new Set();
  let authority;

  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.headers.host !== authority || request.headersDistinct.host?.length !== 1) {
      return response.writeHead(403).end();
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    const pathname = request.url.split('?', 1)[0];
    if (!pathname.startsWith(prefix)) return missing(response);
    if (pathname === events) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (request.method === 'HEAD') return response.end();
      viewers.add(response);
      response.on('close', () => viewers.delete(response));
      response.write(': ready\n\n');
      return;
    }
    const asset = pathname.slice(prefix.length);
    const resource = home?.files.get(asset);
    if (resource) return sendAsset(request, response, resource.type, resource.body);
    serveFile(folder, asset, request, response, script, home).catch(() => {
      if (response.headersSent) response.destroy();
      else missing(response);
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const boundPort = server.address().port;
  authority = host + (boundPort === 80 ? '' : ':' + boundPort);
  let closed;
  return {
    url: 'http://' + authority + prefix,
    port: boundPort,
    reload() {
      for (const response of viewers) response.write('data: reload\n\n');
    },
    close() {
      if (!closed) {
        closed = new Promise(resolve => server.close(resolve));
        server.closeAllConnections();
        viewers.clear();
      }
      return closed;
    },
  };
}

module.exports = { startServer, publicFile, isLocalAddress, sendAsset };

'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { t } = require('./i18n');

const workflow = '.github/workflows/ios-device.yml';
const artifactName = 'MobileWorkbench-unsigned.ipa';
const template = path.join(__dirname, 'ios-device.yml');
const validId = n => Number.isSafeInteger(n) && n > 0;
const validSha = sha => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha);

function validRepository(id) {
  return typeof id === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9._-]{1,100}$/i.test(id)
    && !/\/\.{1,2}$/.test(id);
}

function validBranch(ref) {
  return typeof ref === 'string' && /^[a-z0-9_][a-z0-9_./-]{0,199}$/i.test(ref)
    && !ref.includes('..') && !ref.endsWith('.') && !ref.startsWith('refs/')
    && ref.split('/').every(part => part && !part.startsWith('.') && !part.endsWith('.lock'));
}

async function matchesWorkflow(project, text) {
  if (!['swiftui', 'flutter'].includes(project.kind) || (!Buffer.isBuffer(text) && typeof text !== 'string')) return false;
  const normalized = value => value.toString().replace(/\r\n/g, '\n');
  return normalized(text) === normalized(await fs.readFile(template));
}

function requestError(status) {
  if ([401, 403].includes(status)) return Error(t('Check GitHub permissions, Actions policy and rate limits.', 'Провери правата в GitHub, настройките на Actions и лимитите за заявки.'));
  if ([404, 422].includes(status)) return Error(t('Check access, branch and workflow. Add ios-device.yml to the default branch and the build branch.', 'Провери достъпа, клона и workflow файла. Добави ios-device.yml в основния клон и в този за компилация.'));
  return Error(t('GitHub request failed. Check your connection or open Actions in a browser.', 'Заявката до GitHub е неуспешна. Провери връзката или отвори Actions в браузъра.') + (status ? ' HTTP ' + status : ''));
}

async function request(url, options) {
  try {
    return await fetch(url, { ...options, redirect: 'manual' });
  } catch {
    // Network errors may include a temporary artifact URL.
    throw requestError();
  }
}

function github(session, repository) {
  if (!validRepository(repository) || !session?.accessToken) throw requestError(401);
  const base = 'https://api.github.com/repos/' + repository;
  const headers = {
    Authorization: 'Bearer ' + session.accessToken,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Mobile-Workbench',
    'X-GitHub-Api-Version': '2026-03-10'
  };
  async function json(route, body) {
    const options = { headers, signal: AbortSignal.timeout(30000) };
    if (body) {
      options.method = 'POST';
      options.body = JSON.stringify(body);
      options.headers = { ...headers, 'Content-Type': 'application/json' };
    }
    const response = await request(base + route, options);
    if (!response.ok) throw requestError(response.status);
    if (response.status === 204) return {};
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) throw requestError();
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch { throw requestError(); }
  }
  return {
    async checkWorkflow(project, sha) {
      if (!validSha(sha)) throw requestError();
      const file = await json('/contents/' + workflow + '?ref=' + sha);
      if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string' ||
          !await matchesWorkflow(project, Buffer.from(file.content, 'base64'))) {
        throw Error(t('The GitHub workflow differs from the bundled ios-device.yml. Review it in GitHub before proceeding.', 'Файлът в GitHub се различава от включения ios-device.yml. Прегледай го в GitHub, преди да продължиш.'));
      }
    },
    branch: ref => json('/branches/' + encodeURIComponent(ref)),
    dispatch: (ref, inputs) => json('/actions/workflows/ios-device.yml/dispatches', { ref, inputs }),
    runs: ref => json('/actions/workflows/ios-device.yml/runs?event=workflow_dispatch&per_page=20&branch=' + encodeURIComponent(ref)),
    run: id => json('/actions/runs/' + id),
    async artifact(runId) {
      const result = await json('/actions/runs/' + runId + '/artifacts');
      const item = result.artifacts?.find(a => a.name === artifactName && !a.expired);
      if (!item || !validId(item.id) || !validId(item.size_in_bytes) ||
          !/^sha256:[0-9a-f]{64}$/.test(item.digest) || item.size_in_bytes > 1024 ** 3) {
        throw Error(t('No current IPA with a SHA-256 digest up to 1 GB. Open the run in Actions or build again.', 'Няма наличен IPA файл до 1 GB със SHA-256. Отвори компилацията в Actions или я стартирай отново.'));
      }
      return item;
    },
    async download(item, dest, signal, report) {
      if (!validId(item.id) || !path.isAbsolute(dest) || path.extname(dest).toLowerCase() !== '.ipa' ||
          /[:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path.basename(dest))) {
        throw Error(t('Choose a local .ipa filename.', 'Избери локален файл с разширение .ipa.'));
      }
      if (await fs.lstat(dest).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw existingIpa();
      // GitHub uses the /zip API route even for a single-file, unarchived artifact.
      let response = await request(base + '/actions/artifacts/' + item.id + '/zip', { headers, signal });
      for (let n = 0; n < 3 && [301, 302, 303, 307, 308].includes(response.status); n++) {
        const target = URL.canParse(response.headers.get('location')) && new URL(response.headers.get('location'));
        if (!target || target.protocol !== 'https:' || target.username || target.password || target.port ||
            !/\.(?:blob\.core\.windows\.net|actions\.githubusercontent\.com)$/.test(target.hostname)) throw requestError();
        // Never forward the VS Code GitHub session to blob storage.
        response = await request(target, { signal });
      }
      if (response.status !== 200 || !response.body) throw requestError(response.status);
      await saveArtifact(response.body, item, dest, signal, report);
    }
  };
}

function existingIpa() {
  return Error(t('Choose a new file name. The existing IPA is unchanged.', 'Избери ново име. Съществуващият IPA файл е запазен без промени.'));
}

async function saveArtifact(stream, item, dest, signal, report) {
  const temp = path.join(path.dirname(dest), '.mobile-' + randomUUID() + '.partial');
  const hash = createHash('sha256');
  let size = 0, prefix = Buffer.alloc(0);
  const invalid = () => Error(t('The IPA header, size or SHA-256 digest does not match the build.', 'Заглавната част, размерът или SHA-256 на IPA файла се различават от компилацията.'));
  const file = await fs.open(temp, 'wx', 0o600);
  try {
    for await (const chunk of stream) {
      signal.throwIfAborted();
      size += chunk.length;
      if (size > item.size_in_bytes || size > 1024 ** 3) throw invalid();
      if (prefix.length < 38) prefix = Buffer.concat([prefix, chunk.subarray(0, 38 - prefix.length)]);
      hash.update(chunk);
      await file.writeFile(chunk);
      report(chunk.length * 100 / item.size_in_bytes);
    }
    if (size < 38 || size !== item.size_in_bytes || 'sha256:' + hash.digest('hex') !== item.digest ||
        prefix.readUInt32LE(0) !== 0x04034b50 || prefix.subarray(30).toString() !== 'Payload/') throw invalid();
    await file.close();
    signal.throwIfAborted();
    await fs.copyFile(temp, dest, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code === 'EEXIST') throw existingIpa();
    throw error;
  } finally {
    await file.close();
    await fs.unlink(temp).catch(() => {});
  }
}

module.exports = { github, workflow, template, artifactName, matchesWorkflow, validRepository, validBranch, validId, validSha };

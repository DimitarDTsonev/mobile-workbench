'use strict';
const { createHash } = require('node:crypto');
const path = require('node:path');
const { isLocalAddress } = require('./server');
const { t } = require('./i18n');

function address(value) {
  const { host, port, token } = value || {};
  if (typeof host === 'string' && isLocalAddress(host) &&
      Number.isInteger(port) && port >= 1024 && port <= 65535 &&
      typeof token === 'string' && /^[A-Za-z0-9_-]{32}$/.test(token)) {
    return { host, port, token };
  }
}

class HomeLink {
  constructor(context, project) {
    this.secrets = context.secrets;
    // Extension updates relocate the bundled examples. Their framework is stable.
    const builtin = !!project.sample || project.kind === 'demo';
    const identity = [project.kind, builtin, builtin ? '' : path.resolve(project.dir)];
    if (!builtin && project.loose && project.entry) identity.push(path.resolve(project.entry));
    this.key = 'mobileWorkbench.home.v1.' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }

  async read() {
    const raw = await this.secrets.get(this.key);
    if (!raw) return;
    try { return address(JSON.parse(raw)); }
    catch { return undefined; }
  }

  async save(value) {
    const link = address(value);
    if (!link) throw Error(t('Invalid Home Screen link.', 'Невалиден адрес за началния екран.'));
    await this.secrets.store(this.key, JSON.stringify(link));
  }

  async forget() {
    await this.secrets.delete(this.key);
  }
}

module.exports = { HomeLink };

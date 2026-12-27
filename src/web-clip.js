'use strict';
const { createHash, randomBytes } = require('node:crypto');
const { appName, publicIcon } = require('./home-screen');
const { isLocalAddress } = require('./server');
const { t } = require('./i18n');

// Keep both IDs stable when reinstalling a project's profile after a URL or
// artwork change. UUIDv8 allows application-defined data derived from SHA-256.
function projectUUID(projectKey, role) {
  const bytes = createHash('sha256').update('mobile-workbench.' + role + '\0').update(projectKey).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex', 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function xml(text) {
  return text.replace(/[\ud800-\udfff\ufffe\uffff]/gu, '\ufffd').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

function webClipProfile({ url, name, icon, projectKey }) {
  // Only accept the exact URL issued by the preview server, without URL normalization.
  const link = typeof url === 'string' && /^http:\/\/([\d.]{7,15}):([1-9]\d{3,4})\/[A-Za-z0-9_-]{32}\/$/.exec(url);
  if (!link || !isLocalAddress(link[1]) || Number(link[2]) < 1024 || Number(link[2]) > 65535) {
    throw Error(t('Invalid Home Screen link.', 'Невалиден адрес за началния екран.'));
  }
  if (typeof projectKey !== 'string' || !projectKey.trim()) {
    throw Error(t('Missing Home Screen project.', 'Липсва проект за началния екран.'));
  }
  const label = xml(appName(name) || 'Mobile Workbench');
  const png = publicIcon(icon).bytes.toString('base64');
  const profile = projectUUID(projectKey, 'profile');
  const identifier = 'dev.workbench.home.' + profile;
  const description = t('Adds one removable Home Screen icon. Open it while the preview is shared over Wi-Fi.',
    'Добавя една икона на началния екран. Отвори я, докато споделянето по Wi-Fi е включено. Можеш да я премахнеш по всяко време.');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadIdentifier</key><string>${identifier}</string>
  <key>PayloadUUID</key><string>${profile}</string>
  <key>PayloadDisplayName</key><string>Mobile Workbench · ${label}</string>
  <key>PayloadDescription</key><string>${xml(description)}</string>
  <key>TargetDeviceType</key><integer>1</integer>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key><string>com.apple.webClip.managed</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key><string>${identifier}.webclip</string>
      <key>PayloadUUID</key><string>${projectUUID(projectKey, 'webclip')}</string>
      <key>PayloadDisplayName</key><string>${label}</string>
      <key>Label</key><string>${label}</string>
      <key>URL</key><string>${xml(url)}</string>
      <key>Icon</key><data>${png}</data>
      <key>FullScreen</key><true/>
      <key>IsRemovable</key><true/>
      <key>Precomposed</key><true/>
    </dict>
  </array>
</dict>
</plist>
`;
}

function addWebClipDownload(home, url, appearance, projectKey) {
  const body = webClipProfile({ url, name: appearance.name, icon: appearance.icon, projectKey });
  if (new URL(url).pathname !== '/' + home.token + '/') {
    throw Error(t('Invalid Home Screen link.', 'Невалиден адрес за началния екран.'));
  }
  const filename = 'icon-' + randomBytes(16).toString('base64url') + '.mobileconfig';
  home.files.set(filename, { type: 'application/x-apple-aspen-config', body });
  return url + filename;
}

module.exports = { webClipProfile, addWebClipDownload };

'use strict';

// Host-side profiles are names and explicitly approved folders. No executable
// paths or profile IDs come from a workspace file or a webview message.
const nameOK = value => typeof value === 'string' && value === value.trim() && value.length >= 1 && value.length <= 48 &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|\$\(/.test(value);

function profilesFor(state, kind, paths, valid) {
  const key = 'mobileWorkbench.sdkProfiles.v1.' + process.platform + '.' + kind;
  const stored = state?.get(key, []);
  const allowed = new Set(paths.map(p => p.id));
  const profiles = Array.isArray(stored) ? stored.filter(profile => {
    if (!nameOK(profile?.name) || !profile.folders || typeof profile.folders !== 'object') return false;
    const entries = Object.entries(profile.folders);
    return entries.length && entries.every(([id, dir]) => allowed.has(id) && valid(dir));
  }) : [];
  return { key, profiles };
}

function activeProfile(profiles, paths, overrides) {
  return profiles.find(p => paths.every(({ id }) => p.folders[id] === overrides[id]))?.name;
}

async function changeProfiles({ vscode, state, host, plan, kind, mode, overrides, valid, verify, t }) {
  const paths = plan.paths;
  if (!paths.length || !['save', 'remove', 'apply', 'reset'].includes(mode)) return;
  const trusted = () => vscode.workspace.isTrusted && !vscode.env.remoteName;
  if (!trusted()) return;
  const { key, profiles } = profilesFor(state, kind, paths, valid);
  const win = vscode.window;
  const approve = async (label, detail) => trusted() &&
    await win.showWarningMessage(label, { modal: true, detail }, label) === label && trusted();
  const summary = folders => paths.map(({ id, title }) => title + '   ' + (folders[id] || t('Automatic', 'Автоматично'))).join('\n');
  const scope = t('Only use trusted SDKs. These paths apply to future Workbench tasks and terminals in all local projects. System PATH stays unchanged.',
    'Използвай само доверени SDK. Тези пътища важат за бъдещи задачи и терминали на Workbench във всички локални проекти. Системният PATH се запазва.');
  if (mode === 'save') {
    const folders = {};
    for (const { id } of paths) {
      const current = host.locations[id];
      if (!current) continue;
      if (!valid(current) || !await verify(id, current)) throw Error(t('Choose a valid SDK folder first.', 'Първо избери валидна папка за SDK.') + '\n' + current);
      folders[id] = current;
    }
    if (!Object.keys(folders).length) throw Error(t('Choose an SDK folder below or install a tool before saving.', 'Избери папка на SDK или инсталирай инструмент преди запазване.'));
    const name = (await win.showInputBox({
      title: t('Save SDK paths for ', 'Запази пътищата на SDK за ') + kind,
      placeHolder: t('Example · Client A, JDK 17', 'Пример · Клиент А, JDK 17'),
      validateInput: input => nameOK(input.trim()) ? undefined : t('Enter a profile name with 1–48 characters.', 'Въведи име на профила от 1 до 48 знака.')
    }))?.trim();
    if (!nameOK(name)) return;
    const before = profiles.filter(p => p.name.toLowerCase() !== name.toLowerCase());
    const action = before.length === profiles.length ? t('Save profile', 'Запази профила') : t('Replace profile', 'Замени профила');
    if (!await approve(action, name + '\n\n' + summary(folders) + '\n\n' + t('Use Apply profile to switch to these SDKs.', 'Използвай „Приложи профил“, за да превключиш към тези SDK.'))) return;
    await state.update(key, [...before, { name, folders }]);
    return;
  }
  let folders = {}, action = t('Use automatic detection', 'Автоматично откриване'), label = kind;
  if (mode !== 'reset') {
    if (!profiles.length) return;
    const title = mode === 'apply' ? t('Apply profile', 'Приложи профил') : t('Remove profile', 'Премахни профил');
    const chosen = await win.showQuickPick(profiles.map(profile => ({
      label: profile.name, detail: Object.values(profile.folders).join(' · '), profile
    })), { title: title + ' · ' + kind });
    const profile = chosen?.profile;
    if (!profiles.includes(profile) || !trusted()) return;
    if (mode === 'remove') {
      if (await approve(title, profile.name + '\n\n' + t('Current paths and installed tools will stay unchanged.', 'Пътищата и инсталираните инструменти ще се запазят.'))) {
        await state.update(key, profiles.filter(p => p !== profile));
      }
      return;
    }
    ({ folders } = profile);
    label = profile.name;
    action = title;
  }
  if (!await approve(action, label + '\n\n' + summary(folders) + '\n\n' + scope)) return;
  const next = { ...overrides };
  for (const { id } of paths) {
    if (!folders[id]) { delete next[id]; continue; }
    if (!await verify(id, folders[id])) {
      throw Error(t('SDK missing. Existing paths are unchanged. Choose the folder again.', 'Липсва SDK. Пътищата се запазиха. Избери отново папката.') + '\n' + folders[id]);
    }
    next[id] = folders[id];
  }
  if (trusted()) return next;
}

module.exports = { profilesFor, activeProfile, changeProfiles };

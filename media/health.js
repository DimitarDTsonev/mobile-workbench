'use strict';

// Values are formatted by the host. Actions route through the same review
// dialogs as Setup, including when started from a diagnostic result.
function renderHealth(plan, data, invoke) {
  const panel = $('#healthPanel');
  if (!panel) return;
  const t = (en, bg) => data.language === 'bg' ? bg : en;
  const { count, active, assigned, report, isolated, usingIsolated } = plan.health || {};
  const add = (parent, tag, label, cls) => {
    const child = element(tag, label, cls);
    parent.append(child);
    return child;
  };
  function control(parent, label, action, cls) {
    const button = add(parent, 'button', label, cls);
    button.disabled = data.installing;
    if (typeof action === 'string') button.dataset.health = action;
    button.onclick = () => {
      if (typeof action === 'string') invoke({ health: action });
      else if (action.tab === 'devices') navigate('devices');
      else invoke(action);
    };
  }
  const expanded = !!panel.querySelector('details[open]');
  panel.replaceChildren();
  const header = add(panel, 'div', '', 'health-row');
  const label = add(header, 'div');
  add(label, 'strong', t('Environment manager', 'Среда за разработка'));
  const check = t('Check environment', 'Провери средата');
  if (report) {
    const issues = report.rows.filter(item => item.level === 'issue').length;
    add(label, 'small', new Date(report.at).toLocaleTimeString(t('en-GB', 'bg-BG')) + ' · ' +
      report.cpu + ' · ' + report.ram + ' GiB RAM · ' + issues + t(' issues', ' проблема'));
  } else add(label, 'small', t('Review versions and compatibility before you build.', 'Провери версиите и съвместимостта преди компилация.'));
  control(header, report ? t('Check again', 'Провери отново') : check, 'check', 'accent');
  if (report) {
    const list = add(panel, 'div', '', 'health-result');
    list.setAttribute('aria-live', 'polite');
    for (const { label, value, level, detail, fix } of report.rows) {
      const row = add(list, 'div', '', 'health-row health-' + level);
      const group = add(row, 'div');
      const sign = level === 'issue' ? '!' : level === 'ok' ? '✓' : 'i';
      add(group, 'b', sign + '  ' + label);
      add(group, 'span', value);
      if (detail) add(group, 'small', detail);
      if (fix?.tab === 'devices') control(row, t('Devices', 'Устройства'), fix);
      else if (fix?.path && plan.paths.some(p => p.id === fix.path)) control(row, t('SDK folder', 'Папка на SDK'), fix);
      else if (fix?.ids) {
        const item = plan.items.find(i => i.id === fix.ids[0]);
        if (item) control(row, item.action, fix);
      }
    }
    add(panel, 'small', t('Snapshot of the detected tools. Recheck after changes. A real build verifies your project.',
      'Моментна проверка на инструментите. Провери отново след промени и потвърди с реална компилация.'));
  }
  if (isolated) {
    const line = add(panel, 'div', '', 'health-row health-isolated');
    add(line, 'small', usingIsolated ? t('Isolated SDKs active for this workspace.', 'Изолирани SDK за тази работна папка.') :
      t('Local SDK options in .work/sdk', 'Локални инструменти в .work/sdk'));
    control(line, usingIsolated ? t('Stop using isolated SDKs', 'Изключи изолираните SDK') :
      t('Use isolated SDKs', 'Използвай изолирани SDK'), usingIsolated ? 'detach' : 'isolate');
  }
  if (plan.paths.length && !usingIsolated) {
    const details = add(panel, 'details');
    details.open = expanded;
    add(details, 'summary', [t('SDK profiles', 'Профили за SDK'), count || 0, active].filter(v => v !== undefined).join(' · '));
    add(details, 'small', t('Choose SDK folders below, save them by name, then apply a profile to switch versions.',
      'Избери папките на SDK по-долу, запази ги с име и приложи профил за смяна на версиите.'));
    const actions = add(details, 'div', '', 'row wrap');
    control(actions, t('Save profile', 'Запази профил'), 'save');
    if (count) {
      control(actions, t('Apply profile', 'Приложи профил'), 'apply');
      control(actions, t('Remove profile', 'Премахни профил'), 'remove');
    }
    if (assigned) control(actions, t('Auto-detect', 'Автоматично'), 'reset');
  }
}

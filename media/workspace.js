'use strict';
// Presets only rearrange two simple editor groups. Focus and comparisons
// live in the webview and do not close documents or destroy debug sessions.
let benchData = {}, benchFrame, compareCards = [];
const benchText = (en, bg) => document.documentElement.lang === 'bg' ? bg : en;
function benchButton(parent, text, key, fn, cls) {
  const button = element('button', text, cls);
  button.dataset.bench = key;
  button.onclick = fn || (() => post('desktop', key));
  parent.append(button);
  return button;
}
function toggleBench(open) {
  $('#benchPanel').hidden = !open;
  $('#benchOpen').setAttribute('aria-expanded', String(open));
  post('desktop', open ? 'refresh' : 'close');
  if (open) renderBench();
}
function renderBench(details) {
  if (details) benchData = details;
  const panel = $('#benchPanel');
  const say = benchText;
  if (panel.hidden || !state) return;
  const focused = panel.contains(document.activeElement) && document.activeElement.dataset.bench;
  panel.replaceChildren();
  const head = element('div', '', 'panel-top');
  head.append(element('h2', say('Workspace', 'Работно пространство')));
  benchButton(head, say('Close', 'Затвори'), 'close', () => toggleBench(false));
  panel.append(head);
  const modes = element('div', '', 'bench-modes');
  const choices = [
    ['code', say('Code', 'Код'), '65 / 35'],
    ['chat', say('AI chat', 'AI чат'), say('Open chat', 'Отвори чата')],
    ['debug', say('Debug', 'Дебъгване'), say('Run and Debug', 'Run and Debug')],
    ['design', say('Design', 'Дизайн'), '32 / 68'],
    ['compare', say('Compare', 'Сравни'), say('2–3 screens', '2–3 екрана')],
    ['external', say('Phone', 'Телефон'), say('Test on device', 'Тест на устройство')]
  ];
  for (const [mode, title, caption] of choices) {
    const b = benchButton(modes, title, mode, () => {
      if (mode !== 'debug') toggleBench(false);
      if (mode === 'compare') navigate('compare');
      if (mode === 'external') navigate('devices');
      post('desktop', mode);
    });
    b.append(element('small', caption));
  }
  panel.append(modes);
  const layoutButtons = element('div', '', 'row wrap');
  benchButton(layoutButtons, say('Save split', 'Запази делението'), 'save');
  benchButton(layoutButtons, say('Restore', 'Възстанови'), 'restore').disabled = !benchData.saved;
  benchButton(layoutButtons, say('Focus', 'Фокус'), 'focus', () => { toggleBench(false); $('#railFocus').click(); });
  panel.append(layoutButtons, element('p', say('Save the widths of two editor groups. Extra groups stay in place.', 'Запази размерите на две групи. Допълнителните групи остават на мястото си.')));
  panel.append(element('strong', benchData.session || say('Debugger', 'Дебъгер')));
  const debug = element('div', '', 'row wrap');
  if (benchData.session) {
    for (const [key,label] of [['pause',say('Pause','Пауза')],['continue',say('Continue','Продължи')],['step',say('Step over','Стъпка')],['into',say('Step in','Влез')],['out',say('Step out','Излез')],['stop',say('Stop','Спри')]]) {
      benchButton(debug,label,key);
    }
  } else {
    benchButton(debug, say('Start…','Старт…'), 'start', undefined, 'accent').disabled = !!state.sample;
    benchButton(debug, 'Run and Debug', 'debugger');
  }
  benchButton(debug, say('Breakpoint','Прекъсване') + ' · ' + (benchData.breakpoints || 0), 'breakpoint').disabled = !!state.sample || !state.outline;
  panel.append(debug);
  const option = element('label', '', 'row');
  const check = element('input');
  check.type = 'checkbox';
  check.checked = !!benchData.autoHide;
  check.onchange = () => post('desktop', 'autoHide');
  option.append(check, say('Hide task terminal after success', 'Скрий терминала при успех'));
  panel.append(option);
  if (benchData.lastTask) {
    const task = benchData.lastTask;
    panel.append(element('p', task.name + ' · ' + (task.code === 0 ? say('Passed', 'Успешно') : say('Stopped', 'Спряно') + ' ' + (task.code ?? ''))));
  }
  const issues = element('div', '', 'row wrap');
  benchButton(issues, say('Problems', 'Проблеми'), 'problems');
  benchButton(issues, say('Recheck', 'Опресни'), 'refresh');
  panel.append(issues);
  if (!benchData.issues?.length) panel.append(element('p',say('No project diagnostics reported yet.', 'Липсват диагностики за проекта.')));
  for (const issue of benchData.issues || []) {
    const button = benchButton(panel, issue.message, 'issue', () => post('desktop', { issue:issue.id }), 'bench-issue');
    button.prepend(element('small', (issue.severity ? '▲ ' : '● ') + issue.file + ' · ' + issue.line));
  }
  if (focused && focused !== 'issue') panel.querySelector('[data-bench="' + focused + '"]')?.focus({ preventScroll:true });
}
function benchInit() {
  $('#benchOpen').onclick = () => toggleBench($('#benchPanel').hidden);
  $('#compareOpen').onclick = () => navigate('compare');
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#benchPanel').hidden) toggleBench(false); });
  new ResizeObserver(() => sizeComparison()).observe($('#compare'));
}
function comparisonNames() {
  const defaults = [device.value === 'Custom' ? 'iPhone 16 Pro' : device.value, 'Galaxy S23', 'iPad mini (6)'];
  if (defaults[0] === defaults[1]) defaults[1] = 'iPhone 16 Pro';
  if (defaults[0] === defaults[2]) defaults[2] = 'iPhone SE (3rd gen)';
  return defaults.map((name,i) => Object.hasOwn(devices, prefs.screens?.[i]) ? prefs.screens[i] :
    Object.hasOwn(devices, name) ? name : 'iPhone 16 Pro');
}
function openComparison() {
  const root = $('#compare');
  if (!state || root.hidden) return;
  const say = benchText;
  const bar = element('div', '', 'compare-actions row wrap');
  const title = element('div');
  title.append(element('h2', say('Compare devices', 'Сравни устройства')), element('small', state.name + ' · ' +
    (benchFrame ? say('Shared SwiftUI session','Обща SwiftUI сесия') : state.outline ? say('Layout sketch','Скица на екрана') : say('Independent browser sessions','Отделни браузърни сесии'))));
  bar.append(title);
  const update = () => { vscode.setState(prefs); openComparison(); };
  benchButton(bar, prefs.three ? say('2 screens','2 екрана') : say('3 screens','3 екрана'), 'count', () => { prefs.three = !prefs.three; update(); });
  benchButton(bar, say('Rotate','Завърти'), 'rotate', () => { prefs.compareRotate = !prefs.compareRotate; update(); });
  benchButton(bar, say('Back to Studio','Към студиото'), 'back', () => navigate('preview'), 'accent');
  const grid = element('div','','compare-grid');
  root.replaceChildren(bar,grid);
  if (!state.outline && !state.url) {
    grid.append(element('p', say('Open a native project or start a local preview first.', 'Отвори мобилен проект или стартирай локален преглед.')));
    compareCards = [];
    return;
  }
  prefs.screens = comparisonNames();
  compareCards = prefs.screens.slice(0,prefs.three ? 3 : 2).map((name,index) => {
    const card = element('div','','compare-device');
    const select = device.cloneNode(true);
    select.removeAttribute('id');
    select.querySelector('option[value=Custom]')?.remove();
    select.value = name;
    select.setAttribute('aria-label', say('Device ','Устройство ') + (index + 1));
    select.onchange = () => { prefs.screens[index] = select.value; update(); };
    const screen = element('div','','compare-screen');
    const shell = element('div','','compare-shell');
    const frame = element('div','','compare-frame');
    const viewport = element('div','','hw-viewport');
    const host = element(state.outline ? 'div' : 'iframe');
    if (!state.outline) {
      host.title = name;
      host.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
      host.referrerPolicy = 'no-referrer';
      host.src = state.url;
    }
    viewport.append(host); frame.append(viewport); shell.append(frame); screen.append(shell);
    const sizes = element('small');
    card.append(select, screen, sizes);
    grid.append(card);
    return { name, screen, shell, frame, host, sizes };
  });
  refreshComparison();
}
function refreshComparison() {
  if ($('#compare').hidden) return;
  for (const c of compareCards) {
    if (state.outline && benchFrame) {
      window.drawSwiftLive(c.host, benchFrame, (key, value) => post('swiftInput', { session: swiftId, id:key, value }));
      c.host.classList.add('compare-live');
    } else if (state.outline) {
      c.host.classList.remove('compare-live');
      window.drawOutline(c.host,state.outline,state.kind);
    }
    window.handsets.apply(c.name, !!prefs.compareRotate, false, c.frame, state.outline ? c.host : null);
  }
  sizeComparison();
}
function sizeComparison() {
  if ($('#compare').hidden) return;
  const rotate = !!prefs.compareRotate;
  for (const { name,screen,shell,frame,sizes } of compareCards) {
    const [w,h] = rotate ? [...devices[name]].reverse() : devices[name];
    const [x,y] = window.handsets.insets(name,rotate,false);
    const k = Math.max(.05,Math.min(1,(screen.clientWidth-24)/(w+x),(screen.clientHeight-24)/(h+y)));
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    frame.style.transform = 'scale(' + k + ')';
    shell.style.width = Math.ceil((w+x)*k) + 'px'; shell.style.height = Math.ceil((h+y)*k) + 'px';
    sizes.textContent = w + ' × ' + h + '  ·  ' + Math.round(100*k) + '%';
  }
}
function benchNavigate(id) {
  if (!$('#benchPanel').hidden) toggleBench(false);
  if (id === 'compare') openComparison();
  else if (compareCards.length) {
    $('#compare').replaceChildren();
    compareCards = [];
  }
}

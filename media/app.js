'use strict';
const vscode = acquireVsCodeApi();
const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
const post = (action, key) => vscode.postMessage({ action, key });
const prefs = vscode.getState() || { zoom: 0, rotated: false, custom: [360, 800] };
const devices = window.handsets.devices;
const icons = {
  compare: 'M3 4h7v16H3z M14 6h7v13h-7z M6 7h1 M17 9h1',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  chat: 'M3 4h18v13H9l-5 4v-4H3z M7 9h10M7 12h6',
  expand: 'M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6',
  logo: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM10 8l-3 4 3 4m4-8 3 4-3 4',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM10 5h4m-3 14h2',
  folder: 'M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 9h20',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7',
  upload: 'M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 16V3m-5 5 5-5 5 5',
  settings: 'M9 4l1-2h4l1 2 3 1 2 0 2 4-2 2v2l2 2-2 4h-3l-2 1-1 2h-4l-1-2-2-1H4l-2-4 2-2v-2L2 9l2-4h3z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  rotate: 'M3 8V3h5M3 3l3 3M5 11l6-6 10 10-6 6zM4 15v4h5',
  refresh: 'M20 5v5h-5M4 19v-5h5m-5-4A8 8 0 0 1 18 7l2 3M4 14l2 3a8 8 0 0 0 14-3',
  external: 'M14 3h7v7M21 3 11 13M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16',
  terminal: 'm4 5 7 7-7 7m9-1h7',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4m-7 1v3h3m4 0h-.1M21 14h-.1',
  close: 'M5 5l14 14M19 5 5 19', select: 'm7 9 5-5 5 5M7 15l5 5 5-5',
  sliders: 'M3 7h3m4 0h11m-18 10h11m4 0h3M6 5h4v4H6zm8 10h4v4h-4z',
  play: 'M5 4v16l14-8z'
};
for (const el of all('[data-icon]')) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', icons[el.dataset.icon]);
  svg.append(path);
  el.prepend(svg);
  if (el.title) el.setAttribute('aria-label', el.title);
}

function element(tag, label, cls) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (cls) node.className = cls;
  return node;
}
function actionButton(label, action, key, cls) {
  const button = element('button', label, cls);
  button.onclick = () => post(action, key);
  return button;
}

let state;
let captured, startPoint, toolFilter, swiftId;
let stacks;
function localize(language) {
  setLocale(language);
  $('#language').value = language;
  $('#device option[value=Custom]').text = tr('Custom');
  for (const option of device.options) {
    if (option.value.startsWith('Galaxy Z Fold')) option.text = language === 'bg'
      ? option.value.replace(' · Cover', ' · Външен').replace(' · Open', ' · Разгънат') : option.value;
  }
  for (const b of all('nav button')) b.title = b.textContent.trim();
  toolFilter = tr('All');
  $('#platforms').replaceChildren();
  stacks = {
    swiftui: { title: 'SwiftUI', name: 'Swift', symbol: 'Sw', target: 'iOS', file: 'ContentView.swift', tools: ['swift','swiftSDK'],
      intro: tr('Try supported SwiftUI code in the interactive phone on Windows. Build for iPhone with Xcode on macOS.') },
    compose: { title: 'Jetpack Compose', name: 'Kotlin', symbol: 'Kt', target: 'Android', file: 'MainActivity.kt', tools: ['kotlin','studio','jdk','gradle'],
      intro: tr('Native Android with Kotlin and Material 3. Run on an Android emulator or a connected device.') },
    flutter: { title: 'Flutter', name: 'Dart', symbol: 'Fl', target: 'Android + iOS', file: 'main.dart', tools: ['flutter','flutterSDK','dart','studio'],
      intro: tr('One Dart interface for both platforms. Use Hot Reload and test locally on Android.') }
  };
  for (const [kind, data] of Object.entries(stacks)) {
    const card = element('article', '', 'platform ' + kind);
    const caption = element('div', '', 'panel-top');
    caption.append(element('b', data.symbol, 'symbol'), element('span', data.target, 'badge'));
    card.append(caption, element('h2', data.title), element('small', data.name + '  /  ' + data.file),
      element('p', data.intro), actionButton(tr('Explore demo'), 'sample', kind, 'primary'),
      actionButton(tr('Start blank'), 'blankNative', kind), actionButton(tr('Open project'), 'attach', kind, 'link'));
    $('#platforms').append(card);
  }
}
function pane(id) {
  for (const button of all('[data-pane]')) {
    const active = id === button.dataset.pane;
    button.setAttribute('aria-pressed', active);
    $('#' + button.dataset.pane + 'Pane').hidden = !active;
  }
  $('#otherActions').hidden = id !== 'project';
  $('#preview').classList.toggle('editing-style', id === 'style');
}
for (const button of all('[data-pane]')) button.onclick = () => pane(button.dataset.pane);
function setupForProject() {
  selectedPlan = Object.hasOwn(setupStacks, state.kind) ? state.kind : 'expo';
  navigate('setup');
}
$('#showSetup').onclick = setupForProject;
$('#language').onchange = e => post('language', e.target.value);
$('#customize').onclick = () => {
  navigate('preview');
  pane('style');
  drawer(true);
  $('aside').scrollTop = 0;
};
$('#railFocus').onclick = () => {
  prefs.focus = !prefs.focus;
  workspaceLayout();
  vscode.setState(prefs);
};
function workspaceLayout() {
  const multiple = window.screen.isExtended === true;
  const auto = (prefs.layout || 'auto') === 'auto';
  const compact = prefs.layout === 'compact' || (auto && window.innerWidth < (multiple ? 800 : 920));
  document.body.classList.toggle('slim', compact);
  const focus = !!prefs.focus && !$('#preview').hidden;
  document.body.classList.toggle('focused', focus);
  $('#railFocus').setAttribute('aria-pressed', focus);
  $('#railFocus').title = focus ? tr('Show workspace') : tr('Focus on device');
  $('#railFocus').setAttribute('aria-label', $('#railFocus').title);
  $('#displays').textContent = multiple ? tr('Extended desktop detected. Move Studio to a second screen or use the split view.') :
    tr('Auto adapts to the available width. Use Compact to keep only the phone and shortcuts visible.');
}
window.addEventListener('resize', workspaceLayout);
window.screen.addEventListener?.('change', workspaceLayout);
$('#layout').onchange = e => { prefs.layout = e.target.value; appearance(true); };
for (const el of all('[data-scheme]')) el.onclick = () => {
  prefs.scheme = el.dataset.scheme;
  appearance(true);
};
new MutationObserver(() => {
  if (prefs.scheme === 'system') appearance();
}).observe(document.body, { attributes: true, attributeFilter: ['data-vscode-theme-kind'] });
$('#highlight').onchange = e => post('highlight', e.target.value);
function appearance(save = false) {
  workspaceLayout();
  $('#layout').value = prefs.layout || 'auto';
  const scheme = prefs.scheme || 'midnight';
  const light = /light/.test(document.body.dataset.vscodeThemeKind || '');
  document.body.dataset.surface = scheme === 'system' ? (light ? 'cloud' : 'midnight') : scheme;
  for (const el of all('[data-scheme]')) el.setAttribute('aria-pressed', el.dataset.scheme === scheme);
  document.body.dataset.hue = prefs.hue || 'violet';
  document.body.classList.toggle('no-glow', !!prefs.noGlow);
  $('#glow').checked = !prefs.noGlow;
  for (const el of all('[data-hue]')) el.setAttribute('aria-pressed', el.dataset.hue === document.body.dataset.hue);
  if (save) post('appearance', { scheme, layout: prefs.layout, hue: document.body.dataset.hue, noGlow: !!prefs.noGlow });
  vscode.setState(prefs);
}
for (const swatch of all('[data-hue]')) swatch.onclick = () => { prefs.hue = swatch.dataset.hue; appearance(true); };
$('#glow').onchange = e => { prefs.noGlow = !e.target.checked; appearance(true); };
appearance();
function drawer(open) {
  $('#preview').classList.toggle('open', open);
  $('#shade').hidden = !open;
}
function navigate(id) {
  if (id !== 'preview' && (id !== 'compare' || captured)) post('unmirror');
  drawer(false);
  for (const section of all('.view')) section.hidden = section.id !== id;
  for (const button of all('nav button')) button.setAttribute('aria-current', button.dataset.tab === id ? 'page' : 'false');
  if (id === 'setup' && state) showPlan(selectedPlan || 'swiftui', state);
  if (id !== 'preview') prefs.focus = false;
  workspaceLayout();
  benchNavigate(id);
  if (id === 'preview') fit();
}
for (const el of all('[data-tab]')) el.onclick = () => navigate(el.dataset.tab);
for (const el of all('aside [data-tab=setup]')) el.onclick = setupForProject;
for (const el of all('[data-action]')) el.onclick = () => {
  if ((el.dataset.action === 'expo' || el.classList.contains('node-required')) && !state?.tools.find(t => t.key === 'node')?.installed) {
    navigate('tools');
    return;
  }
  post(el.dataset.action, el.dataset.key);
};
$('#drawer').onclick = () => drawer(true);
$('#close').onclick = $('#shade').onclick = () => drawer(false);
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (prefs.focus) $('#railFocus').click();
    drawer(false);
  }
});
$('#copy').addEventListener('click', () => {
  $('#copy').textContent = tr('Copied');
  setTimeout(() => { $('#copy').textContent = tr('Copy'); }, 1800);
});

const device = $('#device');
const frame = $('#frame');
const canvas = $('#canvas');
const app = $('#app');
for (const [brand, names] of Object.entries(window.handsets.groups)) {
  const group = element('optgroup');
  group.label = brand;
  for (const name of names) group.append(new Option(name, name));
  device.append(group);
}
device.add(new Option(tr('Custom'), 'Custom'));
function fit() {
  if (!canvas.clientWidth) return;
  const [w, h] = devices[device.value] || prefs.custom;
  const [width, height] = captured ? [captured.width, captured.height] : prefs.rotated ? [h, w] : [w, h];
  const [extraX, extraY] = window.handsets.insets(device.value, !!prefs.rotated, !!captured);
  const scale = (!captured && Number(prefs.zoom)) || Math.min(1, (canvas.clientWidth - 40) / (width + extraX), (canvas.clientHeight - 28) / (height + extraY));
  if (scale <= 0) return;
  frame.style.width = width + 'px';
  frame.style.height = height + 'px';
  window.handsets.apply(device.value, !!prefs.rotated, !!captured);
  frame.style.transform = 'scale(' + scale + ')';
  $('#sizer').style.width = Math.ceil((width + extraX) * scale) + 'px';
  $('#sizer').style.height = Math.ceil((height + extraY) * scale) + 'px';
  $('#size').textContent = width + ' × ' + height + ' px';
  $('#zoom').options[0].text = tr('Fit ·') + ' ' + Math.round(scale * 100) + '%';
  $('#zoom').value = String(prefs.zoom);
  vscode.setState(prefs);
}
device.onchange = event => {
  if (event) prefs.manualDevice = device.value;
  prefs.device = device.value;
  $('#custom').hidden = device.value !== 'Custom';
  $('#width').value = prefs.custom[0];
  $('#height').value = prefs.custom[1];
  fit();
};
$('#apply').onclick = () => {
  prefs.custom = ['#width', '#height'].map(id => Math.min(2048, Math.max(240, Math.round(Number($(id).value)))));
  device.onchange();
};
$('#zoom').onchange = e => { prefs.zoom = Number(e.target.value); fit(); };
$('#rotate').onclick = () => { prefs.rotated = !prefs.rotated; fit(); };
$('#reload').onclick = () => {
  if (swiftId) post('swiftRun');
  else if (state?.url) app.src = state.url;
  else if (state?.outline) post('redraw');
};
$('#swiftRun').onclick = () => post(swiftId ? 'swiftStop' : 'swiftRun');
new ResizeObserver(fit).observe(canvas);

function comparison(tool) {
  const example = element('div', '', 'example');
  for (const stage of ['before', 'after']) {
    const side = element('div', '', stage);
    const mock = element('div', '', 'mini ' + tool.key);
    const lines = element('div', '', 'lines');
    for (let n = 0; n < 4; n++) lines.append(element('i'));
    mock.append(lines);
    if (stage === 'after') {
      const sample = {
        node: '> npm run', expo: '▸ icon', lint: '⚠ x',
        codex: '>_', claude: '✳', flutter: '▷ Run', swift: 'View →', swiftSDK: 'swift build',
        kotlin: '@Composable', studio: '▸ AVD', jdk: 'javac', gradle: '▷ Build', dart: '✓ Dart', flutterSDK: 'flutter run'
      }[tool.key];
      mock.append(element('b', sample));
    }
    mock.setAttribute('aria-hidden', 'true');
    side.append(element('span', stage === 'before' ? tr('Before') : tr('After')), mock, element('small', tool[stage]));
    example.append(side);
  }
  return example;
}

function renderTools(tools) {
  const sections = {
    [tr('All')]: tools.map(t => t.key),
    'iOS': stacks.swiftui.tools, 'Android': stacks.compose.tools, 'Flutter': stacks.flutter.tools,
    [tr('AI agents')]: ['codex', 'claude'], [tr('Expo & web')]: ['node', 'lint', 'expo']
  };
  $('#filters').replaceChildren();
  for (const label of Object.keys(sections)) {
    const button = element('button', label, label === toolFilter ? 'accent' : '');
    button.onclick = () => { toolFilter = label; renderTools(tools); };
    $('#filters').append(button);
  }
  $('#catalog').replaceChildren();
  $('#agents').replaceChildren();
  for (const tool of tools) {
    const card = element('article');
    const caption = element('div', '', 'panel-top');
    caption.append(element('b', tool.glyph, 'symbol'), element('span', tool.installed ? tr('Detected') : tool.type, tool.installed ? 'badge on' : 'badge'));
    card.append(caption, element('h2', tool.title), comparison(tool), element('p', tool.info),
      actionButton(tool.label, 'tool', tool.key, tool.installed ? '' : 'accent'));
    if (tool.key === 'swiftSDK' && state.host === 'win32') card.append(actionButton(tr('Windows requirements ↗'), 'link', 'swift', 'link'));
    if (sections[toolFilter].includes(tool.key)) $('#catalog').append(card);
    if (['claude', 'codex'].includes(tool.key)) {
      const shortcut = actionButton(tool.key === 'codex' ? 'Codex' : 'Claude', 'tool', tool.key);
      shortcut.prepend(element('b', tool.glyph));
      shortcut.title = tool.label + ' · ' + tool.title;
      $('#agents').append(shortcut);
    }
  }
  const missing = !tools.find(t => t.key === 'node').installed;
  for (const button of all('.node-missing')) button.hidden = !missing;
  for (const button of all('.node-required')) button.hidden = missing;
}

function renderProjects(projects) {
  const recent = $('#recent');
  recent.replaceChildren();
  for (const [index, project] of projects.entries()) {
    const row = element('div', '', 'recent-item');
    const button = actionButton(project.name, 'select', index);
    button.append(element('small', (stacks[project.kind]?.title || project.kind.toUpperCase()) + ' · ' + project.label));
    const remove = actionButton('×', 'forget', index, 'icon');
    remove.title = tr('Remove from the list and keep the files');
    row.append(button, remove);
    recent.append(row);
  }
  if (!projects.length) recent.append(element('p', tr('Projects you create or open will appear here.')));
  recent.append(actionButton(tr('Trails · Safari web demo'), 'demo', null, 'link'));
}

function swiftControls() {
  const run = $('#swiftRun');
  run.hidden = state?.kind !== 'swiftui' || !!captured;
  run.classList.toggle('running', !!swiftId);
  run.title = swiftId ? tr('Stop local run') : tr('Run supported SwiftUI code locally');
  run.setAttribute('aria-label', run.title);
  $('#swiftRun span').textContent = swiftId ? tr('Stop') : tr('Run locally');
  $('#reload').title = swiftId ? tr('Restart with current code') : tr('Reload');
  $('#reload').setAttribute('aria-label', $('#reload').title);
  if (swiftId) {
    $('#mode').textContent = tr('Local · Stop');
    $('#mode').title = tr('SwiftUI subset · Restart on save · No iOS runtime');
    $('#mode').classList.add('on');
  }
}

function swiftUpdate({ id, frame, loading, error }) {
  if (state?.kind !== 'swiftui') return;
  const host = $('#swiftLive');
  if (frame) {
    if (swiftId !== id) return;
    $('#outline').hidden = true;
    benchFrame = frame;
    refreshComparison();
    window.drawSwiftLive(host, frame, (key, value) => post('swiftInput', { session: id, id: key, value }));
    window.handsets.apply(device.value, !!prefs.rotated, false);
    return;
  }
  benchFrame = undefined;
  swiftId = loading ? id : undefined;
  $('#swiftError').hidden = !error;
  $('#swiftError').textContent = error ? tr('Local run stopped') + ' · ' + error : '';
  window.clearSwiftLive(host);
  if (loading && $('#compare').hidden) navigate('preview');
  if (!$('#compare').hidden) openComparison();
  setCapture();
  renderNative(state);
}

function setCapture(frame) {
  const image = $('#capture');
  captured = frame;
  image.hidden = !frame;
  image.classList.toggle('touch', !!frame?.serial);
  if (frame) image.src = frame.image;
  else image.removeAttribute('src');
  $('#outline').hidden = !state?.outline || !!frame || !!swiftId;
  for (const el of all('#rotate,#reload,#device,#findDevice,#zoom')) el.disabled = !!frame;
  $('#mode').textContent = frame ? (frame.serial ? tr('Emulator · Stop') : tr('Screenshot · Close')) : tr('Code sketch');
  $('#mode').title = frame ? (frame.serial || tr('PNG screenshot')) : tr('Local layout sketch without native execution');
  $('#mode').classList.toggle('on', !!frame);
  swiftControls();
  fit();
}
$('#mode').onclick = () => {
  if (swiftId) return post('swiftStop');
  if (captured) return post('unmirror');
  pane('project');
  $('#limits').open = true;
  drawer(true);
  $('#limits').scrollIntoView({ block: 'nearest' });
};
function point(event) {
  const bounds = $('#capture').getBoundingClientRect();
  return [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height]
    .map(x => Math.max(0, Math.min(1, x)));
}
$('#capture').onpointerdown = e => {
  if (!captured?.serial || e.button !== 0) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  startPoint = point(e);
};
$('#capture').onpointercancel = () => { startPoint = undefined; };
$('#capture').onpointerup = e => {
  if (!startPoint || !captured?.serial) return;
  const end = point(e);
  const moved = Math.hypot(startPoint[0] - end[0], startPoint[1] - end[1]) > 0.02;
  post('gesture', moved ? [...startPoint, ...end] : startPoint);
  startPoint = undefined;
};

function draw(data) {
  window.drawOutline($('#outline'), data.outline, state.kind);
  $('#source').textContent = (data.dirty ? '●  ' : '') + data.filename;
  $('#limitations').textContent = [tr('This sketch reads supported views in a single file. App logic, network calls and native APIs do not run. Screen sizes and safe areas are approximate.'),
    ...data.outline.warnings].join(' ');
  window.handsets.apply(device.value, !!prefs.rotated, !!captured);
}

function renderNative(next) {
  const { kind, sample, loose, runtime, tools } = next;
  const stack = stacks[kind];
  const canRun = stack && !sample && !loose;
  const apple = kind === 'swiftui';
  const appleBlocked = apple && !runtime.xcode;
  const compose = kind === 'compose';
  const cmd = (key, text, cls = 'wide') => actionButton(text, 'runtime', key, cls);
  const openLink = (key, text) => actionButton(text + ' ↗', 'link', key, 'link wide');
  const btn = (key, text, cls = 'wide') => actionButton(text, key, undefined, cls);
  const openProjects = () => {
    const b = element('button', tr('Select project'), 'wide');
    b.onclick = () => navigate('projects');
    return b;
  };
  $('#sections').hidden = false;
  $('[data-pane=runtime]').hidden = !stack;
  $('#nativeInfo').hidden = $('#mode').hidden = !stack;
  $('#onboard').hidden = !sample;
  $('#showSetup').hidden = !!sample;
  $('#edit').classList.toggle('primary', !sample);
  $('#railEdit').title = sample ? tr('Create demo project') : tr('Open code');
  $('#railEdit').setAttribute('aria-label', $('#railEdit').title);
  $('#highlight').value = next.highlight;
  $('.codeExample').dataset.mode = next.highlight;
  $('#chooseScreen').hidden = !stack || sample;
  $('#attachNative').hidden = !stack || canRun;
  $('#samples').hidden = !sample;
  $('#kitHint').hidden = $('#packages').hidden = !canRun;
  $('#packages [data-action=runtime]').hidden = appleBlocked;
  $('#packages [data-action=runtime]').textContent = compose ? tr('Dependency tree') : tr('Resolve dependencies');
  $('#projectIcon').textContent = stack?.symbol || (kind === 'expo' ? 'Ex' : '</>');
  $('#webDivider').hidden = $('#webHint').hidden = !!stack;
  $('#nativeRelease').replaceChildren();
  $('#expoRelease').hidden = !!stack;
  if (!stack) return;
  $('#attachNative').onclick = () => post('attach', kind);
  for (const el of all('#samples button')) el.setAttribute('aria-pressed', el.dataset.key === kind);
  $('#path').textContent = stack.title + ' · ' + (sample ? tr('Demo') : loose ? tr('Single file') : stack.name);
  $('#edit span').textContent = sample ? tr('Create project ·') + ' ' + stack.name : tr('Open code');
  const localRun = apple && (appleBlocked || swiftId);
  $('#platformNotice').textContent = localRun ? tr('Interactive SwiftUI subset') :
    apple ? tr('Xcode detected') : runtime.emulator && runtime.adb ? tr('Android Emulator detected') : tr('Set up Android Emulator');
  $('#platformDetail').textContent = localRun ?
    tr('Run supported views, state and actions offline. Saving restarts the app. Apple’s iOS Simulator and device APIs require Xcode on a Mac.') :
    sample ? next.setup[kind].note :
    apple ? tr('Choose a scheme and simulator to run natively.') :
    tr('Start a virtual device and mirror its display here. The sketch works offline without an emulator.');
  $('#shortcuts').replaceChildren();
  if (apple) {
    $('#shortcuts').append(btn(swiftId ? 'swiftStop' : 'swiftRun', swiftId ? tr('Stop local run') : tr('Run locally'), 'accent'),
      swiftId ? btn('swiftRun', tr('Restart')) : btn('snapshot', tr('Open PNG')));
  }
  if (canRun) {
    if (!appleBlocked) $('#shortcuts').append(cmd('build', tr('Build debug')), cmd('doctor', tr('Diagnostics')));
    if (!appleBlocked) $('#shortcuts').append(cmd('run', tr('▷  Run'), 'accent'), cmd('test', tr('Tests')));
    if (!apple) $('#shortcuts').append(cmd('emulator', tr('Emulator')), btn('mirror', tr('Mirror screen')));
  }
  const requirements = $('#requirements');
  requirements.replaceChildren();
  function requirement(title, installed, onClick) {
    const b = element('button', title, 'requirement wide');
    b.append(element('span', installed ? tr('Detected') : tr('Set up'), installed ? 'found' : ''));
    b.onclick = onClick;
    requirements.append(b);
  }
  for (const key of stack.tools) {
    if (key === 'gradle' && (sample || next.hasWrapper)) {
      requirement('Gradle Wrapper', true, () => { if (canRun) post('runtime','doctor'); else navigate('projects'); });
      continue;
    }
    const tool = tools.find(t => t.key === key);
    if (tool) requirement(tool.title, tool.installed, () => post('tool', key));
  }
  if (apple) requirement('Xcode · macOS', runtime.xcode, () => post('link', 'xcode'));
  else {
    requirement(tr('Android SDK and ADB'), runtime.androidSdk && runtime.adb, () => post('link', 'android'));
    requirement('Android Emulator', runtime.emulator, () => post('link', 'android'));
  }
  const commands = $('#commands');
  commands.replaceChildren();
  if (apple) {
    commands.append(btn('swiftRun', swiftId ? tr('Restart with current code') : tr('Run locally'), 'primary wide'),
      element('p', tr('SwiftUI subset · Restart on save · No iOS runtime')));
    if (swiftId) commands.append(btn('swiftStop', tr('Stop local run')));
  }
  if (!canRun) commands.append(element('p', tr('Create or open a project to run commands.')), openProjects());
  if (canRun && !apple) {
    if (!compose || !next.hasWrapper) commands.append(cmd('bootstrap', compose ? tr('Create Gradle Wrapper') : tr('Add Android and iOS')));
    commands.append(cmd('studio', tr('Open Android Studio')), cmd('emulator', tr('Start AVD')), btn('mirror', tr('Mirror via ADB')));
  }
  if (canRun && apple && !appleBlocked) commands.append(cmd('xcode', tr('Open Xcode')), cmd('emulator', 'iOS Simulator'));
  if (canRun && !appleBlocked) {
    commands.append(cmd('devices', tr('Devices')), cmd('doctor', tr('Diagnostics')), cmd('build', tr('Build debug')),
      cmd('test', tr('Tests')), cmd('run', tr('Run'), 'primary wide'),
      cmd('packages', compose ? tr('Dependency tree') : tr('Resolve dependencies')));
  }
  if (canRun) commands.append(btn('dependencies', tr('Manage dependencies')), actionButton(tr('Start blank'), 'blankNative', kind, 'wide'));
  if (canRun && appleBlocked) commands.append(btn('workflow', tr('Prepare GitHub Actions')));
  commands.append(btn('snapshot', tr('View simulator screenshot')));
  const release = element('article', '', 'release');
  release.append(element('h2', stack.title + ' · ' + stack.target));
  if (!canRun) release.append(element('p', tr('Select a workspace project to prepare a release.')), openProjects());
  if (canRun && !appleBlocked) {
    release.append(element('p', tr('Check the app ID, icons, version and signing. Review each command before running it.')),
      cmd('build', tr('Build debug')), cmd('release', apple ? tr('Archive in Xcode') : tr('Build release')));
  }
  if (apple || kind === 'flutter') {
    release.append(element('p', tr('Installing on iPhone requires a signed iOS build. TestFlight and App Store distribution generally require a paid Apple Developer membership.')),
      openLink('appleDeploy', tr('iOS distribution')));
  }
  if (apple) {
    release.append(element('h2', tr('iOS Simulator screenshot without a local Mac')),
      element('p', tr('For the starter, use the app folder as your repository root. Add the workflow, upload the project to GitHub if you choose and run it manually from Actions. Check your macOS quota.')),
      element('p', tr('Download and extract the ios-preview artifact, then open its PNG here. The workflow prefers iPhone 16 Pro and falls back to another installed iPhone simulator.')));
    if (canRun) release.append(btn('workflow', tr('Add GitHub Actions workflow')));
    release.append(openLink('iosCloud', tr('Manual run guide')), btn('snapshot', tr('Show PNG in Studio')));
  } else release.append(openLink(compose ? 'signing' : 'flutterPublish', tr('Android signing and distribution')));
  $('#nativeRelease').append(release);
}

function render(next) {
  const previous = state;
  if (previous?.language !== next.language) localize(next.language);
  state = next;
  if (!previous && next.appearance) {
    Object.assign(prefs, next.appearance);
    appearance();
  }
  const switched = !previous || previous.kind !== next.kind || previous.label !== next.label || previous.name !== next.name;
  if (switched || previous.device !== next.device) {
    if (previous && previous.device !== next.device) delete prefs.manualDevice;
    const fallback = next.kind === 'compose' ? 'Galaxy S23' : 'iPhone 16 Pro';
    const preferred = prefs.manualDevice || next.device || fallback;
    device.value = Object.hasOwn(devices, preferred) ? preferred : fallback;
    device.onchange();
    pane('project');
    if (switched) {
      benchFrame = undefined;
      swiftId = undefined;
      window.clearSwiftLive($('#swiftLive'));
      $('#swiftError').hidden = true;
      setCapture();
    }
  }
  const { kind, name, url, label, share, tools, projects } = state;
  const native = !!stacks[kind];
  const demo = kind === 'demo';
  const web = demo || kind === 'web';
  const expo = kind === 'expo';
  $('#name').textContent = name;
  $('#path').textContent = $('#path').title = label;
  $('#edit span').textContent = demo ? tr('Make an editable copy') : tr('Open code');
  $('#phonePanel').hidden = !web || (share && share.kind !== 'web');
  $('#expoPanel').hidden = !expo;
  $('#devPanel').hidden = web || native;
  $('#inactive').hidden = Boolean(share);
  $('#sharing').hidden = !share;
  $('#address').textContent = share?.url || '';
  if (share) $('#qr').src = share.qr;
  else $('#qr').removeAttribute('src');
  $('#network').textContent = share ? tr('On network') : tr('Local');
  $('#network').classList.toggle('on', Boolean(share));
  $('#drawer').classList.toggle('accent', Boolean(share));
  $('#releaseTitle').textContent = tr('Selected project ·') + ' ' + name;
  $('#staticRelease').hidden = !web;
  $('#localRelease').hidden = kind !== 'local';
  $('#chooseExpo').hidden = expo;
  $('#eas').hidden = !expo;
  $('#sizer').hidden = !url && !native;
  $('#waiting').hidden = Boolean(url) || native;
  app.hidden = !url;
  $('#outline').hidden = !native || !!captured || !!swiftId;
  $('#reload').disabled = !!captured || (!url && !native);
  $('[data-action="browser"]').hidden = native;
  $('[data-action="browser"]').disabled = !url;
  if (url && previous?.url !== url) app.src = url;
  if (!url) app.removeAttribute('src');
  if (!url && !native) {
    const message = $('#waiting');
    const webButton = actionButton(tr('Start Expo Web'), 'expo', 'web', 'primary');
    if (!tools.find(t => t.key === 'node')?.installed) {
      webButton.textContent = tr('Add Node.js');
      webButton.onclick = () => navigate('tools');
    }
    message.replaceChildren(element('strong', tr('Expo Web preview')),
      element('p', tr('Start the web app and enter the URL from your terminal. Use Expo Go for the native preview.')),
      webButton,
      actionButton(tr('Enter address'), 'address'));
  }
  if (switched || !selectedPlan) selectedPlan = Object.hasOwn(setupStacks, kind) ? kind : 'expo';
  if (!$('#setup').hidden) showPlan(selectedPlan, next);
  renderNative(next);
  swiftControls();
  if (!switched && previous.language !== next.language) setCapture(captured);
  if (native) draw(next);
  renderProduction(next);
  renderDelivery(next, switched);
  $('#scopeRow').hidden = next.kind !== 'swiftui' || next.sample || next.loose;
  $('#scopeOnly').checked = next.focusedSources;
  if (!$('#compare').hidden && !next.tab) openComparison();
  renderBench();
  renderProjects(projects);
  renderTools(tools);
  if (next.tab) navigate(next.tab);
  workspaceLayout();
  if (share?.kind === 'web' && !previous?.share && !$('#preview').hidden) drawer(true);
  fit();
}

window.addEventListener('message', event => {
  // VS Code can hide window.parent. Bind state to this panel instead of relying
  // on a particular parent window or accepting messages from embedded projects.
  const data = event.data;
  if (event.source === app.contentWindow || data?.channel !== document.documentElement.dataset.channel) return;
  if (data.type === 'state') render(data);
  if (data.type === 'bench') renderBench(data.report);
  if (data.type === 'swift') swiftUpdate(data);
  if (data.type === 'device' && !captured && Object.hasOwn(devices, data.key)) {
    device.value = data.key;
    device.dispatchEvent(new Event('change'));
  }
  if (data.type === 'layout' && state?.outline) {
    Object.assign(state, { outline: data.outline, filename: data.filename, dirty: data.dirty });
    draw(data);
    refreshComparison();
  }
  if (data.type === 'frame') {
    if (data.frame && !captured) navigate('preview');
    setCapture(data.frame);
  }
});
benchInit();
$('#scopeOnly').onchange = e => post('focusedSources', e.target.checked);
post('ready');

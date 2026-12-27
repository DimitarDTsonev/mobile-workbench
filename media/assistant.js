'use strict';

// The extension host validates IDs, creates the commands, and asks for approval.
// The webview never contributes command lines or executable paths.
const checked = new Map();
const setupStacks = { swiftui: 'SwiftUI', compose: 'Jetpack Compose', flutter: 'Flutter', expo: 'Expo' };
let selectedPlan;

function showPlan(kind, data) {
  const plan = data.setup?.[kind];
  if (!plan) return;
  selectedPlan = kind;
  const { items, paths } = plan;
  const os = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[data.host] || data.host;
  const source = kind === data.kind && !data.sample && !data.loose;
  const isApple = kind === 'swiftui';
  const unavailable = isApple && !data.runtime.xcode;
  const cliOnly = isApple && data.host !== 'darwin';
  $('[data-preset=minimal]').textContent = cliOnly ? tr('Swift CLI tools') : tr('Build only');
  const busy = data.installing;
  const invoke = key => post('setup', { kind, ...key });
  const button = (label, fn, cls) => {
    const b = element('button', label, cls);
    b.onclick = fn;
    return b;
  };
  $('#hostSystem').textContent = os + '  /  ' + tr('Environment setup');
  $('#setupTabs').replaceChildren(...Object.entries(setupStacks).map(([id,title]) => {
    const option = button(title, () => showPlan(id, state), kind === id ? 'accent' : '');
    option.setAttribute('aria-pressed', id === kind);
    return option;
  }));
  $('#planBadge').textContent = stacks[kind]?.symbol || 'Ex';
  $('#planTitle').textContent = setupStacks[kind] + '  ·  ' + (stacks[kind]?.target || 'iOS + Android');
  $('#planNote').textContent = plan.note;
  renderHealth(plan, data, invoke);
  const list = $('#checklist');
  list.replaceChildren();
  const inputs = [];
  const selectedIds = () => inputs.filter(el => el.checked).map(el => el.value);
  const review = $('#review');
  function summary() {
    const count = selectedIds().length;
    $('#summary').textContent = busy ? tr('Setup running in Terminal') :
      count + ' ' + tr('selected') + '  ·  ' + items.filter(item => item.ready).length + ' ' + tr('detected');
    review.disabled = !count || busy;
    for (const b of all('[data-preset]')) b.setAttribute('aria-pressed', b.dataset.preset === checked.get(kind)?.preset);
  }
  function change(preset) {
    checked.set(kind, { preset, ids: new Set(selectedIds()) });
    summary();
  }
  const byGroup = new Map();
  for (const item of items) {
    if (!byGroup.has(item.group)) {
      const group = element('div', '', 'component-list');
      byGroup.set(item.group, group);
      list.append(element('h2', item.group), group);
    }
    const row = element('div', '', 'component');
    const label = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.value = item.id;
    input.disabled = busy || item.ready;
    input.checked = !item.ready && (checked.get(kind)?.ids.has(item.id) ?? item.recommended);
    input.onchange = () => change('custom');
    inputs.push(input);
    const info = element('span');
    const title = element('strong', item.title);
    if (item.ready) title.append(element('span', '✓ ' + tr('Detected'), 'badge on'));
    info.append(title, element('small', item.detail));
    label.append(input, info);
    const action = button(item.action, () => invoke({ ids: [item.id] }));
    action.disabled = busy;
    row.append(label, action);
    byGroup.get(item.group).append(row);
  }
  function preset(name) {
    for (const [index,input] of inputs.entries()) {
      const item = items[index];
      const optional = ['kotlin','flutter','swift','expo','lint','emulator','image','avd','adb'];
      input.checked = name === 'minimal' && cliOnly
        ? !item.ready && ['cpp','swiftSDK'].includes(item.id)
        : name !== 'none' && item.recommended && (name !== 'minimal' || !optional.includes(item.id));
    }
    change(name);
  }
  for (const b of all('[data-preset]')) b.onclick = () => preset(b.dataset.preset);
  const mode = checked.get(kind)?.preset;
  if (!mode || mode === 'recommended' || mode === 'minimal') preset(mode || 'recommended');
  else summary();
  review.onclick = () => invoke({ ids: selectedIds() });
  $('#pathCard').hidden = !paths.length;
  $('#sdkPaths').replaceChildren(...paths.map(entry => {
    const b = button('', () => invoke({ path: entry.id }), 'wide sdk-path');
    b.disabled = busy;
    b.append(element('strong', entry.title + '  ›'), element('small', entry.value));
    return b;
  }));
  const next = $('#planActions');
  const step = (text, action, key, cls = '') => next.append(actionButton(tr(text), action, key, cls + ' wide'));
  const note = text => next.append(element('p', tr(text)));
  next.replaceChildren();
  if (kind === 'expo') {
    if (data.runtime.node) step('Create with Expo CLI', 'new', kind, 'accent');
    else note('Set up Node.js, restart VS Code and refresh before creating an Expo app.');
    step('Open Expo', 'attach', kind);
    if (source && data.runtime.node) step('Start', 'expo', 'go');
    return;
  }
  if (cliOnly && data.kind === 'swiftui') step('Run locally', 'swiftRun', undefined, 'accent');
  if (cliOnly) note('Swift CLI tools let you check the Focus timer in the terminal. The iPhone app still needs Xcode.');
  if (!source) {
    note('Try the demo, then save an editable copy to build it.');
    step('Explore demo', 'sample', kind);
    step('Create demo project', 'new', kind, 'accent');
    step('Open project', 'attach', kind);
  } else {
    next.append(element('strong', data.name));
    if (unavailable) {
      note('SwiftUI subset · Restart on save · No iOS runtime');
      if (data.host !== 'darwin') step('Prepare GitHub Actions', 'workflow');
    } else {
      if (kind === 'flutter') step('Add Android and iOS', 'runtime', 'bootstrap');
      step('Build debug', 'runtime', 'build', 'accent');
      if (!isApple) step('Start AVD', 'runtime', 'emulator');
      step('Run', 'runtime', 'run');
      if (!isApple) step('Mirror screen', 'mirror');
    }
    note('Choose a library starter kit or pick individual packages for the active project.');
    step('Manage dependencies', 'dependencies');
  }
  next.append(element('hr'));
  note('Keep the demo and start a separate app with a single screen.');
  step('Start blank', 'blankNative', kind);
}

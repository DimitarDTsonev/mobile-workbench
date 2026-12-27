'use strict';
const { t } = require('./i18n');
const { compile, readCall, layoutStyle, condition, unsupported } = require('./swift-program');
const { scopeFor, binding, statements } = require('./swift-actions');

const containers = new Map([
  ['VStack', 'column'], ['LazyVStack', 'column'], ['Group', 'column'], ['Section', 'column'],
  ['NavigationStack', 'column'], ['NavigationView', 'column'], ['List', 'scroll'], ['Form', 'scroll'],
  ['ScrollView', 'scroll'], ['HStack', 'row'], ['LazyHStack', 'row'], ['ZStack', 'stack']
]);
const styleModifiers = new Set(('font fontWeight bold italic tracking kerning monospacedDigit minimumScaleFactor ' +
  'foregroundColor foregroundStyle background tint padding clipShape cornerRadius frame preferredColorScheme ' +
  'multilineTextAlignment textFieldStyle listStyle toggleStyle controlSize accessibilityValue accessibilityLabel ' +
  'accessibilityIdentifier shadow animation transition ignoresSafeArea fixedSize').split(' '));

function node(type, props) {
  return { type, style: {}, children: [], ...props };
}

function liveSwift(sources, output, failure, clock = { setTimeout, clearTimeout }) {
  const { root, views } = compile(sources);
  const stack = [];
  const tasks = new Map();
  const states = new Map();
  const actions = new Map();
  let activeTasks, visible, budget, lastFrame, stopped = false, rowId = 0;
  let windowStart = 0, taskCount = 0;

  function labelText(value, token) {
    if (Array.isArray(value)) unsupported(token, 'Array');
    return String(value ?? '');
  }

  function tick() {
    if (--budget < 0) throw Error(t('Local execution limit reached. Check loops and view depth.',
      'Достигнат е лимитът за локално изпълнение. Провери циклите и вложените изгледи.'));
  }

  function stop() {
    stopped = true;
    for (const task of tasks.values()) clock.clearTimeout(task.timer);
    tasks.clear();
    actions.clear();
    states.clear();
    stack.length = 0;
  }

  function execute(work) {
    if (stopped) return;
    try {
      budget = 2048;
      work();
      render();
    } catch (error) {
      stop();
      failure(error);
    }
  }

  function schedule(path, id, block, scope) {
    activeTasks.add(path);
    const previous = tasks.get(path);
    if (previous && Object.is(previous.id, id)) return;
    if (previous) clock.clearTimeout(previous.timer);
    if (!block || typeof id === 'object' || activeTasks.size > 32) unsupported(block?.[0], '.task');
    // A task which changes its own id on every render must not spin forever.
    if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); taskCount = 0; }
    if (++taskCount > 128) unsupported(block[0], '.task(id:)');
    const task = { id, iterator: statements(block, scope, tick) };
    tasks.set(path, task);
    function advance() {
      if (tasks.get(path) !== task) return;
      execute(() => {
        const next = task.iterator.next();
        if (!next.done) task.timer = clock.setTimeout(advance, next.value);
      });
    }
    task.timer = clock.setTimeout(advance, 0);
  }

  function disable(item) {
    if (item.action) {
      item.disabled = true;
      actions.delete(item.action);
    }
    item.children.forEach(disable);
  }

  function component(def, args, parent, path, depth) {
    const properties = new Map();
    const bindings = new Map();
    const params = def.fields.filter(f => f.wrapper !== 'State' && !f.getter);
    for (const [i, arg] of args.entries()) {
      const fieldName = def.init ? def.init[i] : arg.label;
      const field = fieldName ? params.find(f => f.name === fieldName) : params[i];
      if (!field) unsupported(arg.tokens[0], def.name);
      if (field.wrapper === 'Binding') bindings.set(field.name, binding(parent, arg.tokens));
      else properties.set(field.name, parent.read(arg.tokens));
    }
    if (!states.has(path)) states.set(path, new Map());
    visible.add(path);
    try {
      const scope = scopeFor(def, states.get(path), properties, bindings);
      return build(def.body, scope, path, depth + 1);
    } catch (error) {
      if (!error.inView) {
        error.message = def.filename + ' · ' + def.name + ' · ' + error.message;
        error.inView = true;
      }
      throw error;
    }
  }

  function build(tokens, scope, parent, depth) {
    if (depth > 48) unsupported(tokens[0], t('view depth', 'дълбочина на изгледите'));
    const result = [];
    for (let i = 0; i < tokens.length;) {
      tick();
      const path = parent + '.' + i;
      const token = tokens[i];
      if (token.value === ';' || token.value === 'return') { ++i; continue; }
      if (token.value === 'if') {
        const { test, yes, no, end } = condition(tokens, i);
        const show = scope.read(test);
        const branch = show ? yes : no;
        if (branch) result.push(...build(branch, scope, path + (show ? 'y' : 'n'), depth + 1));
        i = end;
        continue;
      }
      const view = readCall(tokens, i);
      const { name, args, named, block, label, modifiers } = view;
      i = view.end;
      const first = args[0]?.tokens;
      const text = () => labelText(scope.read(first), token);
      const children = (items = block) => {
        if (!items) unsupported(token);
        return build(items, scope, path, depth + 1);
      };
      const event = callback => { actions.set(path, callback); return path; };
      const action = items => {
        if (items?.length === 1 && items[0].value === '{') items = items[0].items;
        if (!items) unsupported(token);
        return event(() => {
          if (!statements(items, scope, tick).next().done) unsupported(token, 'await');
        });
      };
      let item;
      if (views.has(name) || name === 'WindowGroup') {
        const nodes = name === 'WindowGroup' ? children() : component(views.get(name), args, scope, path, depth);
        if (!modifiers.length) { result.push(...nodes); continue; }
        item = nodes.length === 1 ? nodes[0] : node('column', { children: nodes });
      } else if (name === 'ForEach' || (name === 'List' && first)) {
        const values = scope.read(first);
        if (!Array.isArray(values) || values.length > 256 || !block) unsupported(token);
        const explicit = block[1]?.value === 'in';
        const variable = explicit ? block[0].value : '$0';
        const content = explicit ? block.slice(2) : block;
        const identity = named('id');
        if (identity && identity.map(p => p.value).join('') !== '\\.self') unsupported(token, name + ' id');
        const old = states.get(path);
        const keys = new Map();
        const rows = [];
        for (const [j, value] of values.entries()) {
          tick();
          if (identity && keys.has(value)) unsupported(token, name + ' · duplicate id');
          const key = identity ? old?.get(value) ?? ++rowId : j;
          if (identity) keys.set(value, key);
          rows.push(...build(content, scope.child(variable, value), path + 'r' + key, depth + 1));
        }
        if (identity) { states.set(path, keys); visible.add(path); }
        if (name === 'ForEach' && !modifiers.length) { result.push(...rows); continue; }
        item = node(name === 'List' ? 'scroll' : 'column', { children: rows });
      } else if (containers.has(name)) {
        item = node(containers.get(name), { children: children() });
        if (name === 'Section' && first) item.children.unshift(node('text', { text: text(), style: { weight: 600 } }));
      } else if (name === 'Text' || name === 'Label') {
        item = node('text', { text: text() });
      } else if (name === 'Spacer') {
        item = node('spacer', { style: { grow: true } });
      } else if (name === 'Divider') {
        item = node('divider');
      } else if (name === 'Image') {
        if (!named('systemName')) unsupported(token, 'Image');
        const symbol = labelText(scope.read(named('systemName')), token);
        item = ['circle', 'checkmark.circle', 'checkmark.circle.fill'].includes(symbol)
          ? node('checkbox', { checked: symbol !== 'circle' }) : node('image', { symbol });
      } else if (name === 'Button') {
        const callback = named('action');
        const content = label || (callback && !args.some(a => !a.label) ? block : null);
        const handler = callback?.length === 1 && scope.def.methods.has(callback[0].value)
          ? scope.def.methods.get(callback[0].value).block : callback || block;
        item = node('button', { action: action(handler), children: content ? children(content) : [node('text', { text: text() })] });
      } else if (name === 'NavigationLink') {
        const destination = named('destination') || block;
        const content = label || (args[0]?.label === 'destination' ? block : null);
        if (!destination) unsupported(token);
        item = node('button', {
          children: content ? children(content) : [node('text', { text: text() })],
          action: event(() => {
            if (stack.length >= 16) unsupported(token, 'NavigationStack');
            stack.push({ destination, scope, parent: visible });
          })
        });
      } else if (['TextField', 'SecureField', 'Slider', 'Toggle'].includes(name)) {
        const type = { TextField: 'field', SecureField: 'secureField', Slider: 'slider', Toggle: 'toggle' }[name];
        const cell = binding(scope, named('text') || named('isOn') || named('value'));
        item = node(type, { text: args[0]?.label ? '' : text() });
        if (type === 'slider') {
          const range = named('in');
          if (range) {
            const sep = range.findIndex(p => p.value === '...');
            if (sep < 1) unsupported(token, 'Slider');
            item.min = scope.read(range.slice(0, sep));
            item.max = scope.read(range.slice(sep + 1));
          } else { item.min = 0; item.max = 1; }
          item.step = named('step') ? scope.read(named('step')) : (item.max - item.min) / 100;
          if (![item.min, item.max, item.step, cell.value].every(Number.isFinite) || item.max <= item.min || item.step <= 0) unsupported(token);
        } else if (typeof cell.value !== (type === 'toggle' ? 'boolean' : 'string')) unsupported(token);
        if (type === 'toggle') {
          item.checked = cell.value;
          if (block) item.children = children();
        }
        else item.value = cell.value;
        item.action = event(value => {
          if (typeof value !== typeof cell.value) return;
          if (type === 'slider' && (!Number.isFinite(value) || value < item.min || value > item.max)) return;
          if (typeof value !== 'string' || value.length <= 4096) cell.value = value;
        });
      } else if (name === 'ProgressView') {
        const value = named('value') ? scope.read(named('value')) : undefined;
        const max = named('total') ? scope.read(named('total')) : 1;
        if ((value !== undefined && !Number.isFinite(value)) || !Number.isFinite(max) || max <= 0) unsupported(token, name);
        const description = first && !args[0].label ? text() : '';
        item = node('progress', { text: description, value: value === undefined ? undefined : Math.max(0, Math.min(value, max)), max });
      } else if (name === 'LabeledContent') {
        const value = named('value');
        const detail = value ? [node('text', { text: labelText(scope.read(value), token) })] : children();
        item = node('row', { children: [node('text', { text: text() }), node('spacer', { style: { grow: true } }), ...detail] });
      } else if (name === 'DisclosureGroup') {
        const bindingTokens = named('isExpanded');
        const key = path + ':open';
        if (!bindingTokens) {
          visible.add(key);
          if (!states.has(key)) states.set(key, { value: false });
        }
        const cell = bindingTokens ? binding(scope, bindingTokens) : states.get(key);
        if (!block || typeof cell.value !== 'boolean') unsupported(token, name);
        const toggle = node('button', { plain: true, expanded: cell.value,
          text: (cell.value ? '⌄  ' : '›  ') + text(), action: event(() => { cell.value = !cell.value; }) });
        item = node('column', { children: [toggle, ...(cell.value ? children() : [])] });
      } else if (name === 'Stepper') {
        const cell = binding(scope, named('value'));
        const range = named('in');
        const sep = range?.findIndex(part => part.value === '...');
        if (range && sep < 1) unsupported(token, name);
        const min = range ? scope.read(range.slice(0, sep)) : -Number.MAX_SAFE_INTEGER;
        const max = range ? scope.read(range.slice(sep + 1)) : Number.MAX_SAFE_INTEGER;
        const step = named('step') ? scope.read(named('step')) : 1;
        if (![min, max, step, cell.value].every(Number.isFinite) || step <= 0 || min > max) unsupported(token, name);
        const buttons = [-1, 1].map(direction => {
          const key = path + ':' + direction;
          const next = Number((cell.value + direction * step).toPrecision(15));
          const enabled = next >= min && next <= max && Number.isFinite(next) && next !== cell.value;
          if (enabled) actions.set(key, () => { cell.value = next; });
          return node('button', { text: direction < 0 ? '−' : '+', disabled: !enabled, action: enabled ? key : undefined,
            accessibility: direction < 0 ? t('Decrease', 'Намали') : t('Increase', 'Увеличи') });
        });
        item = node('row', { children: [node('text', { text: text() }), node('spacer', { style: { grow: true } }), ...buttons] });
      } else if (name === 'EmptyView') continue;
      else unsupported(token);

      Object.assign(item.style, layoutStyle(view));
      let title;
      for (const [j, mod] of modifiers.entries()) {
        const value = () => scope.read(mod.args[0]?.tokens);
        switch (mod.name) {
          case 'accessibilityLabel': item.accessibility = labelText(value(), token); break;
          case 'buttonStyle': item.plain = mod.args[0]?.tokens.at(-1)?.value === 'plain'; break;
          case 'strikethrough': item.style.strike = !mod.args.length || Boolean(value()); break;
          case 'opacity': item.style.opacity = Number(value()); break;
          case 'lineLimit': item.style.lineLimit = Number(value()); break;
          case 'disabled': item.disabled = Boolean(value()); break;
          case 'onTapGesture': item.action = action(mod.block); break;
          case 'navigationTitle': title = labelText(value(), token); break;
          case 'task':
          case 'onAppear':
            schedule(path + ':' + j, mod.named('id') ? scope.read(mod.named('id')) : true, mod.block, scope);
            break;
          default:
            if (!styleModifiers.has(mod.name)) unsupported(mod.token, '.' + mod.name);
        }
      }
      if (item.disabled) disable(item);
      if (title) result.push(node('text', { text: title, style: { padding: [12,16,12,16], weight: 700, size: 30 } }));
      result.push(item);
    }
    return result;
  }

  function render() {
    visible = new Set();
    activeTasks = new Set();
    actions.clear();
    const page = stack.at(-1);
    const nodes = page ? [
      node('back', { text: t('Back', 'Назад'), action: 'back' }),
      ...build(page.destination, page.scope, 'nav' + stack.length, 0)
    ] : component(root, [], null, 'root', 0);
    if (page) actions.set('back', () => stack.pop());
    for (const [key, task] of tasks) {
      if (!activeTasks.has(key)) {
        clock.clearTimeout(task.timer);
        tasks.delete(key);
      }
    }
    for (const path of states.keys()) {
      if (!visible.has(path) && !stack.some(p => p.parent.has(path))) states.delete(path);
    }
    // A task can hit a guard or suspend without changing anything visible.
    // Keep the new callbacks but avoid sending an identical DOM update.
    const snapshot = JSON.stringify(nodes);
    if (snapshot.length > 512 * 1024) throw Error(t('Local screen too large.', 'Екранът е прекалено голям.'));
    if (snapshot === lastFrame) return;
    lastFrame = snapshot;
    output({ nodes });
  }

  return {
    start: () => execute(() => {}),
    input(id, value) {
      const action = actions.get(id);
      if (action) execute(() => action(value));
    },
    stop
  };
}

module.exports = { liveSwift };

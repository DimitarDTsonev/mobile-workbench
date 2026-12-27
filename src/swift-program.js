'use strict';
const { t } = require('./i18n');
const { lex, argumentsOf } = require('./swift-values');
const { styleFor } = require('./outline');

function unsupported(token, name = token?.value) {
  throw Error(t('Unsupported in local mode', 'Не се поддържа в локален режим') +
    ' · ' + String(name || '?').slice(0, 80) + (token?.line ? t(' at line ', ' на ред ') + token.line : ''));
}

function endOfLine(tokens, start) {
  let i = start;
  while (tokens[i] && tokens[i].value !== ';' && tokens[i].line === tokens[start].line) ++i;
  return i;
}

function condition(tokens, index) {
  let i = index + 1;
  while (tokens[i] && tokens[i].value !== '{') ++i;
  if (!tokens[i]) unsupported(tokens[index]);
  const guard = tokens[index].value === 'guard';
  if (guard && tokens[i - 1].value !== 'else') unsupported(tokens[index]);
  const test = tokens.slice(index + 1, guard ? i - 1 : i);
  const yes = tokens[i++].items;
  if (tokens[i]?.value !== 'else') return { test, yes, end: i };
  if (tokens[i + 1]?.value !== '{') unsupported(tokens[i + 1], 'else');
  return { test, yes, no: tokens[i + 1].items, end: i + 2 };
}

function readCall(tokens, start) {
  let i = start;
  function call() {
    const token = tokens[i++];
    if (!token || token.items) unsupported(token);
    const params = tokens[i]?.value === '(' ? tokens[i++].items : [];
    const args = argumentsOf(params);
    const block = tokens[i]?.value === '{' ? tokens[i++].items : undefined;
    const named = key => args.find(a => a.label === key)?.tokens;
    return { token, name: token.value, args, block, named };
  }
  const view = call();
  if (tokens[i]?.value === 'label' && tokens[i + 1]?.value === ':' && tokens[i + 2]?.value === '{') {
    view.label = tokens[i + 2].items;
    i += 3;
  }
  view.modifiers = [];
  while (tokens[i]?.value === '.') {
    const dot = i++;
    const mod = call();
    // Exclude the action closure from the static style parser.
    mod.tokens = tokens.slice(dot, mod.block ? i - 1 : i);
    view.modifiers.push(mod);
  }
  view.end = i;
  return view;
}

// Share the sketch's literal style rules. Quoted labels and executable blocks
// cannot introduce CSS, and are deliberately absent from the style inputs.
function layoutStyle(view) {
  const convert = items => items.map(token => token.items
    ? { open: token.value, items: convert(token.items) }
    : token.value.startsWith('"') ? '_' : token.value);
  const args = view.args.filter(a => ['alignment', 'spacing'].includes(a.label))
    .map(a => ({ key: a.label, value: convert(a.tokens) }));
  return styleFor(view.name, args, convert(view.modifiers.flatMap(m => m.tokens)), new Map());
}

// Support the common positional view initializer used by Focus. Check every
// assignment so an initializer with business logic cannot silently be skipped.
function initializer(params, block, token) {
  const names = new Map();
  for (let i = 0; i < block.length;) {
    if (block[i].value === ';') { ++i; continue; }
    if (block[i].value === 'self' && block[i + 1]?.value === '.') i += 2;
    const field = block[i++]?.value;
    if (block[i++]?.value !== '=' || !block[i]) unsupported(token, 'init');
    names.set(block[i++].value, field);
  }
  const mapping = argumentsOf(params).map(arg => {
    const local = arg.label || arg.tokens[arg.tokens.findIndex(p => p.value === ':') - 1]?.value;
    const field = names.get(local);
    if (!field) unsupported(token, 'init');
    return field;
  });
  if (names.size !== mapping.length) unsupported(token, 'init');
  return mapping;
}

function definition(name, tokens, filename) {
  const fields = [];
  const methods = new Map();
  let body, wrapper, init;
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i++];
    if (token.value === '@') {
      wrapper = tokens[i++]?.value;
      continue;
    }
    if (token.value === 'init') {
      if (init || tokens[i]?.value !== '(' || tokens[i + 1]?.value !== '{') unsupported(token, 'init');
      init = initializer(tokens[i++].items, tokens[i++].items, token);
      continue;
    }
    if (token.value === 'func') {
      const method = tokens[i++];
      if (tokens[i]?.value !== '(' || tokens[i + 1]?.value !== '{') unsupported(method);
      methods.set(method.value, { params: argumentsOf(tokens[i++].items), block: tokens[i++].items });
      continue;
    }
    if (!['var', 'let'].includes(token.value)) continue;
    const prop = tokens[i++]?.value;
    if (tokens[i]?.value === ':') {
      ++i;
      while (i < tokens.length && !['=', '{', ';', '@', 'var', 'let', 'private', 'func', 'init'].includes(tokens[i].value)) ++i;
    }
    const field = { name: prop, wrapper };
    wrapper = undefined;
    if (tokens[i]?.value === '{') {
      const value = tokens[i++].items;
      if (prop === 'body') { body = value; continue; }
      field.getter = value[0]?.value === 'return' ? value.slice(1) : value;
    } else if (tokens[i]?.value === '=') {
      ++i;
      const end = endOfLine(tokens, i);
      field.initial = tokens.slice(i, end);
      i = end;
    }
    fields.push(field);
  }
  return { name, fields, body, methods, filename, init };
}

function compile(sources) {
  const views = new Map();
  const focusRoot = sources.find(item => item.entry && item.focusRoot)?.focusRoot;
  let root, entry;
  for (const { source, filename, focusedTypes } of sources) {
    try {
      const tokens = lex(source);
      const selected = focusRoot && Array.isArray(focusedTypes) ? new Set(focusedTypes) : undefined;
      for (let i = 0; i < tokens.length; ++i) {
        if (tokens[i].value !== 'struct' || tokens[i + 2]?.value !== ':') continue;
        const kind = tokens[i + 3]?.value;
        if (kind !== 'View' && kind !== 'App') continue;
        const name = tokens[i + 1].value;
        if (selected && !selected.has(name)) continue;
        let j = i + 4;
        while (tokens[j] && tokens[j].value !== '{') ++j;
        if (!tokens[j]) unsupported(tokens[i], name);
        const def = definition(name, tokens[j].items, filename);
        if (!def.body) unsupported(tokens[i], name + '.body');
        if (kind === 'App') {
          if (root) unsupported(tokens[i], 'App × 2');
          root = def;
        } else {
          if (views.has(name)) unsupported(tokens[i], name + ' × 2');
          views.set(name, def);
          entry ||= def;
        }
        i = j;
      }
    } catch (error) { throw Error(filename + ' · ' + error.message); }
  }
  if (focusRoot) root = root?.name === focusRoot ? root : views.get(focusRoot);
  else root ||= views.get('ContentView') || entry;
  if (!root) throw Error(t('Open a Swift file containing a View with a body.', 'Отвори Swift файл със структура View и свойство body.'));
  return { root, views };
}

module.exports = { compile, readCall, layoutStyle, condition, endOfLine, unsupported };

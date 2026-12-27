'use strict';
const { t } = require('./i18n');
const { evaluate, argumentsOf } = require('./swift-values');
const { condition, endOfLine, unsupported } = require('./swift-program');

function scopeFor(def, state, properties, bindings, locals = new Map()) {
  const values = new Map(properties);
  const scope = {
    def, bindings, values, locals,
    read(tokens) {
      return evaluate(tokens, (name, explicitSelf) => {
        if (!explicitSelf && locals.has(name)) return locals.get(name);
        if (scope.bindings.has(name)) return scope.bindings.get(name).value;
        const value = scope.values.get(name);
        if (typeof value !== 'function') return value;
        if (computing.has(name)) unsupported(tokens[0], name);
        computing.add(name);
        try { return value(); } finally { computing.delete(name); }
      });
    },
    child(name, value) {
      const nested = scopeFor(def, null, this.values, this.bindings, new Map(locals));
      if (name) nested.locals.set(name, value);
      return nested;
    }
  };
  const computing = new Set();
  if (!state) return scope;
  for (const field of def.fields) {
    const { name, wrapper, initial, getter } = field;
    if (wrapper === 'State') {
      if (!state.has(name)) state.set(name, { value: initial ? scope.read(initial) : null });
      bindings.set(name, state.get(name));
    } else if (wrapper === 'Binding') {
      if (!bindings.has(name)) unsupported(null, '$' + name);
    } else if (wrapper) unsupported(null, '@' + wrapper);
    else if (getter) values.set(name, () => scope.read(getter));
    else if (initial && !values.has(name)) values.set(name, scope.read(initial));
  }
  return scope;
}

function binding(scope, tokens) {
  const name = tokens?.[0]?.value;
  const cell = tokens?.length === 1 && name.startsWith('$') && scope.bindings.get(name.slice(1));
  if (!cell) unsupported(tokens?.[0], name || '@Binding');
  return cell;
}

function delay(args, scope) {
  if (args.length !== 1) unsupported(args[0]?.tokens[0], 'Task.sleep');
  const { label, tokens } = args[0];
  let ms;
  if (label === 'nanoseconds') ms = scope.read(tokens) / 1000000;
  else if (label === 'for' && tokens.length === 3 && tokens[0].value === '.' && tokens[2].value === '(') {
    const unit = tokens[1].value;
    ms = scope.read(tokens[2].items) * (unit === 'seconds' ? 1000 : unit === 'milliseconds' ? 1 : NaN);
  }
  if (!Number.isFinite(ms) || ms < 16 || ms > 86400000) unsupported(tokens[0], 'Task.sleep (16 ms – 24 h)');
  return Math.round(ms);
}

// A task suspends only at a recognized sleep. The owner cancels the generator
// when a view disappears or the task id changes, even during a sleep.
function* statements(tokens, scope, tick, depth = 0) {
  if (depth > 32) throw Error(t('Actions nested too deeply.', 'Прекалено много вложени действия.'));
  const run = (block, local = scope) => statements(block, local, tick, depth + 1);
  for (let i = 0; i < tokens.length;) {
    tick();
    const token = tokens[i++];
    const key = token.value;
    if (key === ';') continue;
    if (key === 'return') return true;
    if (key === 'guard' || key === 'if' || key === 'while') {
      const { test, yes, no, end } = condition(tokens, i - 1);
      if (key === 'while') {
        while (scope.read(test)) {
          tick();
          if (yield* run(yes)) return true;
        }
      } else {
        const branch = Boolean(scope.read(test)) !== (key === 'guard') ? yes : no;
        if (branch && (yield* run(branch))) return true;
      }
      i = end;
      continue;
    }
    if (key === 'do' && tokens[i]?.value === '{') {
      if (yield* run(tokens[i++].items)) return true;
      if (tokens[i]?.value === 'catch') {
        const block = tokens[i + 1];
        if (block?.value !== '{' || block.items.length > 1 || block.items[0]?.value !== 'return') unsupported(tokens[i]);
        i += 2;
      }
      continue;
    }
    if (key === 'try') {
      if (tokens[i]?.value === '?') ++i;
      if (tokens[i]?.value !== 'await') unsupported(token);
      continue;
    }
    if (key === 'await' && tokens.slice(i, i + 4).map(x => x.value).join('') === 'Task.sleep(') {
      yield delay(argumentsOf(tokens[i + 3].items), scope);
      i += 4;
      continue;
    }
    if (key === 'self' && tokens[i]?.value === '.') { ++i; continue; }
    if (key === 'withAnimation' && tokens[i]?.value === '{') {
      yield* run(tokens[i++].items);
      continue;
    }
    if (key === 'let' && tokens[i + 1]?.value === '=') {
      const name = tokens[i].value;
      i += 2;
      const end = endOfLine(tokens, i);
      scope = scope.child(name, scope.read(tokens.slice(i, end)));
      i = end;
      continue;
    }
    if (tokens[i]?.value === '(' && scope.def.methods.has(key)) {
      const method = scope.def.methods.get(key);
      const args = argumentsOf(tokens[i++].items);
      if (args.length !== method.params.length) unsupported(token);
      const local = scope.child();
      method.params.forEach((param, j) => {
        const name = param.label || param.tokens[param.tokens.findIndex(p => p.value === ':') - 1]?.value;
        if (!name) unsupported(token);
        local.locals.set(name, scope.read(args[j].tokens));
      });
      yield* run(method.block, local);
      continue;
    }
    const cell = scope.bindings.get(key);
    if (!cell) unsupported(token);
    const op = tokens[i++]?.value;
    if (op === '.' && tokens[i + 1]?.value === '(') {
      const method = tokens[i++].value;
      const items = tokens[i++].items;
      if (method === 'toggle' && !items.length && typeof cell.value === 'boolean') cell.value = !cell.value;
      else if (Array.isArray(cell.value) && method === 'append' && cell.value.length < 256) {
        const item = scope.read(items);
        if (Array.isArray(item)) unsupported(token, method);
        cell.value = [...cell.value, item];
      } else if (Array.isArray(cell.value) && !items.length && method === 'removeAll') cell.value = [];
      else if (Array.isArray(cell.value) && !items.length && method === 'removeLast') cell.value = cell.value.slice(0, -1);
      else unsupported(token, method);
      continue;
    }
    const end = endOfLine(tokens, i);
    const value = scope.read(tokens.slice(i, end));
    if (op === '=') cell.value = value;
    else if (op === '+=' && typeof cell.value === 'string' && typeof value === 'string') cell.value += value;
    else if (typeof cell.value === 'number' && typeof value === 'number') {
      if (op === '+=') cell.value += value;
      else if (op === '-=') cell.value -= value;
      else if (op === '*=') cell.value *= value;
      else unsupported(token, op);
    } else unsupported(token, op);
    if ((typeof cell.value === 'number' && !Number.isFinite(cell.value)) || cell.value?.length > 16384) unsupported(token, key);
    i = end;
  }
}

module.exports = { scopeFor, binding, statements };

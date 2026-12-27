'use strict';
const { t } = require('./i18n');

// Swift source only supplies data. Neither names nor operators are used for
// property access or functions on the host. Groups already own their children,
// so argument boundaries and operator precedence never depend on source regexes.
const limits = { source: 512 * 1024, tokens: 22000, depth: 56, items: 256, text: 16384, steps: 8192 };
const closers = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
const numeric = /^(?:\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|0[xob][\da-fA-F_]+)$/;
const identifier = /^[$_\p{L}][$_\p{L}\p{N}\p{M}]*$/u;
const parts = new WeakMap();

function fail(token, message) {
  const where = token?.line ? t('Line ', 'Ред ') + token.line + ' · ' : '';
  throw Error(where + (message || t('Unsupported Swift expression', 'Неподдържан Swift израз')) +
    (token?.value ? ' (' + token.value.slice(0, 40) + ')' : ''));
}

function lex(source) {
  if (typeof source !== 'string' || source.length > limits.source) fail(null, t('Swift file too large', 'Твърде голям Swift файл'));
  const word = /[$_\p{L}][$_\p{L}\p{N}\p{M}]*|0x[\da-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\.\.|\.\.<|==|!=|>=|<=|\+=|-=|\*=|\/=|%=|&&|\|\||\?\?|->|./uy;
  const escapes = new Map([['n', '\n'], ['r', '\r'], ['t', '\t'], ['0', '\0'], ['"', '"'], ["'", "'"], ['\\', '\\']]);
  let pos = 0, line = 1, remaining = limits.tokens;
  function advance() {
    const c = source[pos++];
    if (c === '\n' || (c === '\r' && source[pos] !== '\n')) ++line;
    return c;
  }
  function string(depth) {
    const start = pos;
    const token = { line };
    const quote = source.startsWith('"""', pos) ? '"""' : '"';
    pos += quote.length;
    const segments = [];
    let text = '';
    while (pos < source.length && !source.startsWith(quote, pos)) {
      const c = advance();
      if (c !== '\\') {
        if (quote === '"' && (c === '\n' || c === '\r')) fail(token, t('Unclosed Swift string', 'Незатворен низ в Swift'));
        text += c;
        continue;
      }
      const escape = advance();
      if (escape === '(') {
        segments.push(text, sequence(')', depth + 1));
        text = '';
      } else if (escape === 'u') {
        const hex = source.slice(pos, pos + 10).match(/^\{([0-9a-f]{1,8})\}/i);
        const code = hex && parseInt(hex[1], 16);
        if (!hex || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) fail(token);
        text += String.fromCodePoint(code);
        pos += hex[0].length;
      } else if (escapes.has(escape)) text += escapes.get(escape);
      else fail(token, t('Unsupported string escape', 'Неподдържана екранираща последователност'));
    }
    if (!source.startsWith(quote, pos)) fail(token, t('Unclosed Swift string', 'Незатворен низ в Swift'));
    pos += quote.length;
    token.value = source.slice(start, pos);
    segments.push(text);
    parts.set(token, segments);
    return token;
  }
  function sequence(end, depth) {
    if (depth > limits.depth) fail({ line }, t('Swift nesting limit exceeded', 'Твърде дълбоко вложени изрази'));
    const tokens = [];
    while (pos < source.length) {
      if (/\s/.test(source[pos])) { advance(); continue; }
      if (source.startsWith('//', pos)) {
        while (pos < source.length && !/[\n\r]/.test(source[pos])) ++pos;
        continue;
      }
      if (source.startsWith('/*', pos)) {
        const start = { line };
        let level = 1;
        pos += 2;
        while (level && pos < source.length) {
          if (source.startsWith('/*', pos)) { ++level; pos += 2; }
          else if (source.startsWith('*/', pos)) { --level; pos += 2; }
          else advance();
        }
        if (level) fail(start, t('Unclosed Swift comment', 'Незатворен коментар в Swift'));
        continue;
      }
      if (source[pos] === end) { ++pos; return tokens; }
      if (')]}'.includes(source[pos])) fail({ line, value: source[pos] }, t('Unexpected closing bracket', 'Излишна затваряща скоба'));
      if (--remaining < 0) fail({ line }, t('Too many Swift tokens', 'Твърде много елементи в кода'));
      if (source[pos] === '"') { tokens.push(string(depth)); continue; }
      word.lastIndex = pos;
      const value = word.exec(source)[0];
      pos = word.lastIndex;
      const token = { value, line };
      if (closers.has(value)) token.items = sequence(closers.get(value), depth + 1);
      tokens.push(token);
    }
    if (end) fail({ line, value: end }, t('Missing closing bracket', 'Липсва затваряща скоба'));
    return tokens;
  }
  return sequence(undefined, 0);
}

function split(tokens, delimiter = ',') {
  const groups = [];
  let start = 0;
  for (let i = 0; i <= tokens.length; ++i) {
    if (i < tokens.length && tokens[i].value !== delimiter) continue;
    if (i > start) groups.push(tokens.slice(start, i));
    start = i + 1;
  }
  return groups;
}

function argumentsOf(items) {
  return split(items).map(tokens => {
    const named = tokens[1]?.value === ':' && identifier.test(tokens[0].value);
    return { label: named ? tokens[0].value : undefined, tokens: named ? tokens.slice(2) : tokens };
  });
}

const priority = new Map([
  ['?', 1], ['||', 2], ['&&', 3], ['==', 4], ['!=', 4], ['>', 4], ['>=', 4], ['<', 4], ['<=', 4],
  ['??', 5], ['...', 6], ['..<', 6], ['+', 7], ['-', 7], ['*', 8], ['/', 8], ['%', 8]
]);
function binary(op, a, b) {
  const key = op.value;
  if (key === '??') return a ?? b;
  if (key === '==' || key === '!=') {
    const same = a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]));
    return key === '==' ? same : !same;
  }
  if (typeof a !== typeof b) fail(op);
  if (typeof a === 'boolean' && key === '&&') return a && b;
  if (typeof a === 'boolean' && key === '||') return a || b;
  if (Array.isArray(a) && Array.isArray(b) && key === '+') return a.concat(b);
  if (typeof a !== 'string' && typeof a !== 'number') fail(op);
  if (key === '<') return a < b;
  if (key === '>') return a > b;
  if (key === '<=') return a <= b;
  if (key === '>=') return a >= b;
  if (key === '+') return a + b;
  if (typeof a !== 'number') fail(op);
  if (key === '-') return a - b;
  if (key === '*') return a * b;
  if (key === '/') return Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(a / b) : a / b;
  if (key === '%') return a % b;
  if (key === '...' || key === '..<') {
    const length = b - a + (key === '...' ? 1 : 0);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a > b || length > limits.items) fail(op, t('Invalid or oversized range', 'Невалиден или твърде голям диапазон'));
    return Array.from({ length }, (_, i) => a + i);
  }
  fail(op);
}

function format(token, [pattern, ...values]) {
  if (typeof pattern !== 'string') fail(token);
  let i = 0, space = limits.text;
  const result = pattern.replace(/%(?:%|(0?)(\d{0,2})(?:\.(\d{1,2}))?(?:ll?)?([diuf@])|)/g,
    (match, zero, width, decimals, kind) => {
      if (match === '%%') return '%';
      const value = values[i++];
      if (!kind || value == null || Array.isArray(value) || (kind !== '@' && typeof value !== 'number')) fail(token);
      const text = kind === '@' ? String(value) : kind === 'f' ? value.toFixed(Number(decimals ?? 6)) : String(Math.trunc(value));
      space -= Math.max(text.length, Number(width));
      if (space < 0) fail(token, t('Text too long', 'Текстът е твърде дълъг'));
      if (zero && text.startsWith('-')) return '-' + text.slice(1).padStart(Number(width) - 1, '0');
      return text.padStart(Number(width), zero || ' ');
    });
  if (i !== values.length) fail(token);
  return result;
}

function call(token, args, values) {
  const [a] = values;
  const name = token.value;
  if (name === 'String' && args[0]?.label === 'format') return format(token, values);
  if (name === 'String' && values.length === 1 && !Array.isArray(a)) return String(a);
  if (values.length === 1 && (name === 'Int' || name === 'Double') && (typeof a === 'string' || Number.isFinite(a))) {
    if (typeof a === 'string' && (!a.trim() || (name === 'Int' && !/^[+-]?\d+$/.test(a)))) return null;
    return !Number.isFinite(Number(a)) ? null : name === 'Int' ? Math.trunc(Number(a)) : Number(a);
  }
  if (values.length && values.every(Number.isFinite)) {
    if (name === 'min') return Math.min(...values);
    if (name === 'max') return Math.max(...values);
    if (name === 'abs' && values.length === 1) return Math.abs(a);
  }
  fail(token, t('Unsupported Swift call', 'Неподдържано извикване в Swift'));
}

function member(token, value, args) {
  const name = token.value;
  const text = typeof value === 'string';
  if (!args && name === 'description' && !Array.isArray(value)) return String(value);
  if (text || Array.isArray(value)) {
    if (!args && name === 'count') return text ? Array.from(value).length : value.length;
    if (!args && name === 'isEmpty') return !value.length;
    if (!args && name === 'first') return (text ? Array.from(value) : value).at(0) ?? null;
    if (!args && name === 'last') return (text ? Array.from(value) : value).at(-1) ?? null;
    if (!args && name === 'indices') return binary({ value: '..<', line: token.line }, 0, value.length);
    if (args?.length === 1 && name === 'contains' && (!text || typeof args[0] === 'string')) return value.includes(args[0]);
  }
  if (text && args?.length === 0 && name === 'uppercased') return value.toUpperCase();
  if (text && args?.length === 0 && name === 'lowercased') return value.toLowerCase();
  if (text && args?.length === 1 && typeof args[0] === 'string') {
    if (name === 'hasPrefix') return value.startsWith(args[0]);
    if (name === 'hasSuffix') return value.endsWith(args[0]);
  }
  fail(token, t('Unsupported Swift member', 'Неподдържано свойство или метод в Swift'));
}

// Computed Swift properties synchronously look up other expressions. Share
// their limits, including across nested calls to evaluate from the resolver.
let resolving;
function evaluate(tokens, lookup = () => undefined) {
  if (!Array.isArray(tokens) || !tokens.length) fail(null, t('Missing Swift expression', 'Липсва Swift израз'));
  const budget = resolving?.budget || { steps: limits.steps, text: 1024 * 1024 };
  function checked(value, token) {
    const scalar = x => x === null || typeof x === 'boolean' || Number.isFinite(x) ||
      (typeof x === 'string' && x.length <= limits.text);
    if (Array.isArray(value)) {
      if (value.length > limits.items || !value.every(scalar)) fail(token, t('Expected a small, flat collection', 'Очаква се малък едномерен масив'));
    } else if (typeof value === 'string') {
      budget.text -= value.length;
      if (value.length > limits.text || budget.text < 0) fail(token, t('Text too long', 'Текстът е твърде дълъг'));
    } else if (!scalar(value)) fail(token);
    return value;
  }
  function expression(items, depth) {
    let index = 0;
    const take = () => items[index++];
    const peek = () => items[index]?.value;
    function read(min, level, active) {
      const nested = tokens => expression(tokens, depth + level + 1);
      const token = take();
      if (!token) fail(items.at(-1), t('Incomplete Swift expression', 'Непълен Swift израз'));
      if (--budget.steps < 0 || depth + level > limits.depth) fail(token, t('Swift expression too complex', 'Твърде сложен Swift израз'));
      const key = token.value;
      let value;
      // Skipped branches still consume syntax, without looking up variables or
      // evaluating nested calls. Focus relies on lazy ternary and guard checks.
      if (key === '!' || key === '-' || key === '+') {
        const x = read(9, level + 1, active);
        if (active && typeof x !== (key === '!' ? 'boolean' : 'number')) fail(token);
        value = key === '!' ? !x : key === '-' ? -x : x;
      } else if (key === '(') {
        if (active) value = nested(token.items);
      } else if (key === '[') {
        if (peek() === '(' && token.items.length === 1 && ['Bool', 'String', 'Int', 'Double'].includes(token.items[0].value)) {
          if (take().items.length) fail(token);
          value = [];
        } else if (active) {
          const entries = split(token.items);
          if (entries.length > limits.items) fail(token, t('Collection too large', 'Твърде голям масив'));
          value = entries.map(nested);
        }
      } else if (key.startsWith('"')) {
        if (active) {
          value = '';
          for (const part of parts.get(token) || parts.get(lex(key)[0])) {
            const x = typeof part === 'string' ? part : nested(part);
            if (Array.isArray(x)) fail(token);
            value = checked(value + String(x), token);
          }
        }
      } else if (numeric.test(key)) value = Number(key.replaceAll('_', ''));
      else if (key === 'true' || key === 'false') value = key === 'true';
      else if (key === 'nil') value = null;
      else if (!identifier.test(key)) fail(token);
      else if (peek() === '(') {
        const group = take();
        if (active) {
          const args = argumentsOf(group.items);
          value = call(token, args, args.map(a => nested(a.tokens)));
        }
      } else {
        let name = key;
        if (key === 'self' && peek() === '.') {
          take();
          name = take()?.value;
          if (!name || !identifier.test(name)) fail(token);
        }
        if (active) {
          const previous = resolving;
          resolving = { budget, depth: depth + level + 1 };
          try { value = lookup(name, key === 'self'); } finally { resolving = previous; }
        }
      }
      if (active) checked(value, token);
      while (peek() === '.' || peek() === '[') {
        const op = take();
        if (--budget.steps < 0) fail(op);
        if (op.value === '[') {
          if (!active) continue;
          const i = nested(op.items);
          if (!Array.isArray(value) || !Number.isInteger(i) || i < 0 || i >= value.length) fail(op);
          value = checked(value[i], op);
        } else {
          const name = take();
          if (!name) fail(op);
          const group = peek() === '(' ? take() : undefined;
          if (active) value = checked(member(name, value, group && split(group.items).map(nested)), name);
        }
      }
      while (priority.get(peek()) >= min) {
        const op = take();
        const rank = priority.get(op.value);
        if (op.value === '?') {
          if (active && typeof value !== 'boolean') fail(op);
          const yes = read(1, level + 1, active && value);
          if (take()?.value !== ':') fail(op);
          const no = read(1, level + 1, active && !value);
          value = value ? yes : no;
        } else {
          const skip = !active || (op.value === '&&' && value === false) ||
            (op.value === '||' && value === true) || (op.value === '??' && value !== null);
          const rhs = read(rank + (op.value === '??' ? 0 : 1), level + 1, !skip);
          if (!skip) value = checked(binary(op, value, rhs), op);
        }
      }
      return value;
    }
    const result = read(1, 0, true);
    if (index !== items.length) fail(items[index]);
    return result;
  }
  return expression(tokens, resolving?.depth || 0);
}

module.exports = { lex, evaluate, split, argumentsOf };

'use strict';
const { t } = require('./i18n');

// Parse just the declarative subset. The output contains layout primitives,
// never executable expressions, CSS strings, URLs or markup from a project.
const limits = { bytes: 160000, tokens: 22000, depth: 56, calls: 320, text: 900 };
const openers = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
const trim = value => String(value).slice(0, limits.text);
const incomplete = () => t('The source is incomplete. Some elements may be missing.', 'Кодът е непълен. Част от елементите може да липсват.');

function tokenize(source, warn) {
  const top = [];
  const stack = [{ items: top }];
  // Quote delimiters are scanned separately so malformed literals cannot
  // turn comments or quoted examples into a live UI.
  const word = /[a-zA-Z_$][\w$]*|0x[\da-fA-F]+|\d+(?:\.\d+)?|\s+|./uy;
  let index = 0;
  let count = 0;
  while (index < source.length) {
    if (++count > limits.tokens) throw Error(t('Too many elements for a quick preview.', 'Твърде много елементи за бърза скица.'));
    const current = stack.at(-1);
    if (source.startsWith('//', index)) {
      const end = source.indexOf('\n', index + 2);
      if (end < 0) break;
      index = end;
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) { warn(incomplete()); break; }
      index = end + 2;
      continue;
    }
    word.lastIndex = index;
    const token = word.exec(source)[0];
    index = word.lastIndex;
    if (/^\s/.test(token)) continue;
    if (token === '"' || token === "'") {
      const triple = source.startsWith(token + token, index);
      const delimiter = triple ? token.repeat(3) : token;
      if (triple) index += 2;
      let value = '';
      while (index < source.length && !source.startsWith(delimiter, index)) {
        let c = source[index++];
        if (c === '\\' && index < source.length) {
          const escaped = source[index++];
          c = ({ n: '\n', t: '\t', r: '\r', '(': '\\(' })[escaped] ?? escaped;
        }
        value += c;
      }
      if (index >= source.length) warn(incomplete());
      index += delimiter.length;
      current.items.push({ value: trim(value) });
    } else if (openers.has(token)) {
      if (stack.length > limits.depth) throw Error(t('The layout is nested too deeply to preview.', 'Твърде дълбоко вложени елементи за скица.'));
      const group = { open: token, items: [] };
      current.items.push(group);
      stack.push(group);
    } else if ([')', ']', '}'].includes(token)) {
      if (openers.get(current.open) === token) stack.pop();
      else warn(incomplete());
    } else {
      current.items.push(token);
    }
  }
  if (stack.length > 1) warn(incomplete());
  return top;
}

function code(items) {
  return items.map(t => typeof t === 'string' ? t :
    t.open ? t.open + code(t.items) + openers.get(t.open) : '_').join('');
}

function argumentsOf(items) {
  const parts = [];
  let start = 0;
  for (let i = 0; i <= items.length; ++i) {
    if (i !== items.length && items[i] !== ',') continue;
    const named = [':', '='].includes(items[start + 1]) && items[start + 2] !== '=';
    if (i > start) parts.push({
      key: named ? items[start] : '',
      value: items.slice(start + (named ? 2 : 0), i)
    });
    start = i + 1;
  }
  return parts;
}

// A small symbol table permits calls such as TaskRow("Title", "15 min").
// Only string arguments are propagated. Ignore any executable callbacks.
function discover(items, kind) {
  const definitions = new Map();
  const fields = new Map();
  const colors = new Map();
  const strings = new Map();
  function visit(body) {
    for (let i = 0; i < body.length; ++i) {
      const t = body[i];
      if (body === items && kind === 'compose' && t === 'const' && body[i + 1] === 'val'
          && body[i + 3] === '=' && typeof body[i + 4]?.value === 'string') {
        strings.set(body[i + 2], body[i + 4].value);
      }
      if (t === '=' && body[i + 1] === 'Color' && body[i + 2]?.open === '(') {
        colors.set(body[i - 1], code(body.slice(i + 1, i + 3)));
      }
      if (kind === 'compose' && t === 'fun' && body[i + 2]?.open === '(' && body[i + 3]?.open === '{') {
        const params = argumentsOf(body[i + 2].items).map(p => p.key);
        definitions.set(body[i + 1], { params, content: body[i + 3].items });
      }
      if (t?.open !== '{') continue;
      if (kind !== 'compose') {
        let declaration = i - 1;
        const keyword = kind === 'swiftui' ? 'struct' : 'class';
        while (declaration >= 0 && body[declaration] !== keyword && !body[declaration]?.open) --declaration;
        if (body[declaration] === keyword) {
          const props = t.items;
          const params = [];
          const name = body[declaration + 1];
          const component = props.indexOf(kind === 'swiftui' ? 'body' : 'build');
          for (let j = 0; j < (component < 0 ? props.length : component); ++j) {
            if (kind === 'swiftui' && ['let', 'var'].includes(props[j]) && props[j + 3] === 'String'
                && props[j + 4]?.open !== '{' && props[j + 4] !== '=') params.push(props[j + 1]);
            if (kind === 'flutter' && props[j] === 'String' && props[j - 1] === 'final') params.push(props[j + 1]);
          }
          fields.set(name, params);
          if (component !== -1) {
            const start = props.findIndex((p, index) => index > component && (p === '>' || p.open === '{'));
            if (start >= 0) {
              const content = props[start] === '>' ? props.slice(start + 1) : props[start].items;
              definitions.set(name, { content, params });
              const base = body.slice(declaration + 2, i);
              const state = base.indexOf('State');
              if (state >= 0 && base[state + 1] === '<') {
                const widget = base[state + 2];
                definitions.set(widget, { content, params: fields.get(widget) || params });
              }
            }
          }
        }
      }
      visit(t.items);
    }
  }
  visit(items);
  return { colors, strings, definitions };
}

const palette = {
  white: '#ffffff', black: '#000000', gray: '#8e8e93', grey: '#8e8e93', blue: '#007aff',
  red: '#ff3b30', green: '#34c759', pink: '#ff2d55', orange: '#ff9500', yellow: '#ffcc00',
  purple: '#af52de', indigo: '#5856d6', mint: '#00c7be', cyan: '#32ade6', teal: '#30b0c7',
  clear: 'transparent', transparent: 'transparent', secondary: '#8e8e93'
};
function color(value, colors) {
  if (!value) return;
  const literal = colors.get(value) || value;
  const hex = literal.match(/^Color\(0x([a-f0-9]{2})([a-f0-9]{6})\)/i);
  if (hex) return '#' + hex[2] + (hex[1].toLowerCase() === 'ff' ? '' : hex[1]);
  const rgb = literal.match(/^Color\(red:([\d.]+),green:([\d.]+),blue:([\d.]+)/);
  if (rgb) {
    const channels = rgb.slice(1).map(Number);
    if (channels.every(c => c >= 0 && c <= 1)) return '#' + channels.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
  }
  const name = literal.replace(/^(?:Colors?)?\./, '').toLowerCase();
  if (Object.hasOwn(palette, name)) return palette[name];
}

const typeSizes = {
  largeTitle: 34, title: 28, title2: 22, title3: 20, headline: 17,
  body: 17, subheadline: 15, callout: 16, caption: 12, caption2: 11, footnote: 13,
  displayLarge: 57, displayMedium: 45, displaySmall: 36, headlineLarge: 32, headlineMedium: 28,
  headlineSmall: 24, titleLarge: 22, titleMedium: 16, titleSmall: 14, bodyLarge: 16, bodyMedium: 14
};

function styleFor(name, args, modifiers, colors) {
  // Never search the children for style attributes of their parent.
  const own = args.filter(a => !['child', 'children', 'body', 'home', 'title', 'onPressed', 'onClick', 'onTap', 'action'].includes(a.key));
  const spec = (own.map(a => a.key + ':' + code(a.value)).join(',') + code(modifiers))
    .replaceAll('=', ':').replaceAll('constColor(', 'Color(');
  const style = {};
  const read = pattern => spec.match(pattern)?.[1];
  function number(prop, pattern, max = 1024) {
    const value = Number(read(pattern));
    if (Number.isFinite(value)) style[prop] = Math.min(max, value);
  }
  // Accept known literal colors only, including inline Swift RGB and Android ARGB.
  const getColor = prefix => color(read(new RegExp(prefix + '(Color\\([^)]*\\)|[.\\w]+)')), colors);
  const bg = getColor('(?:background\\(|backgroundColor:|containerColor:|\\.tint\\(|\\.fill\\()');
  const fg = getColor('(?:foregroundStyle\\(|foregroundColor\\(|foregroundColor:|contentColor:|checkedColor:|(?:^|[,(:])color:)');
  if (bg) style.background = bg;
  if (fg) style.color = fg;
  if (['Scaffold', 'Surface', 'Card', 'Container', 'ColoredBox', 'Material', 'Box'].includes(name) && fg && !bg) {
    style.background = fg;
    delete style.color;
  }
  number('size', /(?:fontSize:|\.system\(size:)(\d+(?:\.\d+)?)/, 128);
  const font = read(/(?:\.font\(\.|typography\.|textTheme\.)(\w+)/);
  if (Object.hasOwn(typeSizes, font)) style.size = typeSizes[font];
  const weight = read(/(?:fontWeight[:(]|weight:)(?:FontWeight)?\.?(\w+)/)?.toLowerCase();
  if (weight && /^w[1-9]00$/.test(weight)) style.weight = Number(weight.slice(1));
  else if (/\.bold\(/.test(spec) || ['bold', 'heavy', 'black', 'extrabold'].includes(weight)) style.weight = 700;
  else if (font === 'headline' || weight === 'semibold') style.weight = 600;
  else if (weight === 'medium') style.weight = 500;
  if (/\.italic\(/.test(spec)) style.italic = true;
  number('tracking', /(?:letterSpacing:|\.tracking\()(-?\d+(?:\.\d+)?)/, 12);
  number('radius', /(?:cornerRadius[:(]|RoundedCornerShape\(|BorderRadius\.circular\(|Radius\.circular\()(\d+(?:\.\d+)?)/, 256);
  if (/Capsule\(|Circle\(|StadiumBorder\(|CircleShape/.test(spec)) style.radius = 500;
  number('gap', /(?:spacing:|spacedBy\()(\d+(?:\.\d+)?)/, 128);
  number('height', /(?:height[:(]|minHeight:|heightIn\(min:|Size\.fromHeight\()(\d+(?:\.\d+)?)/);
  number('width', /width[:(](\d+(?:\.\d+)?)/);
  if (/fillMaxWidth\(|fillMaxSize\(|maxWidth:\.infinity|width:double\.infinity|CrossAxisAlignment\.stretch/.test(spec)) style.full = true;
  if (/\.weight\(|\.fillMaxSize\(|maxHeight:\.infinity/.test(spec) || name === 'Expanded') style.grow = true;
  if (/\.leading|Alignment\.(?:Start|start|centerLeft)/.test(spec)) style.align = 'start';
  else if (/\.trailing|Alignment\.(?:End|end)/.test(spec)) style.align = 'end';
  else if (/Alignment\.(?:[Cc]enter|CenterVertically)|alignment:\.center/.test(spec)) style.align = 'center';
  if (/SpaceBetween|spaceBetween/.test(spec)) style.between = true;
  if (/textAlign:TextAlign\.[cC]enter|multilineTextAlignment\(\.center/.test(spec)) style.centerText = true;
  const pad = [0, 0, 0, 0];
  const sides = { top: [0], right: [1], trailing: [1], bottom: [2], left: [3], leading: [3], horizontal: [1, 3], vertical: [0, 2], all: [0, 1, 2, 3] };
  for (const match of spec.matchAll(/(?:\.padding|EdgeInsets\.(?:all|symmetric|only))\(([^()]*)\)/g)) {
    const values = match[1].replace(/^\.(\w+),/, '$1:').replaceAll('=', ':');
    for (const entry of (values || '16').split(',')) {
      const part = entry.match(/^(?:(\w+):)?(\d+(?:\.\d+)?)/);
      if (!part) continue;
      const indexes = sides[part[1] || 'all'];
      if (Array.isArray(indexes)) for (const i of indexes) pad[i] = Math.min(256, pad[i] + Number(part[2]));
    }
  }
  if (pad.some(Boolean)) style.padding = pad;
  return style;
}

const types = new Map();
for (const [type, names] of Object.entries({
  column: 'VStack LazyVStack Column LazyColumn List ListView Form Section ScrollView SingleChildScrollView NavigationStack NavigationView Group SafeArea Scaffold Surface MaterialApp MaterialTheme Material Card Padding Container Center Align Expanded Box ZStack Stack GestureDetector InkWell AppBar Semantics',
  row: 'HStack LazyHStack Row LazyRow Wrap',
  text: 'Text Label BasicText SelectableText',
  button: 'Button TextButton OutlinedButton ElevatedButton FilledButton IconButton',
  checkbox: 'Toggle Checkbox Switch',
  image: 'Image Icon',
  divider: 'Divider HorizontalDivider',
  spacer: 'Spacer SizedBox',
  field: 'TextField OutlinedTextField SecureField'
})) for (const name of names.split(' ')) types.set(name, type);

function parseLayout(kind, source) {
  const warnings = new Set();
  const warn = msg => warnings.add(msg);
  const dynamic = t('Values are illustrative. Buttons do not execute app code.', 'Стойностите са примерни. Бутоните не изпълняват кода на приложението.');
  if (!['swiftui', 'compose', 'flutter'].includes(kind)) return { nodes: [], warnings: [t('Unsupported project type.', 'Неподдържан тип проект.')] };
  if (typeof source !== 'string' || Buffer.byteLength(source) > limits.bytes) return { nodes: [], warnings: [t('File too large for a quick preview.', 'Файлът е твърде голям за бърза скица.')] };
  try {
    const tokens = tokenize(source, warn);
    const { definitions, colors, strings } = discover(tokens, kind);
    let remaining = limits.calls;

    function literal(items, scope) {
      const choices = [];
      for (const token of (items || [])) {
        const value = token.value ?? scope.get(token) ?? strings.get(token);
        if (typeof value !== 'string') continue;
        const clean = value.replace(/\\\([^)]*\)|\$\{[^}]*\}|\$\w+/g, '…');
        if (clean !== value) warn(dynamic);
        choices.push(clean);
      }
      const conditional = items?.includes('?') || items?.includes('else');
      if (conditional) warn(dynamic);
      if (!conditional && items?.includes('+')) return { text: trim(choices.join('')) };
      return { text: choices.at(-1), alternate: conditional && choices.length === 2 ? choices[0] : undefined };
    }

    function layout(body, scope = new Map(), depth = 0) {
      const nodes = [];
      if (depth > 32) { warn(t('The preview shows up to 32 layout levels.', 'Скицата показва само първите 32 нива на вложени изгледи.')); return nodes; }
      for (let i = 0; i < body.length; ++i) {
        if (remaining <= 0) { warn(t('Some elements were skipped for performance.', 'Част от елементите са пропуснати за по-бърза работа.')); break; }
        const name = body[i];
        if (typeof name !== 'string' || !['(', '{'].includes(body[i + 1]?.open)) continue;
        const type = types.get(name);
        const component = definitions.get(name);
        let cursor = i + 1;
        const args = body[cursor]?.open === '(' ? argumentsOf(body[cursor++].items) : [];
        let block = body[cursor]?.open === '{' ? body[cursor++].items : undefined;
        if (body[cursor] === 'label' && body[cursor + 1] === ':' && body[cursor + 2]?.open === '{') {
          block = body[cursor + 2].items;
          cursor += 3;
        }
        const suffix = cursor;
        while (body[cursor] === '.' && typeof body[cursor + 1] === 'string' && body[cursor + 2]?.open === '(') cursor += 3;
        const mods = body.slice(suffix, cursor);
        i = cursor - 1;
        const sub = value => layout(value, scope, depth + 1);
        const inlineChildren = target => {
          for (const a of args) {
            if (!['child', 'children', 'home', 'body', 'content', 'appBar', 'title', 'icon'].includes(a.key)) continue;
            const list = a.value.find(t => t.open === '[');
            target.push(...sub(list?.items || a.value));
          }
        };
        if (!type && !component) {
          if (['onClick', 'onPressed', 'action', 'onTap', 'LaunchedEffect', 'task'].includes(name)) continue;
          if (block) nodes.push(...sub(block));
          if (/^[A-Z]/.test(name) && !['View', 'WindowGroup'].includes(name)) {
            warn(t('Some unrecognized components were skipped.', 'Някои компоненти не са разпознати и са пропуснати.'));
            inlineChildren(nodes);
          }
          continue;
        }
        remaining--;
        if (component && !type) {
          const inner = new Map();
          args.forEach((a, index) => {
            const prop = a.key || component.params[index];
            if (prop) inner.set(prop, literal(a.value, scope).text);
          });
          nodes.push(...layout(component.content, inner, depth + 1));
          continue;
        }
        const arg = key => args.find(a => a.key === key)?.value;
        const first = arg('text') || arg('title') || arg('label') || arg('systemName') || arg('');
        const value = literal(first, scope);
        const style = styleFor(name, args, mods, colors);
        const children = [];
        const node = { type, style, children };
        if (type === 'text' || type === 'field') {
          if (value.text === undefined) warn(dynamic);
          node.text = value.text ?? '…';
          if (value.alternate) node.alternate = value.alternate;
        } else if (type === 'image') {
          const icon = value.text || code(first || []);
          if (/checkmark\.circle|radio_button_unchecked|check_box|check_circle/.test(icon + (value.alternate || ''))) {
            node.type = 'checkbox';
            node.checked = !value.alternate && /checkmark\.circle\.fill|check_circle$|check_box$/.test(icon);
          } else {
            node.symbol = trim(icon);
            warn(t('Images and icons use placeholders.', 'Изображенията и иконите се показват условно.'));
          }
        } else if (type === 'checkbox') {
          node.checked = code(arg('checked') || arg('value') || []) === 'true';
          if (value.text) node.text = value.text;
        } else {
          if (type === 'button') {
            if (value.text != null) {
              node.text = value.text;
              if (value.alternate) node.alternate = value.alternate;
              block = undefined;
            }
            if (name === 'TextButton' || /\.buttonStyle\(\.plain\)/.test(code(mods))) node.plain = true;
          }
          if (block) children.push(...sub(block));
          inlineChildren(children);
          if (type === 'spacer' && name === 'Spacer') style.grow = true;
          if (name === 'Center') style.align = 'center';
          if (name === 'ZStack' || name === 'Stack') warn(t('Overlapping elements are shown in sequence.', 'Насложените елементи са подредени последователно.'));
          if (type === 'column' && !children.length && style.height == null && !style.background) continue;
          if (type === 'button' && !node.text && !children.length) continue;
        }
        nodes.push(node);
      }
      return nodes;
    }

    let nodes = [];
    // Prefer a concrete screen. A preview provider or second build method
    // should not duplicate the same UI in the device frame.
    for (const [name, def] of definitions) {
      if (/preview/i.test(name) || def.params.length) continue;
      nodes = layout(def.content);
      if (nodes.length) break;
    }
    if (!nodes.length) nodes = layout(tokens);
    if (!nodes.length) warn(t('No supported elements found. Choose a file containing UI code.', 'Няма разпознати елементи. Избери файл с видим интерфейс.'));
    return { nodes, warnings: [...warnings] };
  } catch (error) {
    return { nodes: [], warnings: [error.message] };
  }
}

module.exports = { parseLayout, styleFor };

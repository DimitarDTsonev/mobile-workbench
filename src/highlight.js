'use strict';
const path = require('node:path');
const views = new Set(('Text TextField Button Label Image Spacer Divider ScrollView VStack HStack ZStack List Form ' +
  'NavigationStack NavigationLink Toggle Picker Slider ProgressView Color View Column Row Box Icon Card LazyColumn ' +
  'Scaffold Surface MaterialTheme Modifier AppBar Container Padding Center SafeArea SizedBox Widget TextStyle ' +
  'ElevatedButton FilledButton MaterialApp TaskRow ListView LazyRow Flexible Expanded').split(' '));
const keywords = new Set(('struct func return let var import some private final public class super this self if else ' +
  'switch case while for do catch try async await void true false override fun val const by package in extension extends').split(' '));

// Small lexical overlay for the active UI file. The language server owns actual diagnostics.
function tokens(line, mode) {
  const result = [];
  if (mode === 'off') return result;
  const rx = /\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[@#][A-Za-z_]\w*|\b(?:0x[\dA-Fa-f]+|\d+(?:\.\d+)?)\b|[A-Za-z_]\w*/g;
  for (const match of line.matchAll(rx)) {
    const value = match[0];
    const kind = value.startsWith('//') ? 'comment' : /^["']/.test(value) ? 'literal'
      : /^[@#]/.test(value) ? 'marker' : views.has(value) ? 'view' : keywords.has(value) ? 'keyword'
      : /^\d/.test(value) ? 'number' : undefined;
    if (kind && (mode === 'vivid' || kind === 'view' || kind === 'marker')) {
      result.push({ kind, start: match.index, end: match.index + value.length });
    }
  }
  return result;
}

function highlighter(vscode, context) {
  const layers = {};
  const register = (kind, dark, light) => {
    const decoration = vscode.window.createTextEditorDecorationType({
      fontWeight: ['marker', 'view'].includes(kind) ? '600' : undefined,
      dark: { color: dark }, light: { color: light }
    });
    layers[kind] = decoration;
    context.subscriptions.push(decoration);
  };
  register('marker', '#ffbc87', '#97420c');
  register('view', '#74dcd2', '#036765');
  register('keyword', '#c4a0ff', '#7441a6');
  register('number', '#ffa691', '#984225');
  register('literal', '#b9df98', '#337824');
  register('comment', '#90a0b7', '#586782');
  let decorated;
  return (entry, mode) => {
    const editor = vscode.window.visibleTextEditors.find(e => e.document.uri.scheme === 'file'
      && entry && path.relative(e.document.uri.fsPath, entry) === '');
    if (decorated && decorated !== editor && vscode.window.visibleTextEditors.includes(decorated)) {
      for (const layer of Object.values(layers)) decorated.setDecorations(layer, []);
    }
    decorated = editor;
    if (!editor) return;
    const ranges = Object.fromEntries(Object.keys(layers).map(key => [key, []]));
    for (const part of editor.visibleRanges) {
      for (let i = part.start.line; i <= Math.min(editor.document.lineCount - 1, part.end.line); i++) {
        const line = editor.document.lineAt(i).text.slice(0, 4096);
        for (const token of tokens(line, mode)) ranges[token.kind].push(new vscode.Range(i, token.start, i, token.end));
      }
    }
    for (const [key, layer] of Object.entries(layers)) editor.setDecorations(layer, ranges[key]);
  };
}

module.exports = { tokens, highlighter };

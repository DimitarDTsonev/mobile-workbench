'use strict';

// Keep the webview and preview independent. Never evaluate project source,
// construct HTML from it or allow it to choose CSS property names.
(() => {
  function box(name, label) {
    const element = document.createElement('div');
    element.className = 'mw-' + name;
    if (label != null) element.textContent = label;
    return element;
  }

  function setStyle(el, style) {
    const css = el.style;
    if (style.color) css.color = style.color;
    if (style.background) css.backgroundColor = style.background;
    if (style.full) css.width = '100%';
    if (style.grow) css.flexGrow = '1';
    if (style.italic) css.fontStyle = 'italic';
    if (style.centerText) css.textAlign = 'center';
    if (style.between) css.justifyContent = 'space-between';
    if (style.align) css.alignItems = style.align;
    if (style.weight) css.fontWeight = String(style.weight);
    if (style.padding) css.padding = style.padding.map(p => p + 'px').join(' ');
    const pixels = {
      size: 'fontSize', tracking: 'letterSpacing', width: 'width', height: 'minHeight',
      radius: 'borderRadius', gap: 'gap'
    };
    for (const [source, property] of Object.entries(pixels)) {
      if (Number.isFinite(style[source])) css[property] = style[source] + 'px';
    }
  }

  function build(node) {
    const el = box(node.type, node.text);
    setStyle(el, node.style);
    if (node.type === 'button' && node.plain) el.classList.add('mw-plain');
    if (node.type === 'image') {
      el.textContent = '▧';
      el.title = node.symbol;
    }
    if (node.type === 'checkbox') el.dataset.checked = String(!!node.checked);
    if (node.alternate) el.dataset.alternate = node.alternate;
    for (const child of node.children) el.append(build(child));
    return el;
  }

  function interactive(el, onClick) {
    el.tabIndex = 0;
    el.title = tr('Simulated interaction in the sketch');
    el.setAttribute('role', 'button');
    el.onclick = e => { e.stopPropagation(); onClick(); };
    el.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.click();
      }
    };
  }

  function interactions(root) {
    for (const marker of root.querySelectorAll('.mw-checkbox')) {
      const row = marker.closest('.mw-button, .mw-row') || marker;
      if (row.querySelectorAll('.mw-checkbox').length > 1) continue;
      function update(checked) {
        marker.dataset.checked = String(checked);
        row.setAttribute('aria-pressed', String(checked));
        row.querySelector('.mw-text')?.classList.toggle('mw-complete', checked);
      }
      interactive(row, () => update(marker.dataset.checked !== 'true'));
      update(marker.dataset.checked === 'true');
    }
    for (const button of root.querySelectorAll('.mw-button')) {
      const label = button.hasAttribute('data-alternate') ? button : button.querySelector('[data-alternate]');
      if (!label || button.querySelector('.mw-checkbox')) continue;
      interactive(button, () => {
        const previous = label.textContent;
        label.textContent = label.dataset.alternate;
        label.dataset.alternate = previous;
      });
    }
  }

  window.drawOutline = (host, outline, kind) => {
    const previousPosition = host.querySelector('.mw-page')?.scrollTop || 0;
    host.replaceChildren();
    host.classList.add('mw-native');
    host.dataset.platform = kind;
    const page = box('page');
    const nodes = outline?.nodes || [];
    let root = nodes[0];
    while (root && !root.style.background && root.children.length === 1) root = root.children[0];
    const bg = root?.style.background || '#ffffff';
    const rgb = bg.match(/^#(..)(..)(..)/)?.slice(1).map(hex => parseInt(hex, 16));
    const dark = rgb && (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) < 150;
    host.style.backgroundColor = bg;
    host.style.color = dark ? '#f5f7fb' : '#17191e';
    host.append(page);
    for (const node of nodes) page.append(build(node));
    if (!nodes.length) {
      page.append(box('empty', tr('No static view for this file')));
    }
    interactions(page);
    page.scrollTop = previousPosition;
  };
})();

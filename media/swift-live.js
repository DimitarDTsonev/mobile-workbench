'use strict';

// Keep DOM nodes alive across state updates. Replacing the whole phone on each
// timer tick would cancel clicks, selection, text composition and slider drags.
(() => {
  const controls = new Set(['button', 'back', 'toggle']);
  const inputs = new Set(['field', 'secureField', 'slider']);
  const containers = new Set(['column', 'row', 'scroll', 'stack']);
  const symbols = new Map([
    ['plus', '+'], ['minus', '−'], ['checkmark', '✓'], ['xmark', '×'],
    ['chevron.right', '›'], ['chevron.left', '‹'], ['arrow.right', '→'],
    ['star', '☆'], ['star.fill', '★'], ['heart', '♡'], ['heart.fill', '♥'],
    ['play.fill', '▶'], ['pause.fill', 'Ⅱ'], ['stop.fill', '■'], ['circle', '○']
  ]);
  const drafts = new WeakMap();
  const color = value => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) || value === 'transparent' ? value : '';
  const px = value => Math.max(-4096, Math.min(4096, value)) + 'px';

  function applyStyle(el, style = {}) {
    el.removeAttribute('style');
    const css = el.style;
    if (style.color) css.color = color(style.color);
    if (style.background) css.backgroundColor = color(style.background);
    if (style.full) css.width = '100%';
    if (style.grow) css.flexGrow = '1';
    if (style.italic) css.fontStyle = 'italic';
    if (style.centerText) css.textAlign = 'center';
    if (style.between) css.justifyContent = 'space-between';
    if (['start', 'end', 'center', 'stretch', 'baseline', 'flex-start', 'flex-end'].includes(style.align)) {
      css.alignItems = style.align;
    }
    if (Number.isFinite(style.weight)) css.fontWeight = String(style.weight);
    if (Number.isFinite(style.opacity)) css.opacity = String(style.opacity);
    if (style.strike) css.textDecoration = 'line-through';
    if (Number.isInteger(style.lineLimit) && style.lineLimit > 0) {
      css.overflow = 'hidden';
      css.display = '-webkit-box';
      css.webkitBoxOrient = 'vertical';
      css.webkitLineClamp = String(style.lineLimit);
    }
    if (Array.isArray(style.padding) && style.padding.length <= 4 && style.padding.every(Number.isFinite)) {
      css.padding = style.padding.map(px).join(' ');
    }
    const pixels = {
      size: 'fontSize', tracking: 'letterSpacing', width: 'width', height: 'minHeight',
      radius: 'borderRadius', gap: 'gap'
    };
    for (const [source, property] of Object.entries(pixels)) {
      if (Number.isFinite(style[source])) css[property] = px(style[source]);
    }
  }

  function updateInput(el, node, dispatch) {
    const slider = node.type === 'slider';
    const type = slider ? 'range' : node.type === 'secureField' ? 'password' : 'text';
    if (el.type !== type) el.type = type;
    if (slider) {
      el.min = String(node.min ?? 0);
      el.max = String(node.max ?? 1);
      el.step = String(node.step ?? 'any');
    } else {
      el.autocomplete = 'off';
      el.spellcheck = false;
      el.maxLength = 4096;
      el.placeholder = node.text || '';
    }
    el.setAttribute('aria-label', node.text || node.type);
    el.disabled = !node.action || !!node.disabled;
    const value = String(node.value ?? '');
    // The host can still be sending earlier keystrokes while the user types.
    // Wait for the most recent edit to be acknowledged before writing again.
    if (drafts.get(el) === value) drafts.delete(el);
    if (!drafts.has(el) && el.value !== value) el.value = value;
    el.onblur = () => drafts.delete(el);
    el.oninput = () => {
      drafts.set(el, el.value);
      dispatch(node.action, slider ? el.valueAsNumber : el.value);
    };
  }

  function tapGesture(el, node, dispatch) {
    el.tabIndex = node.disabled ? -1 : 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-disabled', String(!!node.disabled));
    el.onclick = event => {
      // Only the innermost interactive element handles a tap.
      if (event.target.closest('button,input,[role="button"]') !== el) return;
      event.stopPropagation();
      if (!node.disabled) dispatch(node.action);
    };
    el.onkeydown = event => {
      if (event.target !== el || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      if (!node.disabled && !event.repeat) el.click();
    };
  }

  function update(el, node, dispatch) {
    const { type, action } = node;
    el.className = 'mw-' + (type === 'secureField' ? 'field' : type);
    applyStyle(el, node.style);
    if (inputs.has(type)) return updateInput(el, node, dispatch);
    if (action && !controls.has(type)) tapGesture(el, node, dispatch);
    if (type === 'checkbox') {
      el.dataset.checked = String(!!node.checked);
      if (action) el.setAttribute('aria-pressed', el.dataset.checked);
      else el.setAttribute('aria-hidden', 'true');
    }
    if (node.accessibility) el.setAttribute('aria-label', node.accessibility);
    else el.removeAttribute('aria-label');
    if (typeof node.expanded === 'boolean') el.setAttribute('aria-expanded', String(node.expanded));
    else el.removeAttribute('aria-expanded');
    if (type === 'progress') {
      let bar = el.querySelector('progress');
      if (!bar) {
        bar = document.createElement('progress');
        el.replaceChildren(document.createElement('span'), bar);
      }
      el.firstChild.textContent = node.text;
      bar.max = node.max;
      if (Number.isFinite(node.value)) bar.value = node.value;
      else bar.removeAttribute('value');
      bar.setAttribute('aria-label', node.accessibility || node.text || 'Progress');
      return;
    }
    if (type === 'image') {
      el.textContent = symbols.get(node.symbol) || '▧';
      if (!action) el.setAttribute('role', 'img');
      el.setAttribute('aria-label', node.accessibility || node.symbol || node.text || 'Image');
      return;
    }
    const label = String(node.text ?? '');
    if (el.firstChild?.nodeType === Node.TEXT_NODE) {
      if (!label) el.firstChild.remove();
      else if (el.firstChild.data !== label) el.firstChild.data = label;
    } else if (label) el.prepend(document.createTextNode(label));
    reconcile(el, node.children || [], dispatch);
    if (controls.has(type)) {
      el.type = 'button';
      el.disabled = !action || !!node.disabled;
      if (type === 'toggle') {
        el.setAttribute('role', 'switch');
        el.setAttribute('aria-checked', String(!!node.checked));
        el.onclick = () => dispatch(action, !node.checked);
      } else {
        if (node.plain) el.classList.add('mw-plain');
        const check = el.querySelector('.mw-checkbox');
        if (check) el.setAttribute('aria-pressed', check.dataset.checked);
        else el.removeAttribute('aria-pressed');
        el.onclick = () => dispatch(action);
      }
    }
  }

  function reconcile(parent, nodes, dispatch) {
    let index = 0;
    let existing;
    for (const node of nodes) {
      const { type } = node;
      if (!containers.has(type) && !controls.has(type) && !inputs.has(type) &&
          !['text', 'image', 'checkbox', 'spacer', 'divider', 'progress'].includes(type)) continue;
      const key = type + ':' + (node.action || '');
      let el = parent.children[index++];
      if (el?.dataset.liveKey !== key) {
        // A conditional sibling can appear before the active field. Preserve
        // keyed controls even when their position in this stack has changed.
        if (el && !existing) {
          existing = new Map(Array.from(parent.children).slice(index - 1).map(child => [child.dataset.liveKey, child]));
        }
        let next = node.action && existing?.get(key);
        if (!next) {
          next = document.createElement(controls.has(type) ? 'button' : inputs.has(type) ? 'input' : 'div');
          next.dataset.liveKey = key;
        }
        if (!el) parent.append(next);
        else if (next.parentNode === parent && parent.moveBefore) parent.moveBefore(next, el);
        else parent.insertBefore(next, el);
        el = next;
      }
      existing?.delete(key);
      update(el, node, dispatch);
    }
    while (parent.childElementCount > index) parent.lastElementChild.remove();
  }

  window.drawSwiftLive = (host, { nodes }, dispatch) => {
    host.hidden = false;
    host.classList.add('mw-native');
    host.dataset.platform = 'swiftui';
    let root = nodes[0];
    while (root && !root.style?.background && root.children?.length === 1) root = root.children[0];
    const bg = color(root?.style?.background) || '#ffffff';
    const rgb = bg.match(/^#(..)(..)(..)/)?.slice(1).map(hex => parseInt(hex, 16));
    const dark = rgb && (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) < 150;
    host.style.backgroundColor = bg;
    host.style.color = dark ? '#f5f7fb' : '#17191e';
    if (!host.firstElementChild) {
      const page = document.createElement('div');
      page.className = 'mw-page';
      host.append(page);
    }
    reconcile(host.firstElementChild, nodes, dispatch);
  };

  window.clearSwiftLive = host => {
    host.hidden = true;
    host.replaceChildren();
  };
})();

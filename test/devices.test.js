'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { devices, groups, profiles, apply, insets, safeArea } = require('../media/devices');

test('model picker includes every profile once and retains the Bulgarian operator selections', () => {
  const names = Object.values(groups).flat();
  assert.deepEqual(names, Object.keys(profiles));
  assert.deepEqual([...names, 'Custom'], Object.keys(devices));
  for (const [brand, models] of Object.entries(groups)) {
    for (const model of models) assert.equal(profiles[model].brand, brand);
  }
  for (const name of [
    'iPhone 13', 'iPhone 16', 'Galaxy S24 FE', 'Redmi Note 13 Pro', 'Edge 50 Neo',
    'HONOR 200', 'HONOR 200 Pro', 'Huawei Pura 70 Pro',
    'iPhone 15', 'Infinix Note 40 Pro', 'CMF Phone 1 5G', 'Redmi Note 14 Pro',
    'Galaxy A57 5G', 'HONOR Magic8 Lite 5G', 'Redmi Note 15 Pro+ 5G',
    'Redmi 13', 'Galaxy A05s', 'Galaxy A20e', 'iPhone 17 Pro'
  ]) assert.ok(profiles[name], name);
});

test('each portrait or landscape screen has usable space and an independent external bezel', () => {
  for (const [name, profile] of Object.entries(profiles)) {
    const [w, h] = devices[name];
    assert.ok(Number.isInteger(w) && Number.isInteger(h) && h > w, name);
    assert.ok(profile.radius >= 0 && profile.radius < w / 2, name);
    assert.deepEqual(insets(name, true), insets(name, false).reverse());
    for (const rotated of [false, true]) {
      const [width, height] = rotated ? [h, w] : [w, h];
      const [top, right, bottom, left] = safeArea(name, rotated);
      assert.ok([top, right, bottom, left].every(n => Number.isInteger(n) && n >= 0), name);
      // The Fold6 cover is 344 px tall in landscape with 70 px of system bars.
      assert.ok(width - left - right >= 300 && height - top - bottom >= 274, name);
      assert.deepEqual(insets(name, rotated, true), [0, 0]);
      assert.deepEqual(safeArea(name, rotated, true), [0, 0, 0, 0]);
    }
  }
  assert.deepEqual(insets('iPhone SE (3)', true), [182, 44]);
  assert.deepEqual(insets('Custom'), [0, 0]);
  assert.deepEqual(safeArea('__proto__'), [0, 0, 0, 0]);
});

test('Galaxy S23 uses a centered camera, One UI and right-hand controls, independent of SwiftUI', () => {
  assert.deepEqual(devices['Galaxy S23'], [360, 780]);
  assert.deepEqual(devices['iPhone 16 Pro'], [402, 874]);
  assert.deepEqual(devices['Pixel 8'], [412, 915]);
  const samsung = profiles['Galaxy S23'];
  assert.equal(samsung.os, 'android');
  assert.equal(samsung.cutout, 'punch');
  assert.equal(samsung.keys, 'right');
  assert.equal(samsung.nav, 'oneui');
  assert.ok(samsung.radius < profiles['iPhone 16 Pro'].radius);
  assert.ok(samsung.radius > profiles['Galaxy S23 Ultra'].radius);
  assert.equal(profiles['Galaxy A05s'].cutout, 'drop');
  assert.deepEqual(safeArea('Galaxy S23', true), [26, 15, 44, 36]);
  assert.deepEqual(safeArea('iPhone 16 Pro'), [62, 0, 34, 0]);
});

test('changing hardware preserves the content, rotates in place and clears overlays for raw images', t => {
  function node() {
    return {
      dataset: {}, children: [], style: { setProperty(key, value) { this[key] = value; } },
      setAttribute(key, value) { this[key] = value; },
      querySelector(selector) { return this.children.find(el => selector === '.' + el.className); },
      append(...items) {
        this.children.push(...items);
        for (const item of items) item.remove = () => this.children.splice(this.children.indexOf(item), 1);
      }
    };
  }
  const outline = node(), frame = node(), viewport = node();
  outline.dataset.platform = 'swiftui';
  frame.parentElement = node();
  frame.append(viewport);
  const before = global.document;
  t.after(() => { if (before) global.document = before; else delete global.document; });
  global.document = {
    getElementById: name => ({ outline, frame })[name],
    createElement: node, createElementNS: node
  };
  apply('iPhone 16 Pro', false, false);
  assert.equal(frame.dataset.cutout, 'island');
  apply('Galaxy S23', false, false);
  assert.equal(frame.dataset.cutout, 'punch');
  assert.equal(frame.dataset.os, 'android');
  assert.equal(frame.children.length, 3);
  const shell = frame.querySelector('.hw-chassis');
  assert.equal(shell['aria-hidden'], 'true');
  assert.ok(!shell.querySelector('.hw-mute'));
  const navigation = frame.querySelector('.hw-ui').querySelector('.hw-nav');
  assert.equal(navigation.children.length, 3);
  apply('Galaxy S23', true, false);
  assert.equal(frame.dataset.rotated, 'true');
  assert.equal(frame.querySelector('.hw-chassis'), shell);
  assert.equal(frame.style['--hw-left'], '36px');
  apply('Galaxy S23', true, true);
  assert.equal(frame.dataset.os, 'none');
  assert.equal(frame.style['--hw-left'], '0px');
  assert.deepEqual(frame.children, [viewport]);
  apply('iPhone 13', false, false);
  assert.equal(frame.dataset.cutout, 'notch');
  apply('Custom', false, false);
  assert.deepEqual(frame.children, [viewport]);
});

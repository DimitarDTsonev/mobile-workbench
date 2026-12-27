'use strict';

// Logical portrait sizes for layout testing. See docs/devices.md for the
// Bulgarian operator selections and how to interpret the Android estimates.
(() => {
  const ios = { os: 'ios', cutout: 'island', keys: 'apple', nav: 'home', top: 62, bottom: 34, radius: 61, edge: 12, finish: '#b7ac9f' };
  const android = { os: 'android', cutout: 'punch', keys: 'right', nav: 'gesture', top: 36, bottom: 24, radius: 29, edge: 12, finish: '#92a0b0' };
  const galaxy = { ...android, nav: 'oneui', bottom: 44, finish: '#aab4bb' };
  const shapes = {
    island: ios,
    compact: { ...ios, cutout: 'compact' },
    notch: { ...ios, cutout: 'notch', top: 47, radius: 47, edge: 15 },
    se: { ...ios, cutout: 'button', nav: 'none', top: 20, bottom: 0, radius: 0, edge: 22, end: 91, outer: 59 },
    pad: { ...ios, cutout: 'tablet', keys: 'tablet', top: 24, bottom: 20, radius: 18, edge: 39, outer: 41 },
    galaxy,
    ultra: { ...galaxy, radius: 4, edge: 10, outer: 9, finish: '#afa9a1' },
    mid: { ...galaxy, keys: 'ridge', edge: 15, finish: '#9eabc3' },
    water: { ...galaxy, cutout: 'drop', top: 30, edge: 16, radius: 25, finish: '#748298' },
    fold: { ...galaxy, cutout: 'offset', radius: 15, edge: 18, top: 29, keys: 'fold' },
    underDisplay: { ...galaxy, cutout: 'hidden', radius: 15, edge: 18, top: 29, keys: 'fold' },
    flip: { ...galaxy, radius: 32, edge: 17, keys: 'flip', finish: '#b3a5cc' },
    android,
    pixel: { ...android, keys: 'pixel', top: 42, radius: 45, finish: '#a2b3aa' },
    drop: { ...android, cutout: 'drop', top: 30, radius: 26, edge: 16 },
    dual: { ...android, cutout: 'dual', top: 39, radius: 36, edge: 10, finish: '#d3ba95' },
    curved: { ...android, curved: true, radius: 34, edge: 9, finish: '#94afa8' },
    cmf: { ...android, keys: 'split', edge: 15, finish: '#ec792e' }
  };

  // Model, logical width and height, shell, optional radius, finish and
  // top inset. Each display variant gets its own entry when useful.
  const catalog = {
    Apple: [
      ['iPhone 18 Pro Max', 440, 956, 'compact', 64, '#a86f76'],
      ['iPhone 18 Pro', 402, 874, 'compact', 62, '#a86f76'],
      ['iPhone 17 Pro Max', 440, 956, 'island', 64, '#be713f'],
      ['iPhone 17 Pro', 402, 874, 'island', 62, '#be713f'],
      ['iPhone 17', 402, 874, 'island', 62, '#a6a4c3'],
      ['iPhone 17e', 390, 844, 'notch', 47, '#c6a9a9'],
      ['iPhone Air', 420, 912, 'island', 65, '#b7cde2', 68],
      ['iPhone 16 Pro Max', 440, 956, 'island', 64],
      ['iPhone 16 Pro', 402, 874, 'island'],
      ['iPhone 16 Plus', 430, 932, 'island', 56, '#89b6b0', 59],
      ['iPhone 16', 393, 852, 'island', 55, '#8591c9', 59],
      ['iPhone 16e', 390, 844, 'notch'],
      ['iPhone 15 Pro Max', 430, 932, 'island', 56, '#758298', 59],
      ['iPhone 15 Pro', 393, 852, 'island', 55, '#758298', 59],
      ['iPhone 15 Plus', 430, 932, 'island', 56, '#c2d4d7', 59],
      ['iPhone 15', 393, 852, 'island', 55, '#d4afb5', 59],
      ['iPhone 14 Pro Max', 430, 932, 'island', 55, '#968ba1', 59],
      ['iPhone 14 Pro', 393, 852, 'island', 55, '#968ba1', 59],
      ['iPhone 14 Plus', 428, 926, 'notch'],
      ['iPhone 14', 390, 844, 'notch', 47, '#b9c9dd'],
      ['iPhone 13 Pro Max', 428, 926, 'notch', 47, '#91acc5'],
      ['iPhone 13 Pro', 390, 844, 'notch', 47, '#91acc5'],
      ['iPhone 13', 390, 844, 'notch', 47, '#7795ad'],
      ['iPhone 13 mini', 375, 812, 'notch', 48, '#7795ad', 50],
      ['iPhone 12', 390, 844, 'notch', 44, '#6d839a'],
      ['iPhone 11', 414, 896, 'notch', 41, '#79818c', 48],
      ['iPhone SE (3)', 375, 667, 'se'],
      ['iPad mini (6)', 744, 1133, 'pad']
    ],
    Samsung: [
      ['Galaxy S26 Ultra', 412, 893, 'galaxy', 27, '#b2a7c7'],
      ['Galaxy S26+', 412, 893, 'galaxy', 37],
      ['Galaxy S26', 360, 780, 'galaxy', 35],
      ['Galaxy S25 Ultra', 412, 893, 'galaxy', 17, '#b3b0a7'],
      ['Galaxy S25+', 412, 893, 'galaxy', 34],
      ['Galaxy S25', 360, 780, 'galaxy', 33, '#889aab'],
      ['Galaxy S25 Edge', 412, 893, 'galaxy', 34],
      ['Galaxy S25 FE', 384, 832, 'galaxy', 34],
      ['Galaxy S24 Ultra', 384, 832, 'ultra'],
      ['Galaxy S24+', 412, 893, 'galaxy', 32],
      ['Galaxy S24', 384, 832, 'galaxy', 32, '#baaec2'],
      ['Galaxy S24 FE', 384, 832, 'galaxy', 32, '#94adb9'],
      ['Galaxy S23 Ultra', 384, 824, 'ultra'],
      ['Galaxy S23+', 384, 832, 'galaxy', 31],
      ['Galaxy S23', 360, 780, 'galaxy', 29, '#9ba7a0'],
      ['Galaxy S23 FE', 360, 780, 'galaxy', 29],
      ['Galaxy S22', 360, 780, 'galaxy', 28],
      ['Galaxy A57 5G', 384, 832, 'mid', 34],
      ['Galaxy A56 5G', 384, 832, 'mid', 34, '#8a9b91'],
      ['Galaxy A55 5G', 384, 832, 'mid', 32],
      ['Galaxy A54 5G', 384, 832, 'galaxy', 31, '#ada1be'],
      ['Galaxy A37 5G', 384, 832, 'mid', 33],
      ['Galaxy A36 5G', 384, 832, 'mid', 32],
      ['Galaxy A35 5G', 384, 832, 'mid', 31],
      ['Galaxy A34 5G', 384, 832, 'water'],
      ['Galaxy A27 5G', 384, 832, 'mid'],
      ['Galaxy A26 5G', 384, 832, 'water'],
      ['Galaxy A25 5G', 384, 832, 'water'],
      ['Galaxy A20e', 360, 780, 'water'],
      ['Galaxy A17 5G', 384, 832, 'water'],
      ['Galaxy A16 5G', 384, 832, 'water'],
      ['Galaxy A16', 384, 832, 'water'],
      ['Galaxy A15 5G', 384, 832, 'water'],
      ['Galaxy A15', 384, 832, 'water'],
      ['Galaxy A14', 384, 853, 'water'],
      ['Galaxy A07', 360, 800, 'water'],
      ['Galaxy A06', 360, 800, 'water'],
      ['Galaxy A05s', 360, 800, 'water'],
      ['Galaxy Z Flip7', 384, 896, 'flip'],
      ['Galaxy Z Flip6', 360, 880, 'flip'],
      ['Galaxy Z Fold7 · Cover', 384, 896, 'galaxy', 22],
      ['Galaxy Z Fold7 · Open', 700, 777, 'fold'],
      ['Galaxy Z Fold6 · Cover', 344, 845, 'galaxy', 16],
      ['Galaxy Z Fold6 · Open', 660, 768, 'underDisplay']
    ],
    Xiaomi: [
      ['Xiaomi 17', 393, 853, 'android', 37],
      ['Xiaomi 15T Pro', 400, 866, 'android', 33],
      ['Xiaomi 15T', 400, 866, 'android', 33],
      ['Xiaomi 15', 393, 874, 'android', 32],
      ['Xiaomi 14T Pro', 393, 874, 'android', 28],
      ['Xiaomi 14T', 393, 874, 'android', 28],
      ['Xiaomi 14', 393, 874, 'android', 30],
      ['Redmi Note 15 Pro+ 5G', 400, 866, 'curved'],
      ['Redmi Note 15 Pro 5G', 400, 866, 'android', 31],
      ['Redmi Note 15 5G', 393, 871, 'curved'],
      ['Redmi Note 14 Pro+ 5G', 393, 874, 'curved'],
      ['Redmi Note 14 Pro 5G', 393, 874, 'curved'],
      ['Redmi Note 14 Pro', 393, 873, 'curved'],
      ['Redmi Note 14 5G', 393, 873, 'android'],
      ['Redmi Note 14', 393, 873, 'android'],
      ['Redmi Note 13 Pro+ 5G', 393, 874, 'curved'],
      ['Redmi Note 13 Pro 5G', 393, 874, 'android'],
      ['Redmi Note 13 Pro', 393, 873, 'android'],
      ['Redmi Note 13', 393, 873, 'android'],
      ['Redmi 15', 393, 853, 'android', 31],
      ['Redmi 15C', 360, 800, 'drop'],
      ['Redmi 14C', 360, 820, 'drop'],
      ['Redmi 13', 393, 895, 'android', 27],
      ['Redmi 13C', 360, 800, 'drop'],
      ['Redmi A7 Pro', 360, 800, 'drop'],
      ['Redmi A5', 360, 820, 'drop'],
      ['Redmi A3', 360, 825, 'drop'],
      ['POCO X7 Pro', 393, 874, 'android', 31, '#b2a065'],
      ['POCO X6 Pro', 393, 874, 'android', 28, '#b2a065']
    ],
    HONOR: [
      ['HONOR Magic8 Pro', 400, 865, 'dual'],
      ['HONOR Magic8 Lite 5G', 400, 880, 'android', 36, '#a1ad9b'],
      ['HONOR Magic7 Pro', 400, 865, 'dual'],
      ['HONOR Magic7 Lite', 400, 884, 'dual'],
      ['HONOR Magic6 Pro', 400, 865, 'dual'],
      ['HONOR Magic6 Lite', 400, 884, 'curved'],
      ['HONOR 400 Pro', 393, 866, 'dual'],
      ['HONOR 400', 393, 866, 'android'],
      ['HONOR 400 Lite', 393, 878, 'dual'],
      ['HONOR 200 Pro', 393, 868, 'dual'],
      ['HONOR 200', 393, 866, 'curved'],
      ['HONOR 200 Lite', 393, 878, 'dual'],
      ['HONOR 90', 400, 889, 'curved'],
      ['HONOR X8b', 393, 878, 'dual'],
      ['HONOR X7c', 360, 805, 'android'],
      ['HONOR X6b', 360, 806, 'drop']
    ],
    Motorola: [
      ['Edge 60 Pro', 400, 889, 'curved'],
      ['Edge 60 Fusion', 400, 889, 'curved'],
      ['Edge 50 Fusion', 400, 889, 'curved'],
      ['Edge 50 Neo', 393, 874, 'android', 33, '#b56e5b'],
      ['Moto G86 5G', 400, 889, 'android'],
      ['Moto G85 5G', 400, 889, 'curved'],
      ['Moto G84 5G', 400, 889, 'android'],
      ['Moto G75 5G', 400, 884, 'android'],
      ['Moto G55 5G', 400, 889, 'android'],
      ['Moto G54 5G', 400, 889, 'android'],
      ['Moto G34 5G', 360, 800, 'android'],
      ['Moto G15', 393, 874, 'android']
    ],
    Google: [
      ['Pixel 10 Pro XL', 448, 998, 'pixel', 54],
      ['Pixel 10 Pro', 427, 952, 'pixel', 52],
      ['Pixel 10', 412, 923, 'pixel', 51],
      ['Pixel 9 Pro XL', 448, 998, 'pixel', 53],
      ['Pixel 9 Pro', 427, 952, 'pixel', 52],
      ['Pixel 9', 412, 923, 'pixel', 51],
      ['Pixel 9a', 412, 923, 'pixel', 47],
      ['Pixel 8 Pro', 448, 998, 'pixel', 39],
      ['Pixel 8', 412, 915, 'pixel'],
      ['Pixel 8a', 412, 915, 'pixel', 48],
      ['Pixel 7', 412, 915, 'pixel', 28]
    ],
    Huawei: [
      ['Huawei Pura 80 Pro', 400, 856, 'curved'],
      ['Huawei Pura 70 Pro', 400, 893, 'curved'],
      ['Huawei nova 12 SE', 393, 873, 'android']
    ],
    OPPO: [
      ['OPPO Reno13 F 5G', 393, 873, 'android'],
      ['OPPO A5 Pro 5G', 360, 802, 'android'],
      ['OPPO A40', 360, 802, 'android']
    ],
    realme: [
      ['realme 14 Pro+', 400, 889, 'curved'],
      ['realme C75', 393, 873, 'android'],
      ['realme C67', 393, 873, 'android']
    ],
    Infinix: [['Infinix Note 40 Pro', 393, 887, 'curved']],
    CMF: [['CMF Phone 1 5G', 393, 873, 'cmf']]
  };

  const profiles = Object.create(null);
  const devices = Object.create(null);
  const groups = {};
  for (const [brand, entries] of Object.entries(catalog)) {
    groups[brand] = entries.map(([name, width, height, shape, radius, finish, top]) => {
      const base = shapes[shape];
      profiles[name] = {
        ...base, brand, width, height, radius: radius ?? base.radius, finish: finish || base.finish,
        top: top || base.top, end: base.end ?? base.edge,
        outer: base.outer ?? ((radius ?? base.radius) + base.edge)
      };
      devices[name] = [width, height];
      return name;
    });
  }
  devices.Custom = null;

  // Extra space outside the logical screen, also used to calculate Fit zoom.
  function insets(name, rotated, captured) {
    const profile = !captured && profiles[name];
    if (!profile) return [0, 0];
    const pixels = [2 * profile.edge, 2 * profile.end];
    return rotated ? pixels.reverse() : pixels;
  }

  // Safe bounds in CSS pixels. Landscape rotates hardware counterclockwise
  // while keeping the app upright and the status icons horizontal.
  function safeArea(name, rotated, captured) {
    const profile = !captured && profiles[name];
    if (!profile) return [0, 0, 0, 0];
    if (!rotated || profile.cutout === 'tablet') return [profile.top, 0, profile.bottom, 0];
    if (profile.os === 'ios') {
      if (profile.cutout === 'button') return [0, 0, 0, 0];
      return [0, profile.top, 21, profile.top];
    }
    return [26, Math.ceil(profile.radius / 2), profile.bottom, profile.top];
  }

  function part(className, text) {
    const node = document.createElement('div');
    node.className = 'hw-' + className;
    if (text) node.textContent = text;
    return node;
  }

  // Drawn locally so no fonts, images, libraries or tracking requests are
  // involved in changing devices. All status icons and numbers are static.
  function signal(ios) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', ios ? '0 0 74 16' : '0 0 48 16');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', ios ? [
      'M1 10h3v4H1zM5 8h3v6H5zM9 5h3v9H9zM13 2h3v12h-3z',
      'M21 5Q31 -3 41 5L39 7Q31 1 23 7ZM24 8Q31 3 38 8L36 10Q31 7 26 10ZM27 11Q31 9 35 11L31 15Z',
      'M50 1h16q4 0 4 4v6q0 4-4 4H50q-4 0-4-4V5q0-4 4-4M50 2q-3 0-3 3v6q0 3 3 3h16q3 0 3-3V5q0-3-3-3Z',
      'M50 3h16q2 0 2 2v6q0 2-2 2H50q-2 0-2-2V5q0-2 2-2M71 5v6q4-3 0-6'
    ].join(' ') : 'M1 5Q9 -1 17 5L9 15ZM17 14 30 1v13ZM37 3h2V1h4v2h2v12h-8Z');
    svg.append(path);
    return svg;
  }

  function hardware(profile) {
    const chassis = part('chassis');
    chassis.setAttribute('aria-hidden', 'true');
    chassis.append(part('rail'), part('power'), part('volume'), part('speaker'), part('camera'));
    if (profile.keys === 'apple') chassis.append(part('mute'), part('lower'));
    if (profile.cutout === 'button') chassis.append(part('touch'));
    if (profile.curved) chassis.append(part('curve'));
    if (['fold', 'flip'].includes(profile.keys)) chassis.append(part('hinge'));
    return chassis;
  }

  function systemBars(profile) {
    const ios = profile.os === 'ios';
    const ui = part('ui');
    ui.setAttribute('aria-hidden', 'true');
    const bar = part('status');
    const clock = part('clock', ios ? '9:41' : '10:24');
    bar.append(clock, signal(ios));
    if (profile.nav === 'oneui') bar.append(part('charge', '89%'));
    const nav = part('nav');
    if (profile.nav === 'oneui') nav.append(part('recent'), part('home'), part('back'));
    else if (profile.nav !== 'none') nav.append(part('gesture'));
    ui.append(bar, nav);
    return ui;
  }

  function apply(name, rotated, captured, target, preview) {
    const frame = target || document.getElementById('frame');
    const profile = !captured && profiles[name];
    const selected = profile ? name : '';
    const live = document.getElementById('swiftLive');
    const outline = target ? preview : live && !live.hidden ? live : document.getElementById('outline');
    const native = !!outline && !outline.hidden && !captured;
    frame.style.setProperty('--hw-fg', native ? outline.style.color || '#17191e' : '#17191e');
    frame.style.setProperty('--hw-bg', native ? outline.style.backgroundColor || 'white' : '#fafafa');
    // Resizing, zoom and live edits keep the same DOM, including the iframe.
    if (frame.dataset.model === selected && frame.dataset.rotated === String(!!rotated)) return;
    if (frame.dataset.model !== selected) {
      frame.querySelector('.hw-chassis')?.remove();
      frame.querySelector('.hw-ui')?.remove();
      if (profile) frame.append(hardware(profile), systemBars(profile));
    }
    Object.assign(frame.dataset, {
      model: selected, rotated: String(!!rotated), os: profile?.os || 'none',
      cutout: profile?.cutout || 'none', keys: profile?.keys || 'none',
      brand: profile?.brand || '', navigation: profile?.nav || 'none'
    });
    const [x, y] = insets(name, rotated, captured);
    const [top, right, bottom, left] = safeArea(name, rotated, captured);
    const px = {
      x: x / 2, y: y / 2, top, right, bottom, left, radius: profile?.radius ?? 0,
      edge: profile?.edge ?? 0, end: profile?.end ?? 0, outer: profile?.outer ?? 0,
      width: profile ? profile.width + profile.edge * 2 : 0,
      height: profile ? profile.height + profile.end * 2 : 0
    };
    for (const [key, value] of Object.entries(px)) frame.style.setProperty('--hw-' + key, value + 'px');
    frame.style.setProperty('--hw-metal', profile?.finish || 'transparent');
    const corners = profile ? [px.width, px.height].map(side => 100 * px.outer / side + '%') : ['0', '0'];
    frame.parentElement.style.setProperty('--hw-corners', (rotated ? corners.reverse() : corners).join(' / '));
  }

  const api = { devices, groups, profiles, apply, insets, safeArea };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.handsets = api;
})();

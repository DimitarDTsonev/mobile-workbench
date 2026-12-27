'use strict';

(() => {
  const t = (en, bg) => document.documentElement.lang === 'bg' ? bg : en;
  const byId = id => document.getElementById(id);
  const target = byId('swiftLive');
  const status = byId('status');
  const message = byId('message');
  const restart = byId('restart');
  byId('title').textContent = t('SwiftUI · Browser preview', 'SwiftUI · Преглед в браузъра');
  const home = !!document.querySelector('meta[name="mw-home-screen"][content="enabled"]');
  if (home) {
    document.body.classList.add('home-enabled');
    const standalone = navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
    byId('title').textContent = document.title;
    if (standalone) {
      document.body.classList.add('home-standalone');
      document.querySelector('header').hidden = byId('notice').hidden = true;
    } else {
      const guide = byId('homeGuide');
      const dismiss = byId('dismissGuide');
      byId('guideTitle').textContent = t('Open from your Home Screen', 'Отвори от началния екран');
      byId('guideShare').textContent = t('In Safari, tap Share → Add to Home Screen.',
        'В Safari избери Споделяне → Добави към началния екран.');
      byId('guideOpen').textContent = t('Turn on Open as Web App if shown, then tap Add.',
        'Включи „Отвори като уеб приложение“, ако го виждаш, и избери „Добави“.');
      byId('guideLaunch').textContent = t('Tap the new icon to open without the Safari bar.',
        'Докосни новата икона за изглед без лентата на Safari.');
      byId('guideNetwork').textContent = t('Keep Wi-Fi sharing active in VS Code.',
        'Остави споделянето по Wi-Fi включено във VS Code.');
      dismiss.setAttribute('aria-label', t('Close instructions', 'Затвори указанията'));
      dismiss.onclick = () => {
        guide.hidden = true;
        document.body.classList.remove('home-intro');
      };
      guide.hidden = false;
      document.body.classList.add('home-intro');
    }
  }
  byId('notice').textContent = t('Unencrypted HTTP · Use sample data only', 'HTTP без криптиране · Само примерни данни');
  restart.title = t('Restart preview', 'Започни отначало');
  restart.setAttribute('aria-label', restart.title);
  restart.onclick = () => location.reload();

  let events, key;
  let queue = Promise.resolve();
  function show(state, label, details = '') {
    status.dataset.state = state;
    if (status.textContent !== label) status.textContent = label;
    message.hidden = !details;
    message.textContent = details;
    if (details) {
      key = undefined;
      window.clearSwiftLive(target);
    }
  }

  function disconnected() {
    if (home) {
      if (byId('retry')) return;
      show('error', t('Offline', 'Офлайн'),
        t('Check Wi-Fi and resume Home Screen sharing for this project in VS Code. If the address changed, scan the new QR code and add the icon again.',
          'Провери Wi-Fi и поднови споделянето за началния екран за този проект във VS Code. При сменен адрес сканирай новия QR код и добави иконата отново.'));
      const retry = document.createElement('button');
      retry.id = 'retry';
      retry.type = 'button';
      retry.textContent = t('Reconnect', 'Свържи отново');
      retry.onclick = connect;
      message.append(retry);
      return;
    }
    show('error', t('Offline', 'Офлайн'),
      t('Check Wi-Fi and scan the current QR code in VS Code to reconnect.',
        'Провери Wi-Fi и сканирай текущия QR код във VS Code за нова връзка.'));
  }

  function dispatch(id, value) {
    // Preserve the order of keystrokes, taps and drag events over Wi-Fi.
    const current = key;
    queue = queue.then(async () => {
      if (!current || current !== key) return;
      const response = await fetch('input', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: current, id, value })
      });
      if (!response.ok && response.status !== 403) throw Error();
    }).catch(() => {
      if (current !== key) return;
      events.close();
      disconnected();
    });
  }

  function connect() {
    events?.close();
    show('wait', t('Connecting', 'Свързване'), t('Opening preview…', 'Зареждане на прегледа…'));
    events = new EventSource('events');
    events.onerror = disconnected;
    events.onmessage = event => {
      const data = JSON.parse(event.data);
      if (data.stopped) {
        events.close();
        disconnected();
      } else if (data.unsupported) {
        show('error', t('Paused', 'Пауза'), t('Open Local Run in VS Code to see what needs fixing. Save the Swift file to try again.',
          'Отвори локалния преглед във VS Code за подробности. Запази Swift файла за нов опит.'));
      } else if (data.frame) {
        if (key !== data.key) window.clearSwiftLive(target);
        key = data.key;
        show('live', t('Live', 'На живо'));
        window.drawSwiftLive(target, data.frame, dispatch);
      }
    };
  }
  window.addEventListener('pagehide', () => { key = undefined; events.close(); });
  window.addEventListener('pageshow', event => { if (event.persisted) connect(); });
  connect();
})();

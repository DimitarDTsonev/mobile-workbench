'use strict';

let deliveryPlatform;
function renderDelivery(data, switched) {
  const root = $('#deviceDashboard');
  if (!data.delivery) return;
  const { hardware, delivery, share, kind, sample, loose, host, home } = data;
  const say = (en, bg) => data.language === 'bg' ? bg : en;
  if (switched || !deliveryPlatform) deliveryPlatform = kind === 'compose' ? 'android' : 'ios';
  if (data.tab === 'devices' && switched !== undefined && ['ios','android'].includes(data.devicePlatform)) deliveryPlatform = data.devicePlatform;
  const platform = deliveryPlatform;
  const ios = platform === 'ios', mac = host === 'darwin';
  const deviceName = ios ? 'iPhone' : 'Android';
  const project = ios ? ['swiftui', 'flutter'].includes(kind) : ['compose', 'flutter'].includes(kind);
  const pkg = delivery.packages[platform];
  const format = ios ? 'IPA' : 'APK';
  const cloud = delivery.cloud;
  const active = root.contains(document.activeElement) ? document.activeElement.dataset.control : '';
  const position = $('#devices').scrollTop;
  const wasSharing = !!root.querySelector('.transfer');
  const historyOpen = root.querySelector('.d-history')?.open;
  root.replaceChildren();
  function add(parent, tag, label, cls) {
    const node = element(tag, label, cls);
    parent.append(node);
    return node;
  }
  const note = (node, label) => add(node, 'p', label);
  const row = node => add(node, 'div', '', 'd-actions');
  const card = (parent, title, cls = '') => {
    const node = add(parent, 'div', '', 'd-card ' + cls);
    add(node, 'h2', title);
    return node;
  };
  function button(node, label, action, key, cls, disabled = false) {
    const el = add(node, 'button', label, cls);
    el.dataset.control = [action, key?.action || key, key?.step, key?.result, key?.id].filter(Boolean).join('-');
    el.disabled = disabled || (!!delivery.busy && !['stop', 'copy', 'switch', 'nav'].includes(action));
    el.onclick = () => {
      if (action === 'switch') {
        deliveryPlatform = key;
        renderDelivery(data);
        root.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
      } else if (action === 'nav') navigate(key);
      else post(action, key);
    };
    return el;
  }
  const send = (target, label, action, cls, disabled) => button(target, label, 'delivery', { action, platform }, cls, disabled);
  const hw = (target, label, action, id, cls) => button(target, label, 'hardware', { action, platform, id }, cls);

  const head = add(root, 'div', '', 'd-head');
  const title = add(head, 'div');
  add(title, 'div', [stacks[kind]?.title || kind.toUpperCase(), data.name, sample && say('Demo', 'Демо')].filter(Boolean).join('  /  '), 'overline');
  add(title, 'h1', say('Test on phone', 'Тест на телефон'));
  const toggle = add(head, 'div', '', 'd-toggle');
  for (const [id, label] of [['ios', 'iPhone'], ['android', 'Android']]) {
    const el = button(toggle, label, 'switch', id);
    el.setAttribute('aria-pressed', String(id === platform));
    el.prepend(element('i'));
  }
  if (hardware.live) {
    const strip = add(root, 'div', '', 'd-live-log');
    const info = add(strip, 'div');
    add(info, 'strong', say('Live Logcat', 'Logcat на живо'), 'd-good');
    add(info, 'p', hardware.live.app + ' · ' + hardware.live.level + (hardware.live.filtered ? say(' · Filtered', ' · С филтър') : '') +
      say(' · See Output', ' · Виж Output'));
    const stop = button(strip, say('Stop Logcat', 'Спри Logcat'), 'hardware', { action: 'stopLogs', platform: 'android' }, 'accent');
    stop.disabled = false;
  }
  if (share) {
    const transfer = add(root, 'div', '', 'd-card transfer');
    const profile = !!share.profileQr;
    const code = add(transfer, 'img');
    code.alt = profile ? say('QR code for the iPhone icon profile', 'QR код за профила с икона за iPhone') :
      say('Scan with the phone camera', 'Сканирай с камерата на телефона');
    code.src = share.profileQr || share.qr;
    const info = add(transfer, 'div');
    add(info, 'div', say('Wi-Fi sharing until ', 'Споделяне по Wi-Fi до ') +
      new Date(share.expires).toLocaleTimeString(say('en-GB', 'bg-BG'), { hour: '2-digit', minute: '2-digit' }), 'd-good');
    add(info, 'h2', profile ? 'Mobile Workbench · ' + share.name : share.name || say('Live preview', 'Преглед на живо'));
    if (profile) {
      note(info, say('One removable icon · Unsigned iPhone profile', 'Една икона, която можеш да премахнеш · Неподписан профил за iPhone'));
      if (share.resumed) note(info, say('Already added an icon manually in Safari? Remove that icon first to avoid a duplicate.',
        'Ако вече си добавил иконата ръчно от Safari, първо я премахни, за да не се дублира.'));
      const instructions = add(info, 'ol', '', 'd-instructions');
      add(instructions, 'li', say('Scan on the same trusted Wi-Fi. Open in Safari and allow the profile download.',
        'Сканирай в същата доверена Wi-Fi мрежа. Отвори в Safari и разреши изтеглянето на профила.'));
      add(instructions, 'li', say('Open Settings → Profile Downloaded within 8 minutes.',
        'До 8 минути отвори Настройки → Изтеглен профил.'));
      add(instructions, 'li', say('Tap Install only if the details show one Web Clip with the address below and no other settings.',
        'Избери „Инсталирай“ само ако в детайлите има един Web Clip с адреса по-долу и няма други настройки.'));
    } else if (share.home && share.resumed) {
      add(info, 'strong', say('Tap the saved icon to reconnect. Scan only if you need to add it again.',
        'Докосни запазената икона. Сканирай само ако трябва да я добавиш отново.'), 'd-good');
    } else {
      note(info, say('Scan with Camera on the same trusted Wi-Fi. ', 'Сканирай с камерата в същата доверена Wi-Fi мрежа. ') +
        (share.kind === 'package' ? say('Open the link to download the package.', 'Отвори адреса, за да изтеглиш пакета.') :
          say('Open the link in your browser.', 'Отвори адреса в браузъра.')));
      if (share.home) {
        const instructions = add(info, 'ol', '', 'd-instructions');
        add(instructions, 'li', say('In Safari, tap Share → Add to Home Screen.', 'В Safari избери Споделяне → Добави към началния екран.'));
        add(instructions, 'li', say('Enable Open as Web App if shown, then tap Add.', 'Включи „Отвори като уеб приложение“, ако го виждаш, после избери „Добави“.'));
        add(instructions, 'li', say('Launch from the icon to hide the address bar while scrolling.', 'Стартирай от иконата за преглед без адресна лента при скролване.'));
      }
    }
    add(info, 'code', share.url);
    if (share.home) {
      note(info, say('Keep sharing active. After 30 minutes use Resume app to enable the same icon again.',
        'Остави споделянето включено. След 30 минути използвай „Поднови връзката“ за същата икона.'));
    }
    if (share.kind === 'swift') add(info, 'small', say('Connected previews · ', 'Свързани прегледи · ') + share.viewers);
    if (share.kind === 'package') add(info, 'small', say('Full downloads · ', 'Пълни изтегляния · ') + share.downloads);
    const buttons = row(info);
    if (profile) button(buttons, say('Copy profile link', 'Копирай адреса на профила'), 'copy', 'profile');
    else button(buttons, say('Copy link', 'Копирай адреса'), 'copy');
    button(buttons, say('Stop sharing', 'Спри споделянето'), 'stop', undefined, 'accent');
  }
  const grid = add(root, 'div', '', 'd-grid');
  const main = add(grid, 'div', '', 'd-column');
  const side = add(grid, 'div', '', 'd-column');
  const swift = kind === 'swiftui';
  if (ios && home && !share) {
    const box = add(main, 'div', '', 'd-card d-home');
    const summary = add(box, 'div', '', 'd-home-summary');
    const tile = add(summary, 'div', '', 'd-app-tile');
    const icon = add(tile, 'img');
    icon.src = home.icon || $('.brand img').src;
    icon.alt = '';
    add(tile, 'span', home.name).title = home.name;
    const caption = add(summary, 'div');
    add(caption, 'h2', say('Home Screen app', 'Приложение на началния екран'));
    note(caption, home.saved ?
      say('Resume sharing and tap the saved icon. Use the profile QR only to install or update the icon.',
        'Поднови връзката и докосни запазената икона. Използвай QR кода за профил само за инсталиране или промяна на иконата.') :
      say('Install one icon with a profile in iPhone Settings, or add it manually with Safari. Choose one method.',
        'Инсталирай една икона с профил в настройките на iPhone или я добави ръчно от Safari. Избери само един начин.'));
    const actions = row(box);
    if (home.saved) button(actions, say('Resume app', 'Поднови връзката'), 'home', 'share', 'primary');
    button(actions, say('Icon profile QR', 'QR за профил с икона'), 'home', 'profile', home.saved ? 'accent' : 'primary');
    if (!home.saved) button(actions, say('Home Screen QR', 'QR за началния екран'), 'home', 'share');
    button(actions, say('Rename', 'Преименувай'), 'home', 'name');
    button(actions, say('Choose PNG', 'Избери PNG'), 'home', 'icon');
    if (home.custom || home.name !== data.name) button(actions, say('Reset style', 'Върни стила'), 'home', 'reset');
    if (home.saved) button(actions, say('Forget link', 'Забрави връзката'), 'home', 'forget');
    add(box, 'small', say('Live over Wi-Fi · Keep VS Code running · 30 min per session',
      'На живо по Wi-Fi · Остави VS Code отворен · 30 мин на сесия'));
  }
  if (!share && (swift || ['web', 'demo'].includes(kind))) {
    const live = card(main, say('Live preview', 'Преглед на живо'), 'd-live');
    add(live, 'div', '', 'd-waves').append(element('i'));
    note(live, swift ? say('Try supported SwiftUI controls in the browser. Save a Swift file to refresh the screen. Native iOS APIs require a build.',
      'Пробвай поддържаните SwiftUI контроли в браузъра. Запиши Swift файла за обновяване на екрана. Системните функции на iOS изискват компилация.') :
      say('Open the web project in a browser on the same Wi-Fi.', 'Отвори уеб проекта през браузър в същата Wi-Fi мрежа.'));
    const buttons = row(live);
    button(buttons, say('Show QR code', 'Покажи QR код'), 'phonePreview', swift ? 'swift' : 'web', 'primary');
    add(buttons, 'small', say('Wi-Fi · 30 min', 'Wi-Fi · 30 мин'));
  } else if (kind === 'expo') {
    const expo = card(main, 'Expo Go');
    note(expo, say('Start Expo in Studio, then scan its terminal QR code on the same network.', 'Стартирай Expo от студиото и сканирай QR кода от терминала в същата мрежа.'));
    button(row(expo), say('Open Studio', 'Към студиото'), 'nav', 'preview', 'primary');
  }

  function step(target, number, title, ready, current) {
    const item = add(target, 'div', '', 'd-step' + (ready ? ' done' : current ? ' current' : ''));
    add(item, 'span', ready ? '✓' : String(number));
    const box = add(item, 'div');
    add(box, 'strong', title);
    return box;
  }
  const build = card(main, say('Build for ', 'Компилация за ') + deviceName);
  if (!project || sample || loose) {
    const stack = project ? kind : ios ? 'swiftui' : 'compose';
    note(build, (sample && project) ? say('Create an editable copy of this demo to compile it. You can also open an existing project.',
      'Направи копие на демото за редакция и компилация или отвори свой проект.') :
      (ios ? say('Open a SwiftUI or Flutter project for an iPhone build.', 'Отвори проект със SwiftUI или Flutter за компилация за iPhone.') :
        say('Open a Compose or Flutter project for an Android build.', 'Отвори проект с Compose или Flutter за компилация за Android.')));
    const buttons = row(build);
    button(buttons, say('Create ', 'Създай ') + stacks[stack].title + ' ' + say('demo', 'демо'), 'new', stack, 'accent');
    button(buttons, say('Open ', 'Отвори ') + stacks[stack].title, 'attach', stack);
    button(buttons, say('Projects', 'Проекти'), 'nav', 'projects');
  } else if (ios && cloud) {
    const connected = Boolean(cloud.repository);
    const success = cloud.status === 'success';
    const statuses = {
      queued: say('Queued', 'На опашка'), in_progress: say('Building', 'Компилира се'), success: say('Build succeeded', 'Успешна компилация'),
      failure: say('Build failed', 'Неуспешна компилация'), cancelled: say('Cancelled', 'Отменена'), waiting: say('Waiting', 'Изчакване')
    };
    note(build, say('Cloud build · GitHub Actions on macOS produces an unsigned IPA. Check your included minutes and billing first.',
      'Облачна компилация · GitHub Actions на macOS създава неподписан IPA файл. Провери включените минути и цените.'));
    if (mac && swift) button(row(build), say('Build and sign in Xcode', 'Компилирай и подпиши в Xcode'), 'runtime', 'xcode', 'accent');
    const prepare = step(build, 1, say('Device workflow', 'Конфигурация за iPhone'), cloud.workflow, !cloud.workflow);
    button(row(prepare), cloud.workflow ? say('View workflow', 'Виж конфигурацията') : say('Prepare workflow', 'Подготви конфигурация'), 'cloud', 'prepare', cloud.workflow ? '' : 'accent');
    const source = step(build, 2, say('Project on GitHub', 'Проект в GitHub'), connected, cloud.workflow);
    if (connected) add(source, 'code', [cloud.repository, cloud.branch, cloud.revision].filter(Boolean).join(' · '));
    note(source, say('Review saved files before each upload, or push your own changes with Git.', 'Прегледай записаните файлове преди всяко качване или качи промените си чрез Git.'));
    const repoButtons = row(source);
    button(repoButtons, say('Review & upload', 'Преглед и качване'), 'cloud', 'publish', cloud.workflow ? 'accent' : '', !cloud.workflow);
    button(repoButtons, connected ? say('Change repository', 'Смени хранилището') : say('Connect existing', 'Свържи хранилище'), 'cloud', 'connect');
    const run = step(build, 3, say('Run cloud build', 'Облачна компилация'), success, connected);
    if (cloud.status) add(run, 'code', (statuses[cloud.status] || cloud.status) + (cloud.runId ? ' · #' + cloud.runId : ''), success ? 'd-good' : '');
    const buttons = row(run);
    button(buttons, say('Build IPA', 'Компилирай IPA'), 'cloud', 'dispatch', connected && !success ? 'primary' : '', !connected);
    button(buttons, say('Check status', 'Провери статуса'), 'cloud', 'status', '', !connected);
    if (connected) button(buttons, 'GitHub ↗', 'cloud', 'browser');
    const download = step(build, 4, say('Save unsigned IPA', 'Запази неподписания IPA файл'), pkg?.source === 'cloud', success);
    button(row(download), say('Download IPA', 'Изтегли IPA'), 'cloud', 'download', success ? 'primary' : '', !success);
    if (delivery.busy) add(build, 'p', say('Waiting for confirmation or GitHub…', 'Изчаква се потвърждение или отговор от GitHub…'), 'd-good').role = 'status';
  } else if (!ios) {
    const status = {
      running: say('Building in Terminal…', 'Компилация в терминала…'), locating: say('Checking output…', 'Проверка на файла…'),
      failed: say('Build stopped. Check the task output in Terminal.', 'Компилацията спря. Провери изхода в терминала.'),
      missing: say('Task completed. Choose the APK from your output folder.', 'Задачата завърши. Избери APK от изходната папка.'),
      ready: say('Build succeeded · APK selected', 'Успешна компилация · APK е избран')
    };
    note(build, say('Build a debug APK locally. Install it using a QR code or choose a connected device below.', 'Компилирай локално дебъг APK. Инсталирай го чрез QR код или избери свързано устройство.'));
    if (delivery.build) add(build, 'code', status[delivery.build], delivery.build === 'ready' ? 'd-good' : '').role = 'status';
    const buttons = row(build);
    send(buttons, say('Build APK', 'Компилирай APK'), 'build', 'primary', ['running', 'locating'].includes(delivery.build));
    if (kind === 'flutter' || !data.hasWrapper) button(buttons, kind === 'flutter' ? 'flutter create' : 'Gradle wrapper', 'runtime', 'bootstrap');
    button(buttons, say('Setup', 'Настройка'), 'nav', 'setup');
  }

  const file = card(main, say('Send to ', 'Изпрати до ') + deviceName);
  if (pkg) {
    add(file, 'code', pkg.name + ' · ' + (pkg.size / 1048576).toFixed(2) + ' MiB');
    note(file, ios ? say('Scan, download and save to Files. Sign the package before opening it as an app.', 'Сканирай, изтегли и запази във Files. Подпиши пакета преди стартиране като приложение.') :
      say('Scan, download and open the APK. Confirm installation on Android.', 'Сканирай, изтегли и отвори APK. Потвърди инсталирането в Android.'));
    if (share) note(file, say('Stop the current share to create another link.', 'Спри текущото споделяне за нов адрес.'));
  } else note(file, say('You can also choose a package you built elsewhere.', 'Можеш да избереш и вече компилиран пакет.'));
  const files = row(file);
  if (pkg) send(files, say('Share by QR', 'Сподели с QR'), 'share', 'primary', !!share);
  send(files, say('Choose ', 'Избери ') + format, 'pick');
  if (pkg) send(files, say('Show file', 'Покажи файла'), 'reveal');

  const list = card(side, say('My devices', 'Моите устройства'));
  const devices = hardware[platform];
  note(list, ios ? (mac ? say('Pair your iPhone in Xcode. Use a signed .app for direct installation.', 'Свържи iPhone през Xcode. За директна инсталация избери подписан .app.') :
    say('Unlock the iPhone, connect a USB data cable and tap Trust. USB detection only. Use Wi-Fi for the QR link.', 'Отключи iPhone, свържи USB кабел за данни и избери Trust. USB служи само за откриване. За QR връзката използвай Wi-Fi.')) :
    say('Enable USB debugging and accept the prompt on Android. For wireless debugging pair first, then connect using the debugging port.',
      'Включи USB debugging и потвърди на телефона. За Wi-Fi първо сдвои, после свържи чрез порта за отстраняване на грешки.'));
  const scans = row(list);
  hw(scans, say('Scan devices', 'Търси устройства'), 'scan', undefined, 'accent');
  if (!ios) {
    hw(scans, say('Pair Wi-Fi', 'Сдвои по Wi-Fi'), 'pair');
    hw(scans, say('Connect Wi-Fi', 'Свържи по Wi-Fi'), 'connect');
  }
  hw(scans, say('Guide ↗', 'Помощ ↗'), 'guide');
  if (hardware.scanned[platform] && !devices.length) note(list, say('Last scan found no devices.', 'Последното търсене не откри устройства.'));
  for (const device of devices) {
    const item = add(list, 'div', '', 'd-device');
    add(item, 'strong', device.name);
    add(item, 'p', device.connection + ' · ' + device.status, device.ready ? 'd-good' : '');
    if (delivery.installed?.id === device.id) add(item, 'small', say('Installation succeeded', 'Успешно инсталиране'), 'd-good');
    if (!ios && hardware.version?.id === device.id) {
      const version = hardware.version;
      add(item, 'code', [version.app, version.name, version.code && '#' + version.code].filter(Boolean).join(' · '));
    }
    if (device.ready || device.wireless) {
      const buttons = row(item);
      if (device.ready) {
        hw(buttons, ios ? say('Install .app', 'Инсталирай .app') : say('Install / update APK', 'Инсталирай / обнови APK'), 'install', device.id, 'primary');
        hw(buttons, say('Launch', 'Стартирай'), 'launch', device.id);
        if (ios) hw(buttons, 'Console ↗', 'logs', device.id);
        else {
          hw(buttons, say('Check version', 'Провери версията'), 'version', device.id);
          if (!hardware.live) {
            hw(buttons, say('Recent logs', 'Последни записи'), 'logs', device.id);
            hw(buttons, say('Live Logcat', 'Logcat на живо'), 'stream', device.id, 'accent');
          } else if (hardware.live.id === device.id) hw(buttons, say('Stop Logcat', 'Спри Logcat'), 'stopLogs', device.id);
        }
      }
      if (!ios && device.wireless) hw(buttons, say('Disconnect', 'Прекъсни'), 'disconnect', device.id);
    }
  }

  const tests = delivery.checks?.[platform];
  if (tests && (pkg || tests.history.length || (ios && share?.home))) {
    const check = card(side, say('Device test', 'Тест на устройство'), 'd-check');
    const start = row(check);
    const current = tests.current;
    const addTestButton = (target, label, step, cls, result) => button(target, label, 'delivery',
      { platform, action: 'test', step, result, id: current?.id, check: current?.next }, cls);
    if (pkg) addTestButton(start, say('Test ', 'Тествай ') + format, 'native', 'accent');
    if (ios && share?.home) addTestButton(start, say('Test Home Screen', 'Тествай началния екран'), 'home', 'accent');
    if (!start.children.length) start.remove();
    const mode = entry => entry.kind === 'home' ? 'Home Screen' : entry.kind === 'ios' ? 'IPA' : 'APK';
    const progress = entry => entry.passed + '/' + entry.steps.length;
    const label = entry => [mode(entry), entry.version, entry.device].join(' · ');
    const steps = {
      sign: say('Sign this IPA in your chosen tool. Check the profile and device before accepting.', 'Подпиши този IPA с избрания инструмент. Провери профила и устройството преди потвърждение.'),
      install: say('Install or update this build. Check the version on the phone.', 'Инсталирай или обнови тази компилация. Провери версията на телефона.'),
      launch: say('Open the installed app from its icon without a preview connection.', 'Отвори инсталираното приложение от иконата без връзка за преглед.'),
      interact: say('Try a core action, such as starting and pausing the timer.', 'Провери основна функция, например стартиране и спиране на таймера.'),
      resume: say('Switch apps and return. Check state and responsiveness.', 'Смени приложението и се върни. Провери състоянието и отзивчивостта.'),
      add: say('Check that the Home Screen has one icon with the expected name and image.',
        'Провери дали на началния екран има една икона с избраното име и изображение.'),
      standalone: say('Tap the saved icon. Verify that only the app content is visible.', 'Докосни запазената икона. Провери дали се вижда само приложението.'),
      scroll: say('Scroll in portrait and landscape. Check for the browser bar and clipped controls.', 'Превърти вертикално и хоризонтално. Провери дали се показва лента на браузъра или изрязани контроли.'),
      reconnect: say('Stop sharing. Select Resume app and reopen the same icon.', 'Спри споделянето. Избери „Поднови връзката“ и отвори същата икона.')
    };
    if (!current) {
      note(check, say('Record manual checks by version and device. An installation or download alone cannot confirm the app works.',
        'Запиши ръчни проверки по версия и устройство. Само инсталация или изтегляне не потвърждава работата на приложението.'));
    } else {
      add(check, 'strong', label(current));
      if (current.sha256) add(check, 'code', ['SHA-256 ' + current.sha256.slice(0, 12) + '…', current.runId && '#' + current.runId].filter(Boolean).join(' · ')).title = current.sha256;
      const summary = add(check, 'div', '', 'd-check-progress');
      const meter = add(summary, 'progress');
      meter.max = current.steps.length;
      meter.value = current.passed;
      meter.setAttribute('aria-label', say('Manual checks passed', 'Успешни ръчни проверки'));
      add(summary, 'small', progress(current));
      if (!current.next) add(check, 'strong', say('Manual checks passed', 'Успешни ръчни проверки'), 'd-good');
      else {
        const blocked = current.kind === 'home' && !share?.home;
        if (current.status === 'failed') add(check, 'strong', say('Failed · retest the current step', 'Неуспешна проверка · тествай отново'));
        note(check, blocked ? say('Resume the original Home Screen preview to continue.', 'Поднови същия преглед за начален екран, за да продължиш.') : steps[current.next]);
        if (!blocked) {
          const actions = row(check);
          addTestButton(actions, say('Passed', 'Успешно'), 'mark', 'accent', 'pass');
          addTestButton(actions, say('Failed', 'Неуспешно'), 'mark', '', 'fail');
        }
      }
    }
    if (tests.history.length) {
      const history = add(check, 'details', '', 'd-history');
      history.open = !!historyOpen && !switched;
      add(history, 'summary', say('Manual results', 'Ръчни резултати') + ' · ' + tests.history.length);
      for (const record of tests.history) {
        const item = add(history, 'div', '', 'd-history-entry');
        add(item, 'strong', label(record));
        const status = record.status === 'passed' ? say('Passed', 'Успешно') :
          record.status === 'failed' ? say('Failed', 'Неуспешно') : say('Incomplete', 'Незавършен');
        add(item, 'p', [new Date(record.started).toLocaleDateString(say('en-GB', 'bg-BG')), progress(record), status, record.sha256?.slice(0, 12)]
          .filter(Boolean).join(' · '), record.status === 'passed' ? 'd-good' : '');
      }
      const actions = row(history);
      addTestButton(actions, say('Export JSON', 'Експорт JSON'), 'export');
      addTestButton(actions, say('Clear history', 'Изчисти историята'), 'clear');
    }
  }

  if (ios) {
    const signing = card(side, say('Signing manager', 'Подписване'));
    note(signing, say('An unsigned IPA needs a signature. Apple credentials stay in your chosen signing tool.', 'За неподписан IPA е нужен подпис. Въвеждай данните за Apple само в избрания инструмент за подписване.'));
    if (mac || host === 'win32') {
      add(signing, 'strong', 'AltStore Classic');
      const steps = add(signing, 'ol');
      for (const label of [
        say('Install AltServer on the computer. Use USB to install AltStore Classic on the iPhone.', 'Инсталирай AltServer на компютъра. През USB инсталирай AltStore Classic на iPhone.'),
        say('Follow the guide to trust the profile and enable Developer Mode.', 'Следвай указанията за доверяване на профила и включване на Developer Mode.'),
        say('With AltServer running, open My Apps → + in AltStore and choose the IPA from Files.', 'При работещ AltServer избери My Apps → + в AltStore и отвори IPA файла от Files.'),
        say('With a free Apple account, refresh within 7 days.', 'С безплатен Apple профил подновявай в рамките на 7 дни.')
      ]) add(steps, 'li', label);
      const buttons = row(signing);
      button(buttons, 'AltServer ↗', 'link', mac ? 'altMac' : 'altWindows');
      button(buttons, 'My Apps ↗', 'link', 'altApps');
    } else note(signing, say('Use Xcode on a Mac or AltServer on Windows or macOS to sign your app.', 'Подпиши с Xcode на Mac или с AltServer на Windows или macOS.'));
    if (delivery.expiry) {
      const now = new Date();
      const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      const days = Math.round((Date.parse(delivery.expiry + 'T00:00:00Z') - today) / 86400000);
      add(signing, 'code', say('Manual expiry · ', 'Въведен срок · ') + delivery.expiry);
      note(signing, days < 0 ? say('Saved date passed. Verify and renew the signature before testing.', 'Запазената дата мина. Провери и поднови подписа преди тест.') :
        days === 0 ? say('Check your signature today.', 'Провери подписа днес.') :
          say('Days until the saved date · ', 'Дни до записаната дата · ') + days);
    }
    const dates = row(signing);
    button(dates, say('Note expiry', 'Запиши срок'), 'signing', 'date');
    if (delivery.expiry) button(dates, say('Clear', 'Изчисти'), 'signing', 'clear');
    button(dates, 'TestFlight ↗', 'link', 'testFlight');
  } else {
    const help = card(side, say('Install on device', 'Инсталиране на устройство'));
    note(help, say('Choose Install / update APK on a ready device. Check the package path and destination before approval. An update may replace your previous app.',
      'Избери „Инсталирай / обнови APK“ на достъпно устройство. Провери файла и устройството преди потвърждение. Обновяването може да замени предишната версия.'));
    button(row(help), say('Tools & SDKs', 'Инструменти и SDK'), 'nav', 'setup');
  }
  if (active) Array.from(root.querySelectorAll('button')).find(b => b.dataset.control === active)?.focus({ preventScroll: true });
  $('#devices').scrollTop = switched || (share && !wasSharing) ? 0 : position;
}

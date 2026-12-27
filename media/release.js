'use strict';

// All text from the project, including filenames and ids, is inserted as text.
function renderProduction(data) {
  const panel = document.getElementById('releaseManager');
  const gallery = document.getElementById('libraryGallery');
  if (!panel || !gallery) return;
  const { production, sample, loose, kind, language } = data;
  const t = (en, bg) => language === 'bg' ? bg : en;
  const canEdit = !sample && !loose;
  const add = (parent, tag, text = '', cls = '') => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };
  const button = (parent, label, action, id, cls) => {
    const node = add(parent, 'button', label, cls);
    node.dataset.production = action + (id ? '-' + id : '');
    node.onclick = () => action === 'tab' ? navigate(id) : post('production', { action, id });
    return node;
  };
  const row = parent => add(parent, 'div', '', 'prod-actions');
  const header = (parent, label) => {
    const head = add(parent, 'div', '', 'prod-head');
    add(head, 'h2', label);
    return head;
  };
  panel.hidden = !production || !canEdit;
  gallery.hidden = !production;
  const current = [kind, data.label, data.name].join('\n');
  const hash = JSON.stringify([current, language, sample, loose, production]);
  if (renderProduction.last === hash) return;
  renderProduction.last = hash;
  const previous = gallery.dataset.project === current ? gallery.querySelector('select')?.value : undefined;
  const fold = new Map(Array.from(panel.querySelectorAll('details')).map(element => [element.dataset.key, element.open]));
  panel.replaceChildren();
  gallery.replaceChildren();
  if (!production) return;
  gallery.dataset.project = current;
  const section = (key, title, expanded = false) => {
    const details = add(panel, 'details', '', 'prod-box');
    details.dataset.key = key;
    details.open = fold.get(key) ?? expanded;
    add(details, 'summary', title);
    return add(details, 'div', '', 'prod-content');
  };

  const catalog = production.libraries;
  if (catalog.length) {
    const box = add(gallery, 'div', '', 'prod-box prod-catalog');
    const head = header(box, t('Library examples', 'Примери с библиотеки'));
    const select = add(head, 'select');
    select.setAttribute('aria-label', t('Choose a library', 'Избери библиотека'));
    const groups = new Map();
    for (const item of catalog) {
      if (!groups.has(item.category)) {
        const group = add(select, 'optgroup');
        group.label = item.group;
        groups.set(item.category, group);
      }
      add(groups.get(item.category), 'option', item.label).value = item.id;
    }
    if (catalog.some(item => item.id === previous)) select.value = previous;
    const body = add(box, 'div', '', 'prod-example');
    function preview() {
      const item = catalog.find(entry => entry.id === select.value);
      if (!item) return;
      body.replaceChildren();
      const visual = add(body, 'div', '', 'prod-visual');
      visual.setAttribute('aria-hidden', 'true');
      visual.dataset.kind = item.category;
      const examples = {
        database: [t('Saved locally', 'Запазени локално'), '☑ ' + t('Plan', 'План'), '☐ ' + t('Finish', 'Финал')],
        backend: [t('Sync', 'Синхронизация'), '▣  →  ☁  →  ▣', t('3 changes', '3 промени')],
        network: ['GET /tasks', '200 OK', '▰ ▰ ▰ ▰'],
        auth: [t('Account', 'Профил'), '●  alex', t('Signed in', 'Успешен вход')],
        maps: ['Sofia', '◇  ⊙  ◇', '42.69°  23.32°'],
        state: [t('Tasks', 'Задачи'), '2/3   →   3/3', t('Updated', 'Обновено')],
        motion: [t('Complete', 'Завършено'), '✓', '✦  ✦  ✦'],
        payments: [t('Upgrade', 'Надграждане'), 'Pro', t('Try now', 'Пробвай')],
        tests: [t('Test report', 'Резултати'), '✓  3 / 3', t('Passed', 'Успешни')],
        crashes: [t('Issues', 'Проблеми'), '⚠  2', 'App · v1.2']
      };
      examples[item.category].forEach((value, i) => add(visual, i === 1 ? 'b' : 'span', value));
      const info = add(body, 'div', '', 'prod-copy');
      add(info, 'strong', item.group + ' · ' + item.label);
      add(info, 'small', item.summary);
      add(info, 'code', item.code);
      add(info, 'small', item.note);
      add(info, 'small', [item.value || (item.repo ? 'Swift Package Manager' : t('Platform guide', 'Ръководство')), item.license].join(' · '), 'prod-license');
      const buttons = row(info);
      if (item.value || item.repo) {
        if (canEdit) button(buttons, item.repo ? t('Add with Xcode', 'Добави с Xcode') : t('Review change', 'Прегледай промяната'), 'addLibrary', item.id, 'accent');
        else button(buttons, t('Open project', 'Отвори проект'), 'tab', 'projects');
      }
      button(buttons, t('Source & terms ↗', 'Източник и условия ↗'), 'libraryGuide', item.id);
    }
    select.onchange = preview;
    preview();
    add(box, 'small', t('Illustrations and snippets only. Check dependency versions and licenses. Final size depends on the built target.',
      'Илюстрации и откъси от код. Провери версиите и лицензите. Крайният размер зависи от компилацията.'));
  }
  if (!canEdit) return;

  const heading = header(panel, t('Release review', 'Проверка за разпространение'));
  button(heading, t('Refresh', 'Обнови'), 'refresh');
  const { review, outputs } = production;
  if (production.warning) add(panel, 'p', production.warning);
  if (review) {
    const config = section('metadata', t('Identifiers and versions', 'Идентификатори и версии'), true);
    add(config, 'small', t('Saved settings only. After editing, save the file and refresh. Review multiple targets and computed values in the source.',
      'Само записани настройки. Запази редакцията и обнови. Провери ръчно изразите и проектите с няколко цели.'));
    if (!review.rows.length) add(config, 'p', t('No conventional metadata file found. Open your target configuration in the platform IDE.',
      'Не е намерен стандартен файл с настройки. Отвори конфигурацията в средата на платформата.'));
    for (const field of review.rows) {
      const line = add(config, 'div', '', 'prod-line');
      const description = add(line, 'div');
      add(description, 'small', field.label);
      add(description, 'code', field.value || t('Review source', 'Прегледай кода'));
      if (field.placeholder) add(description, 'small', t('Sample ID · choose your own before release.', 'Примерен идентификатор · избери собствен преди разпространение.'), 'prod-license');
      if (field.value) button(line, t('Edit', 'Редактирай'), 'edit', field.id);
      else button(line, t('Open', 'Отвори'), 'open', field.file);
    }
    const files = row(config);
    for (const [file, relative] of Object.entries(review.files)) button(files, relative.split('/').pop(), 'open', file);
    const checks = section('checks', t('Icons, launch, signing & permissions', 'Икони, стартиране, подписване и разрешения'), true);
    add(checks, 'small', t('A detected setting still needs verification in the final build.', 'Откритите настройки изискват проверка и в готовата компилация.'));
    for (const item of review.checks) {
      const line = add(checks, 'div', '', 'prod-line');
      const description = add(line, 'div');
      add(description, 'strong', item.label);
      add(description, 'small', item.hint);
      const label = item.detected ? t('Detected', 'Открито') : t('Review', 'Провери');
      if (item.file) button(line, label, 'open', item.file, item.detected ? 'prod-found' : 'accent');
      else add(line, 'small', t('Manual', 'Ръчно'));
    }
    add(checks, 'strong', t('Permission names found', 'Открити разрешения'));
    add(checks, 'code', review.permissions.join(' · ') || t('No literal declarations detected', 'Няма открити преки декларации'));
    add(checks, 'small', t('Check the merged Android manifest and final Info.plist. Dependencies may add permissions.',
      'Провери обединения Android манифест и крайния Info.plist. Зависимостите могат да добавят разрешения.'));
    button(row(checks), t('Create icon & launch kit', 'Създай икони и начален екран'), 'artwork', undefined, 'accent');
    add(checks, 'small', t('Choose a PNG and a launch color. Review the generated resources in a new folder before integration.',
      'Избери PNG и фонов цвят. Прегледай генерираните ресурси в нова папка преди интеграция.'));
  }

  const history = section('history', t('Build outputs', 'Резултати от компилации') + (outputs.length ? ' · ' + outputs.length : ''), true);
  add(history, 'small', t('Scan standard local build folders to keep up to 20 recent results. Older entries are references, not backups. Downloaded cloud packages are in Devices.',
    'Сканирай стандартните папки за до 20 резултата. По-старите записи са справка, без резервни копия. Облачните пакети са в „Устройства“.'));
  const actions = row(history);
  button(actions, t('Scan outputs', 'Сканирай резултатите'), 'scan', undefined, 'accent');
  if (outputs.length) button(actions, t('Clear history', 'Изчисти историята'), 'clear');
  for (const item of outputs) {
    const line = add(history, 'div', '', 'prod-line');
    const description = add(line, 'div');
    add(description, 'strong', item.rel);
    const date = new Date(item.time).toLocaleString(language === 'bg' ? 'bg-BG' : 'en-GB');
    add(description, 'small', date + (item.bytes ? ' · ' + (item.bytes / 1048576).toFixed(2) + ' MiB' : ''));
    if (item.stale) add(line, 'small', t('Previous', 'Предишна'));
    else {
      const buttons = row(line);
      button(buttons, t('Show', 'Покажи'), 'reveal', item.id);
      if (['apk', 'ipa'].includes(item.format)) button(buttons, t('Use in Devices', 'Към устройствата'), 'use', item.id, 'accent');
    }
  }

  const stores = section('guides', t('Test tracks and stores', 'Тестове и магазини'), true);
  add(stores, 'small', t('Test an update on a physical device. Review permissions, privacy declarations, artwork, version numbers and signing before uploading.',
    'Провери обновяване на реален телефон. Прегледай разрешенията, декларациите за поверителност, иконите, версиите и подписа преди качване.'));
  if (kind !== 'compose') {
    add(stores, 'strong', 'iOS');
    add(stores, 'small', t('Prepare a signed distribution archive in Xcode. Use TestFlight before requesting App Review. An unsigned IPA from Devices needs separate signing.',
      'Подготви подписан архив в Xcode. Използвай TestFlight преди заявка за App Review. Неподписаният IPA от „Устройства“ изисква отделно подписване.'));
    const ios = row(stores);
    for (const [id, label] of [['iosSigning', 'Xcode'], ['iosPrivacy', t('Privacy', 'Поверителност')], ['testflight', 'TestFlight'], ['appstore', 'App Store Connect']]) button(ios, label + ' ↗', 'guide', id);
    if (kind === 'flutter') button(ios, 'Flutter · iOS ↗', 'guide', 'flutterIos');
  }
  if (kind !== 'swiftui') {
    add(stores, 'strong', 'Android');
    add(stores, 'small', t('Check your upload key and release AAB, then test on an internal track before production.',
      'Провери ключа за качване и крайния AAB. Пробвай с вътрешна група преди разпространение.'));
    const android = row(stores);
    for (const [id, label] of [['androidSigning', t('Signing', 'Подписване')], ['androidPermissions', t('Permissions', 'Разрешения')], ['play', 'Google Play']]) button(android, label + ' ↗', 'guide', id);
    if (kind === 'flutter') button(android, 'Flutter · Android ↗', 'guide', 'flutterAndroid');
  }
}

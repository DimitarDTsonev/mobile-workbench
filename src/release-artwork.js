'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { pickIcon, publicIcon } = require('./home-screen');
const { t } = require('./i18n');
const { trusted } = require('./release-metadata');
const iosGuide = 'https://developer.apple.com/documentation/xcode/configuring-your-app-icon';
const androidGuide = 'https://developer.android.com/develop/ui/views/launch/splash-screen';

function artwork(kind, input, color) {
  if (!['compose', 'swiftui', 'flutter'].includes(kind) || !/^#[\da-f]{6}$/i.test(color)) throw Error('Invalid artwork settings.');
  const { bytes, size } = publicIcon(input);
  const apple = kind !== 'compose', google = kind !== 'swiftui';
  if (apple && size !== 1024) throw Error(t('Choose a 1024 × 1024 PNG for iOS.', 'За iOS избери PNG 1024 × 1024.'));
  const files = {};
  const guide = [t('# App icon and launch screen', '# Икона и начален екран'),
    t('These resources are staged for review. Integrate them in your native project and rebuild. Verify the icon, splash screen, safe areas and contrast on a device.',
      'Ресурсите са подготвени за преглед. Добави ги в проекта за платформата и компилирай отново. Провери иконата, началния екран, отстоянията и контраста на устройство.')];
  if (apple) {
    const info = { author: 'xcode', version: 1 };
    const catalog = 'ios/Workbench.xcassets/';
    files[catalog + 'Contents.json'] = JSON.stringify({ info }, null, 2);
    files[catalog + 'WorkbenchIcon.appiconset/Icon.png'] = bytes;
    files[catalog + 'WorkbenchIcon.appiconset/Contents.json'] = JSON.stringify({
      images: [{ filename: 'Icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }], info
    }, null, 2);
    files[catalog + 'WorkbenchMark.imageset/Mark.png'] = bytes;
    files[catalog + 'WorkbenchMark.imageset/Contents.json'] = JSON.stringify({
      images: [{ filename: 'Mark.png', idiom: 'universal', scale: '1x' }], info
    }, null, 2);
    const [red, green, blue] = color.slice(1).match(/../g).map(pair => Number((parseInt(pair, 16) / 255).toFixed(6)));
    files['ios/WorkbenchLaunch.storyboard'] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" targetRuntime="iOS.CocoaTouch" useAutolayout="YES" launchScreen="YES" initialViewController="MWv-11-x11">',
      '  <dependencies><deployment identifier="iOS"/></dependencies>',
      '  <scenes><scene sceneID="MWs-11-x11"><objects>',
      '    <viewController id="MWv-11-x11" sceneMemberID="viewController"><view key="view" contentMode="scaleToFill" id="MWr-11-x11">',
      '      <rect key="frame" x="0" y="0" width="390" height="844"/>',
      '      <subviews><imageView userInteractionEnabled="NO" contentMode="scaleAspectFit" image="WorkbenchMark" translatesAutoresizingMaskIntoConstraints="NO" id="MWi-11-x11">',
      '        <rect key="frame" x="139" y="366" width="112" height="112"/>',
      '        <constraints><constraint firstAttribute="width" constant="112" id="MWw-11-x11"/><constraint firstAttribute="height" constant="112" id="MWh-11-x11"/></constraints>',
      '      </imageView></subviews>',
      '      <color key="backgroundColor" red="' + red + '" green="' + green + '" blue="' + blue + '" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>',
      '      <constraints><constraint firstItem="MWi-11-x11" firstAttribute="centerX" secondItem="MWr-11-x11" secondAttribute="centerX" id="MWx-11-x11"/>',
      '        <constraint firstItem="MWi-11-x11" firstAttribute="centerY" secondItem="MWr-11-x11" secondAttribute="centerY" id="MWy-11-x11"/></constraints>',
      '    </view></viewController>',
      '    <placeholder placeholderIdentifier="IBFirstResponder" id="MWf-11-x11" sceneMemberID="firstResponder"/>',
      '  </objects></scene></scenes>',
      '  <resources><image name="WorkbenchMark" width="1024" height="1024"/></resources>',
      '</document>'
    ].join('\n');
    guide.push('## iOS', t(
      'Add Workbench.xcassets and WorkbenchLaunch.storyboard to the application target in Xcode. Select WorkbenchIcon as the app icon and WorkbenchLaunch as Launch Screen File. Replace conflicting generated launch settings. Check the image is opaque before distribution.',
      'Добави Workbench.xcassets и WorkbenchLaunch.storyboard в целта на приложението в Xcode. Избери WorkbenchIcon за икона и WorkbenchLaunch за Launch Screen File. Смени конфликтните настройки за генериране на начален екран. Провери дали изображението е без прозрачност преди разпространение.'),
    '[Xcode](' + iosGuide + ')');
  }
  if (google) {
    files['android/res/drawable-nodpi/mw_brand.png'] = bytes;
    files['android/res/values/mw_colors.xml'] = '<resources><color name="mw_launch_background">' + color + '</color></resources>\n';
    files['android/res/drawable/mw_launch.xml'] = [
      '<layer-list xmlns:android="http://schemas.android.com/apk/res/android">',
      '  <item android:drawable="@color/mw_launch_background"/>',
      '  <item android:width="112dp" android:height="112dp" android:gravity="center" android:drawable="@drawable/mw_brand"/>',
      '</layer-list>'
    ].join('\n');
    files['android/res/values/mw_launch.xml'] = '<resources><style name="WorkbenchLaunch" parent="@android:style/Theme.Material.NoActionBar"><item name="android:windowBackground">@drawable/mw_launch</item></style></resources>\n';
    files['android/res/values-v31/mw_launch.xml'] = [
      '<resources><style name="WorkbenchLaunch" parent="@android:style/Theme.Material.NoActionBar">',
      '  <item name="android:windowSplashScreenBackground">@color/mw_launch_background</item>',
      '  <item name="android:windowSplashScreenAnimatedIcon">@drawable/mw_brand</item>',
      '</style></resources>'
    ].join('\n');
    guide.push('## Android', t(
      'Merge android/res with app/src/main/res on a branch. Review collisions before copying. The sample targets minSdk 24 and compileSdk 31+. Use @drawable/mw_brand as a basic launcher icon or create adaptive icons with Image Asset Studio. Merge the WorkbenchLaunch items into your launch theme and restore your normal activity theme at startup. Flutter uses android/app/src/main/res and its own LaunchTheme.',
      'Обедини android/res с app/src/main/res в отделен клон. Провери за еднакви имена преди копиране. Примерът е за minSdk 24 и compileSdk 31+. Използвай @drawable/mw_brand за основна икона или направи адаптивни икони с Image Asset Studio. Добави настройките от WorkbenchLaunch в темата за стартиране и възстанови обичайната тема при началото на приложението. Flutter използва android/app/src/main/res и своя LaunchTheme.'),
    '[Android](' + androidGuide + ')');
  }
  files['README.md'] = guide.join('\n\n') + '\n';
  return files;
}

// Never overwrite an existing project asset. Generated names are constants.
// Refuse links or pre-existing directories anywhere below the new folder.
async function exportArtwork(parent, files) {
  if (!(await fs.lstat(parent)).isDirectory()) throw Error(t('Choose a regular folder.', 'Избери обикновена папка.'));
  const real = await fs.realpath(parent);
  const dest = path.join(real, 'Workbench-Artwork');
  const created = new Set([dest]);
  const check = async dir => {
    if (!(await fs.lstat(dir)).isDirectory() || path.relative(dir, await fs.realpath(dir))) {
      throw Error(t('The output folder changed.', 'Изходната папка се промени.'));
    }
  };
  if (Object.keys(files).some(key => key.split('/').some(part => !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(part)))) throw Error('Invalid output.');
  try { await fs.mkdir(dest); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw Error(t('Workbench-Artwork already exists. Select another destination.', 'Workbench-Artwork вече съществува. Избери друго място.'));
  }
  for (const [rel, content] of Object.entries(files)) {
    const parts = rel.split('/');
    const name = parts.pop();
    let dir = dest;
    for (const part of parts) {
      await check(dir);
      dir = path.join(dir, part);
      if (!created.has(dir)) {
        await fs.mkdir(dir);
        created.add(dir);
      }
    }
    await check(dir);
    await fs.writeFile(path.join(dir, name), content, { flag: 'wx' });
  }
  return dest;
}

async function prepareArtwork(project, vscode) {
  await trusted(project, vscode);
  const { window, Uri } = vscode;
  const [icon] = await window.showOpenDialog({
    title: t('Select a square PNG · 1024 px for iOS · up to 512 KiB', 'Избери квадратен PNG · 1024 px за iOS · до 512 KiB'),
    filters: { PNG: ['png'] }, canSelectFiles: true, canSelectFolders: false, canSelectMany: false
  }) || [];
  if (icon?.scheme !== 'file') return;
  const bytes = Buffer.from(await pickIcon(icon.fsPath), 'base64');
  const color = await window.showInputBox({
    title: t('Launch background color', 'Фон на началния екран'), value: '#151722',
    validateInput: value => /^#[\da-f]{6}$/i.test(value) ? undefined : t('Use #RRGGBB.', 'Ползвай #RRGGBB.')
  });
  if (!color) return;
  const files = artwork(project.kind, bytes, color);
  const [parent] = await window.showOpenDialog({
    title: t('Create a new Workbench-Artwork folder in…', 'Създай папка Workbench-Artwork в…'),
    canSelectFiles: false, canSelectFolders: true, canSelectMany: false
  }) || [];
  if (parent?.scheme !== 'file') return;
  const label = t('Create artwork kit', 'Създай ресурсите');
  const detail = [icon.fsPath + ' · ' + color, path.join(parent.fsPath, 'Workbench-Artwork'),
    Object.keys(files).join('\n'), t('Review and integrate these resources manually. Native settings remain unchanged.',
      'Прегледай и добави ресурсите ръчно. Настройките на проекта остават непроменени.')].join('\n\n');
  if (await window.showInformationMessage(label, { modal: true, detail }, label) !== label) return;
  await trusted(project, vscode);
  const target = await exportArtwork(parent.fsPath, files);
  await window.showTextDocument(Uri.file(path.join(target, 'README.md')), { preview: false });
}

module.exports = { prepareArtwork, exportArtwork, artwork };

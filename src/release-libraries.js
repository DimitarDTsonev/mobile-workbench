'use strict';
const { t } = require('./i18n');

// Offline suggestions. Registry links, package values and SPM URLs come only
// from this module. The Webview selects a known ID, never a URL or command.
function libraryCatalog(kind) {
  const apple = 'https://developer.apple.com/documentation/';
  const android = 'https://developer.android.com/';
  const github = 'https://github.com/';
  const groups = {
    database: t('Database', 'База данни'), backend: t('Backend', 'Сървър'),
    network: t('Networking', 'Мрежа'), auth: t('Sign-in', 'Вход'),
    maps: t('Maps', 'Карти'), state: t('State', 'Състояние'),
    motion: t('Animation', 'Анимация'), payments: t('Purchases', 'Покупки'),
    tests: t('Testing', 'Тестове'), crashes: t('Crash reports', 'Сривове')
  };
  const names = {
    database: t('Keep a task list offline.', 'Запази списък със задачи офлайн.'),
    backend: t('Sync a project with an online database.', 'Синхронизирай проекта с онлайн база.'),
    network: t('Load records from an API.', 'Зареди данни от API.'),
    auth: t('Give each person a profile.', 'Дай на всеки потребител профил.'),
    maps: t('Place a location on a map.', 'Покажи място на карта.'),
    state: t('Keep multiple views in sync.', 'Синхронизирай няколко изгледа.'),
    motion: t('Play a completion animation.', 'Покажи анимация при завършване.'),
    payments: t('Display a purchase offer.', 'Покажи оферта за покупка.'),
    tests: t('Check a view or behavior.', 'Провери изглед или действие.'),
    crashes: t('Group runtime errors for review.', 'Групирай грешките за проверка.')
  };
  const firebase = t('Register the app in Firebase and configure the native SDK separately.', 'Регистрирай приложението във Firebase и настрой отделно SDK за платформата.');
  const maps = t('Enable the maps SDK and restrict your API key. Check billing.', 'Активирай SDK за карти и ограничи API ключа. Провери таксите.');
  const crash = t('Configure the DSN and review consent and data collection before enabling reports.', 'Настрой DSN и прегледай съгласието и събираните данни преди изпращане.');
  const billing = t('Configure products and test accounts in the store.', 'Настрой продукти и тестови профили в магазина.');
  const api = t('Use HTTPS and declare Android INTERNET for network calls.', 'Използвай HTTPS и декларирай INTERNET за мрежови заявки в Android.');
  const lottie = t('Bundle a compatible animation you have rights to use.', 'Добави съвместима анимация, за която имаш права.');
  const apache = 'Apache-2.0';
  const mit = 'MIT';
  const appleTerms = t('Apple SDK terms', 'Условия на Apple SDK');
  const swift = (category, label, repo, license, code, note) =>
    [category, label, '', license, github + repo, code, note, github + repo + '.git'];
  const dart = (category, label, version, license, code, note) =>
    [category, label, label + ': ^' + version, license, 'https://pub.dev/packages/' + label + '/versions/' + encodeURIComponent(version), code, note];
  const rows = {
    swiftui: [
      ['database', 'SwiftData', '', appleTerms, apple + 'swiftdata', '@Query var tasks: [TaskItem]', t('iOS 17+ · Add a model container and an @Model type.', 'iOS 17+ · Добави контейнер и тип с @Model.')],
      swift('database', 'GRDB · SQLite', 'groue/GRDB.swift', mit, 'let queue = try DatabaseQueue(path: path)', t('Choose a release matching the Swift toolchain.', 'Избери версия за инсталирания Swift.')),
      swift('backend', 'Supabase', 'supabase/supabase-swift', mit, 'try await client.from("tasks").select().execute()', t('Requires a configured client and database access policies.', 'Изисква настроен клиент и правила за достъп до базата.')),
      swift('network', 'Alamofire', 'Alamofire/Alamofire', mit, 'AF.request(url).validate()', t('Review the package deployment target in Xcode.', 'Провери минималната версия на iOS в Xcode.')),
      swift('auth', 'Firebase Auth', 'firebase/firebase-ios-sdk', apache, 'Auth.auth().currentUser', 'FirebaseAuth · ' + firebase),
      ['maps', 'MapKit', '', appleTerms, apple + 'mapkit', 'Map { Marker("Sofia", coordinate: city) }', t('iOS 17+ for this example. Request permission before using location.', 'За примера е нужен iOS 17+. Поискай разрешение за местоположение.')],
      ['state', 'SwiftUI State', '', appleTerms, apple + 'swiftui/state', '@State private var count = 0', t('Use in a SwiftUI view.', 'Използвай в SwiftUI изглед.')],
      swift('motion', 'Lottie', 'airbnb/lottie-spm', apache, 'LottieView(animation: .named("Done")).playing()', lottie),
      ['payments', 'StoreKit', '', appleTerms, apple + 'storekit', 'try await Product.products(for: ["pro"])', 'StoreKit 2 · ' + billing],
      ['tests', 'XCTest', '', appleTerms, apple + 'xctest', 'XCTAssertEqual(tasks.count, 3)', t('Add a test target in Xcode.', 'Добави тестова цел в Xcode.')],
      swift('crashes', 'Sentry', 'getsentry/sentry-cocoa', mit, 'SentrySDK.capture(error: error)', crash)
    ],
    compose: [
      ['database', 'Room · SQLite', 'androidx.room:room-runtime:2.7.2', apache, android + 'jetpack/androidx/releases/room', '@Entity data class Task(@PrimaryKey val id: Int)', t('Add the matching Room compiler and KSP plugin separately.', 'Добави отделно съответния компилатор на Room и приставката KSP.')],
      ['backend', 'Cloud Firestore', 'com.google.firebase:firebase-firestore:26.0.2', apache, 'https://firebase.google.com/docs/firestore/quickstart', 'FirebaseFirestore.getInstance().collection("tasks")', firebase],
      ['network', 'Retrofit', 'com.squareup.retrofit2:retrofit:3.0.0', apache, 'https://central.sonatype.com/artifact/com.squareup.retrofit2/retrofit/3.0.0', '@GET("tasks") suspend fun tasks(): List<Task>', api],
      ['auth', 'Firebase Auth', 'com.google.firebase:firebase-auth:24.0.1', apache, 'https://firebase.google.com/docs/auth/android/start', 'FirebaseAuth.getInstance().currentUser', firebase],
      ['maps', 'Maps Compose', 'com.google.maps.android:maps-compose:6.12.0', apache, github + 'googlemaps/android-maps-compose', 'GoogleMap(modifier = Modifier.fillMaxSize())', maps],
      ['state', 'ViewModel', 'androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4', apache, android + 'topic/libraries/architecture/viewmodel', 'val model: TaskModel = viewModel()', t('Provide a ViewModel class and its dependencies.', 'Добави ViewModel клас и зависимостите му.')],
      ['motion', 'Lottie Compose', 'com.airbnb.android:lottie-compose:6.6.7', apache, github + 'airbnb/lottie-android', 'LottieAnimation(composition, iterations = 1)', lottie],
      ['payments', 'Google Play Billing', 'com.android.billingclient:billing:8.0.0', t('Google terms', 'Условия на Google'), android + 'google/play/billing/integrate', 'BillingClient.newBuilder(context)', billing],
      ['tests', 'JUnit 4', '', 'EPL-1.0', 'https://junit.org/junit4/', 'assertEquals(3, tasks.size)', t('Bundled demo uses testImplementation in the app module.', 'Демото включва testImplementation в модула app.')],
      ['crashes', 'Sentry Android', 'io.sentry:sentry-android:8.14.0', mit, 'https://docs.sentry.io/platforms/android/', 'Sentry.captureException(error)', crash]
    ],
    flutter: [
      dart('database', 'sqflite', '2.4.2', 'BSD-2-Clause', 'await openDatabase(path)', t('Use an Android or iOS target with a supported Dart SDK.', 'Използвай Android или iOS с поддържана версия на Dart.')),
      dart('backend', 'supabase_flutter', '2.9.1', mit, "await Supabase.instance.client.from('tasks').select()", t('Initialize the client and configure database policies.', 'Инициализирай клиента и задай правила за базата.')),
      dart('network', 'dio', '5.8.0+1', mit, 'await Dio().get(url)', api),
      dart('auth', 'firebase_auth', '5.5.1', 'BSD-3-Clause', 'FirebaseAuth.instance.currentUser', 'firebase_core · ' + firebase),
      dart('maps', 'google_maps_flutter', '2.10.1', 'BSD-3-Clause', 'GoogleMap(initialCameraPosition: city)', maps),
      dart('state', 'flutter_riverpod', '2.6.1', mit, 'final count = StateProvider<int>((ref) => 0)', t('Wrap the app in ProviderScope.', 'Обвий приложението в ProviderScope.')),
      dart('state', 'flutter_bloc', '9.1.1', mit, 'context.read<CounterCubit>().increment()', t('Provide a CounterCubit with BlocProvider.', 'Създай CounterCubit с BlocProvider.')),
      dart('motion', 'lottie', '3.3.1', mit, "Lottie.asset('assets/done.json')", lottie),
      dart('payments', 'in_app_purchase', '3.2.1', 'BSD-3-Clause', 'await InAppPurchase.instance.isAvailable()', billing),
      ['tests', 'flutter_test', '', 'BSD-3-Clause', 'https://docs.flutter.dev/testing/overview', "expect(find.text('Start'), findsOneWidget)", t('Flutter SDK · add as a dev_dependency.', 'Flutter SDK · добави в dev_dependencies.')],
      dart('crashes', 'sentry_flutter', '8.14.2', mit, 'await Sentry.captureException(error)', crash)
    ]
  };
  if (!Object.hasOwn(rows, kind)) return [];
  return rows[kind].map(([category, label, value, license, url, code, note, repo]) => ({
    id: category + '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label, category,
    group: groups[category], summary: names[category], code, note, value, license, url, repo
  }));
}
module.exports = { libraryCatalog };

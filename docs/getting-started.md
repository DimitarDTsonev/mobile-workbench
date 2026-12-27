# Getting started with Mobile Workbench

Preview a mobile screen, choose your tools and build a sample from desktop VS Code. Try the **Focus** timer and task list in SwiftUI, Jetpack Compose or Flutter before downloading an SDK. When you are ready, create your own blank project in a separate folder.

This guide covers the free 1.2.0 preview of [Mobile Workbench](../README.md). Check [what changed](../CHANGELOG.md), [privacy and permissions](privacy.md) and the [verification checklist](verification.md) for host and device testing.

## Upgrade from the local build

Version 1.2.0 uses a new publisher, so VS Code treats it as a fresh installation. If you have an earlier build such as 1.1.0 under `local-tools.mobile-workbench`, stop phone sharing, open **Extensions** and disable that extension before installing `DimitarTsonev.mobile-workbench`. Both versions register the same commands. Run **Developer: Reload Window** after switching.

Your project files stay in place. The new extension ID has separate storage. Use **Projects → Open project** to reopen your app and check SDK paths. If you used a Home Screen link, set it up again under **Devices → iPhone**. [Remove the old icon or profile](phone-preview.md#reuse-update-or-remove-the-icon) before switching to avoid a duplicate.

## Start here

1. Open a trusted local folder in VS Code 1.90 or later on Windows, macOS or Linux. Remote SSH, WSL, dev containers and browser workspaces are outside this version.
2. If you have a local extension package, run [Extensions: Install from VSIX…](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix) and choose `mobile-workbench-1.2.0.vsix`. The [offline Windows build](#develop-the-extension) saves this file in `dist/local/`.
3. Click the phone icon in the Activity Bar or run **Mobile Workbench: Open** in the Command Palette. Studio defaults to English. Choose Bulgarian in the language picker or run **Mobile Workbench: Change language**. Command Palette titles follow the VS Code display language. Switching languages preserves your project files.
4. In **Projects**, choose a framework and select **Explore demo**. In **Studio**, try Focus on an iPhone 16 Pro and a Galaxy S23. Use the magnifying glass to search by model, brand or logical size. Change the orientation or zoom. Select **Create project** to make an editable copy. You can also choose **Start blank** or **Open project** in Projects.
5. For an interactive SwiftUI example, press **Run locally** above the phone. Start the timer, pause it and check off a task. This mode works offline with no SDK. For a native build, follow **Setup** for the selected framework. Return to **Studio**, open **Runtime** and choose **Build debug** or **Run**. Build actions need a project folder. Save your changes first.

Use **Open code** to edit next to Studio. Change a visible label and watch the sketch update as you type. **Change screen** selects another source file. To inspect just one Swift, Kotlin or Dart file, click the phone in the editor title bar. The recent project list is local to your workspace. Removing an entry keeps its files.

## Work on one display

Use **Workspace and debugger → Code** for a 65/35 editor split. Switch to **Design** or **Compare** for more preview space. Save and restore two-group proportions and open project diagnostics from this panel. Choose **Compare devices** to see two or three sizes. The interactive SwiftUI preview shares one session across frames. See [layouts and debugging](workspace.md) and [focused SwiftUI preview for large apps](large-projects.md).

## Test on your phone

Run **Mobile Workbench: Devices** or click **Test on phone** in Studio. Choose iPhone or Android independently of the preview model. Each network share, device command, upload and cloud build requires a deliberate action. The extension never requests an Apple password or signing key.

- **Home Screen app** — For a supported SwiftUI preview or static web project, open **Devices → iPhone → Home Screen app**. Choose **Icon profile QR** to prepare one removable icon. Scan on trusted Wi-Fi, allow the download in Safari and review the unsigned profile in **Settings → Profile Downloaded**. Install only if it contains exactly one Web Clip with the expected address. For manual setup in Safari, use **Home Screen QR** instead. Choose **Resume app** for later sessions and tap the same icon. [Setup and troubleshooting](phone-preview.md#open-from-the-iphone-home-screen).
- **Live preview on an iPhone** — Choose SwiftUI in Projects, explore the demo, then choose **Devices → iPhone → Show QR code**. On the same trusted Wi-Fi, approve sharing and open the code in Safari. Saving Swift files refreshes supported screens. [Preview limits, privacy and troubleshooting](phone-preview.md).
- **Native iPhone app from Windows** — Open a saved SwiftUI or Flutter project. In **Devices → iPhone**, choose **Prepare workflow**, then **Review & upload** or **Connect existing**. Choose **Build IPA**, check status and download after success. Transfer the unsigned IPA with **Share by QR**, then sign and install it separately. The [iPhone guide](cloud.md) covers GitHub access, cost, AltStore Classic and TestFlight. The signing manager records the expiry date you enter locally. Signing and renewals happen in the external signing tool.
- **Android** — Open a saved Compose or Flutter project and prepare the SDK in Setup. Choose **Devices → Android → Build APK**. For standard debug builds the output is selected when the task succeeds. Use **Choose APK** for a custom output. Scan for an authorized USB phone or pair and connect with wireless debugging. Confirm **Install APK** for that phone or transfer the file using a QR code. See [physical devices and logs](hardware.md).

The workspace remembers repository and build details. Package selections are temporary. To send a previously saved file after returning, select it again. Links use unencrypted local HTTP for up to 30 minutes. Use a private, trusted network and sample data. Anyone on that network with the link can access the shared screen or file while sharing is enabled.

## Choose a testing method

| What you want to check | How to do it |
| --- | --- |
| Layout on a device you do not own | Pick a model or custom dimensions in Studio. The code sketch works offline without an SDK. |
| A running Android app | Build with Compose or Flutter, start an Android Virtual Device (AVD) and run the app. **Mirror screen** shows the emulator in Studio. |
| SwiftUI from Windows or Linux | Choose **Run locally** to interpret supported SwiftUI views and actions. Use Xcode on a Mac for Apple's iOS Simulator. |
| An app on an iPhone from Windows | Use Devices for a SwiftUI browser preview or a cloud build and separate signing step. Expo Go supports compatible React Native projects. |
| An iOS app on a Mac | Configure Xcode, download an iOS runtime and run the SwiftUI project in the simulator. Use Xcode for signing and device deployment. |

**Code sketch** reads common controls, layouts, colors and literal values from a single file. Example interactions illustrate possible states. Switch to **Run locally** to exercise supported SwiftUI logic across files. The [local mode guide](setup.md#local-swiftui-on-windows) lists supported features and limits.

Device frames, camera cutouts, screen sizes and safe areas approximate each model. Switching profiles changes the presentation while the app framework stays the same. A Galaxy profile cannot reproduce One UI or vendor-specific behavior. Emulator frames and imported PNGs keep their original proportions. See [device profiles and Bulgarian sales sources](devices.md) for coverage and estimates.

## Set up only what you need

Select **Check environment** for a reviewed compatibility report. **SDK profiles** saves trusted path selections. If you have a verified Windows test installation under `.work/sdk`, **Use isolated SDKs** applies those tools to the current session. See the [environment manager](environment.md).

**Setup** checks for installed tools and suggests components by framework. Choose **Recommended**, **Build only** or individual items. Select **Review selection** to inspect the commands, downloads and links before approving them. Some steps open an official installer or guide. System tools may require administrator access, license acceptance or several gigabytes of storage.

Refresh after each installation stage. Restart VS Code after system `PATH` changes. For an existing SDK, select its installation folder in Setup. Workbench remembers trusted folders across local projects and applies them to its tasks and new terminals. Selecting a folder leaves system environment variables unchanged. A detected file alone cannot verify version compatibility or licensing. See the [setup guide](setup.md).

### Android with Kotlin and Jetpack Compose

1. Configure JDK 17 and Android CLI or [Android Studio](https://developer.android.com/studio). If using Studio, finish its initial setup and add Android SDK Command-line Tools in SDK Manager.
2. Refresh Setup and add Android SDK Platform 36, Build-Tools 35.0.0 and Platform-Tools. Review the SDK licenses. For virtual testing, add Android Emulator, a compatible system image and an [AVD](https://developer.android.com/studio/run/managing-avds).
3. Open or create a Compose project. The template includes Material 3, Gradle Wrapper 8.13, [Android Gradle Plugin 8.11.1](https://developer.android.com/build/releases/agp-8-11-0-release-notes), Kotlin 2.2.21 and a unit test. The first build downloads Gradle and dependencies after you approve the task.
4. Choose **Runtime → Start AVD** and wait for Android to boot, or connect an authorized Android phone with USB debugging enabled. Choose **Run**, select the device and confirm the application ID. Installing may replace an existing build of that app.

**Mirror screen** reads [ADB screenshots](https://developer.android.com/tools/adb#screencap) from local emulators about once a second and forwards clicks and swipes. Use the emulator window for animation and keyboard tests. Hiding Studio or stopping the mirror ends capture. Use Devices to install, launch and inspect recent logs on physical phones.

The built-in tasks expect an `app` module and `app/build/outputs/apk/debug/app-debug.apk`. Use [VS Code tasks](https://code.visualstudio.com/docs/debugtest/tasks) for custom flavors, paths or build systems.

### Flutter with Dart

Set up Git, the [Flutter SDK](https://docs.flutter.dev/install/with-vs-code), the Flutter extension and the target platform tools. For a new template, choose **Runtime → Add Android and iOS** once. This runs `flutter create` to generate platform folders alongside `pubspec.yaml`, `lib/main.dart` and the widget tests. Review existing projects before regenerating files.

Run **Diagnostics**, resolve dependencies, run tests and select **Run**. Press `r` in the running Flutter terminal for hot reload. Android builds use the Android SDK. [Local iOS builds](https://docs.flutter.dev/deployment/ios) require macOS and Xcode.

### SwiftUI with Swift

**Windows quick start** — Open a trusted workspace containing the app. In a saved `.swift` file, click the play button titled **Run SwiftUI locally (subset)** or use **Mobile Workbench: Run SwiftUI locally (subset)** in the Command Palette. In Bulgarian, choose **Стартирай SwiftUI локално (частична поддръжка)**. You can also press **Run locally** in Studio. Saving Swift edits restarts the running session and resets its state. Rotate or resize the phone to keep the current state. **Stop** returns to the sketch.

The local interpreter runs supported Swift expressions and actions in a worker and draws the phone with web controls. No SDK, network connection or code upload is needed. The interpreter cannot run iOS binaries, produce an IPA or check compatibility with Apple frameworks.

The template targets iOS 17 and includes `Focus.xcodeproj`, a shared `Focus` scheme and `Focus/ContentView.swift` with `#Preview`. [Xcode on macOS](https://developer.apple.com/xcode/system-requirements/) provides SwiftUI and iOS Simulator. [Swift on Windows](https://www.swift.org/install/windows/) can compile portable Swift packages. The Apple SDK remains a Mac requirement. On Windows or Linux, the optional **Swift CLI tools** preset supports a separate **Focus · Swift CLI** console test after the Swift compiler is installed. The test compiles a small bundled timer in a temporary directory, runs it and removes the executable.

On a Mac, finish Xcode’s first launch and install the iOS simulator runtime. Choose **Run**, confirm the scheme, select a simulator and verify the bundle ID. The sample supports static analysis. Add a test target to the scheme before running `xcodebuild test`. For a physical iPhone, select your signing team in Xcode. [Free Personal Team profiles](https://developer.apple.com/help/account/basics/about-your-developer-account) expire after seven days.

**Optional screenshot without a local Mac**

1. In a SwiftUI project, choose **Release → Add GitHub Actions workflow**. This creates a local `.github/workflows/ios-simulator.yml` file. Review it before sharing code. Keep credentials outside the repository.
2. The workflow expects the Xcode project at the repository root. Adjust nested paths if needed. If you choose to upload, include the shared scheme and workflow on the default branch. Check [Actions usage and costs](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and [run manually](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
3. The macOS runner builds and launches the app, preferring iPhone 16 Pro or another available iPhone. Download and extract `ios-preview` within three days. Choose **Release → Show PNG in Studio**. The result is a still image.

## Libraries, editor and release

- **Tools** shows examples of what each extension or tool adds. [Library examples](production.md) illustrates 32 options for SwiftUI, Compose and Flutter. In a project, choose **Manage dependencies**. Pick individual libraries from **Navigation and state** or **Network and graphics**, or enter a Gradle coordinate or Flutter package with a version. Review the proposed lines. Auto Save opens a separate draft. For a clean document with Auto Save off, you can save and review a build or `pub get` as a separate step. SwiftUI suggestions offer repository links for [Xcode package dependencies](https://developer.apple.com/documentation/xcode/adding-package-dependencies-to-your-app).
- **Style** offers Midnight and Nordic dark themes, Cloud and Linen light themes, accents, glow and optional code highlighting. Choose the VS Code theme separately with **Preferences: Color Theme**.
- **Workspace layout** offers Automatic, Compact and Full workspace. Automatic gives code 64% when creating a fresh two-column split. For an existing split, select **Fit code and phone** with exactly two editor groups. Compact keeps project controls under **Project**. Use the shortcuts to toggle sidebars and the terminal or focus on the device. Multi-screen detection depends on the host. **Move Studio into a new window** lets you drag the [separate window](https://code.visualstudio.com/docs/configure/custom-layout#_floating-windows) to another display.
- **Terminal** opens in the current project. [Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt) and [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) are optional. Sign in through each extension and review its permissions, code sharing and fees.
- **Release** provides platform-specific build and archive actions. Open [Release review](production.md#review-an-editable-project) to inspect identifiers, permission hints, icon and launch artwork, versions and packaged outputs. Check app IDs, icons, versions and signing before distribution. See [Android app signing](https://developer.android.com/studio/publish/app-signing) and [Apple Developer enrollment](https://developer.apple.com/programs/enroll/) for store requirements. A successful build still needs distribution and store review.

## Expo and web projects

Under **Projects**, create or open an Expo app with Node.js. Install Expo Go on your iPhone, [sign in with the same account](https://docs.expo.dev/get-started/start-developing/) in the CLI and app, then scan the terminal QR code. Expo cloud builds send source to Expo and may consume paid quota. Check the target account before submitting a build.

For mobile web, copy **Trails**, open a public folder with `index.html` or connect a local HTTP server on `localhost` or `127.0.0.1`. Studio uses Chromium. To test a static project in Safari, choose **Connect phone**, approve sharing and scan the QR code on the same trusted Wi-Fi network. Anyone with the URL on that network can read shared files over unencrypted HTTP. Share only public content and avoid entering passwords. Sharing stops after 30 minutes, on project change, when you close Studio or when you choose **Stop**. Stop external development servers in their terminals.

## Develop the extension

Press **F5** in the source workspace for an Extension Development Host. The extension runtime and offline tests use the files in the checkout. The [Marketplace packaging workflow](publishing.md) uses npm to install development tools. See the [MIT license](../LICENSE), [third-party notices](../THIRD_PARTY_NOTICES.md) and [planned improvements](next-steps.md).

```powershell
# Unit tests with Node.js 22+
node scripts/ci.js verify
node --test "test/*.test.js" scripts/ci.test.js

# Build the offline test VSIX and check a fresh installation in an isolated Windows profile
.\scripts\package.ps1
$version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
node .\scripts\check-vscode.js ".\dist\local\mobile-workbench-$version.vsix"
```

To install the tested package in your regular VS Code profile, first [disable any earlier build from the previous publisher](#upgrade-from-the-local-build). Then run the following command in the same PowerShell session.

```powershell
code --install-extension ".\dist\local\mobile-workbench-$version.vsix"
```

The default unit tests simulate SDK commands and task events. The [manual verification workflow](verification.md) can also build real projects when explicitly dispatched. Validate native builds, signing, simulator behavior and physical devices on each intended target.

# Mobile Workbench setup

Explore a sample first, then open **Setup** and choose SwiftUI, Compose, Flutter or Expo. Review the selected components, uncheck anything you already manage elsewhere, and approve the displayed commands. You can also use one row at a time. A guide opens a vendor page where you complete that step yourself.

The checklist reads file metadata and VS Code's extension list. It does not run discovered programs, contact package registries or approve licenses. A detected file does not establish version compatibility. Refresh after an installer finishes. Restart VS Code if an installer changed your system PATH. The next group of installation buttons becomes available when the necessary tools have been detected.

Installers can download other dependencies, use several GB of space, update PATH or request administrator access. Read the license prompts in the task terminal. The commands in a batch run in order. **Tasks → Terminate Task** cancels the running task and stops the remaining batch. Completed changes remain installed.

## Android on Windows, macOS or Linux

1. Set up a JDK. The Compose sample uses JDK 17, Gradle Wrapper 8.13 and the [Android Gradle Plugin 8.11](https://developer.android.com/build/releases/agp-8-11-0-release-notes). Check the detected compiler version. You can choose another JDK under SDK folders.
2. Choose [Android CLI](https://developer.android.com/tools/agents/android-cli/download) or [Android Studio](https://developer.android.com/studio). If using Android Studio, complete its setup wizard, then open **Tools → SDK Manager → SDK Tools** and enable Android SDK Command-line Tools. Refresh the checklist.
3. For the bundled Compose sample choose API 36, Build-Tools 35.0.0 and Platform-Tools. Workbench uses [sdkmanager](https://developer.android.com/tools/sdkmanager) in an existing SDK with Java, or [android sdk install](https://developer.android.com/tools/agents/android-cli/commands/sdk_install). Review the SDK licenses when prompted.
4. To test without a phone, choose Android Emulator and **Virtual phone**. The [Android CLI route](https://developer.android.com/tools/agents/android-cli/commands/emulator_create) requests a medium phone and may fetch its own image. For [avdmanager](https://developer.android.com/tools/avdmanager), select the Google APIs image matching the host CPU and keep the default hardware profile when prompted. The generated AVD name is `Workbench_API_36`. No force-overwrite option is used. Alternatively create an AVD in Android Studio Device Manager.
5. Check [virtualization support](https://developer.android.com/studio/run/emulator-acceleration). Hardware and OS support vary. Workbench offers images for x64 hosts and Apple silicon when running a native arm64 VS Code. For other architectures, follow the manufacturer's instructions or use a physical Android device.
6. Make an editable copy of the demo and use **Build Debug**. Gradle fetches dependencies including Compose and Material 3. Start an AVD or authorize a USB device, then choose **Run** and the destination. The model picker only changes the layout preview. It does not change the AVD or the physical device.

Windows uses WinGet when available. On macOS the checklist can use an existing Homebrew installation for the JDK, Android Studio, Flutter and CocoaPods. Debian-based Linux systems with sudo and apt-get can install the JDK, Git and selected [Flutter prerequisites](https://docs.flutter.dev/install/manual) interactively. On other setups follow the linked installers. The extension does not switch on virtualization or change firmware settings.

## Local SwiftUI on Windows

Open a trusted workspace and select **Projects → SwiftUI → Explore demo → Run locally**. The play icon above the phone also works in a narrow split. On Focus, press **Start**, wait for the first tick, pause and select a task. You can rotate, zoom and scroll. Click **Reload** to reset the app or **Stop** to return to the single-file sketch.

For your own app, open a Swift file and choose **Mobile Workbench: Run SwiftUI locally (subset)**. Studio looks for a containing Xcode project or workspace within the open folder. It reads the Swift files in that project, including current editor buffers, and starts at the app's `WindowGroup`. Without a project it reads the selected file. Without an app declaration it uses `ContentView` or the first available view. You can select the project explicitly with **Projects → SwiftUI → Open project**. Saving a Swift file under the app folder restarts the session. Compare devices keeps the interactive session running. Hiding Studio, leaving the preview and comparison views, changing projects or closing Studio stops it. [Focused preview](large-projects.md) limits the selection to a screen and its dependencies. State lives in memory for the session.

The interpreter supports a subset of Swift and SwiftUI, including the following features.

- Use simple `View` structs, direct initializer assignments, `@State`, `@Binding`, scalar expressions, interpolation, some `String(format:)` conversions, flat arrays, ranges, conditionals and small action methods.
- Combine stacks, scrolling, text, buttons, text fields, toggles, sliders, steppers, progress views, disclosure groups, labeled content, lists, `ForEach`, simple `NavigationLink` destinations and a back button. Layout, symbols, colors and typography are approximations. Use sample values for input fields.
- Test tap actions and simple tasks with `.task(id:)`, `guard`, `while` and `Task.sleep`. Clocks use local JavaScript timers. Timing, cancellation and app lifecycle can differ from Swift concurrency.

This mode uses a local parser and browser controls. It does not invoke Xcode, compile project code, run build scripts or load packages. It cannot run an IPA, access native iOS frameworks, perform network requests or validate device behavior. Some style modifiers are ignored. Unsupported expressions or views can stop the session with a diagnostic. Check the source, then press **Run locally** again.

The project scan skips links, hidden folders and common dependency, test and build folders. It uses the project tree without resolving Xcode target membership. Limits include 128 files, 512 KiB per file, 2 MiB total, 22,000 tokens per file, 256 elements per array and bounded work per update. Separate apps and targets with duplicate view names may need separate folders.

## SwiftUI and iPhone

On a Mac, [install Xcode](https://apps.apple.com/app/xcode/id497799835), open it once to finish setup and refresh. Choose the iOS simulator component to download platform support. For diagnostics, check the installed runtimes and the available devices. Then copy the SwiftUI sample and build or run it. On a physical phone, configure [device trust, Developer Mode and code signing](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device) in Xcode.

The optional [Swift compiler on Windows](https://www.swift.org/install/windows/) needs C++ tools and a Windows SDK. Check your eligibility for Visual Studio Community before installing. For existing Visual Studio installations, add the components in Visual Studio Installer. This supports ordinary Swift packages. Apple’s [iOS toolchain](https://developer.apple.com/xcode/system-requirements/) requires macOS and Xcode.

On Windows or Linux, after installing the Swift toolchain, refresh **Setup → SwiftUI** and select **Focus · Swift CLI → Run test**. Review the compiler and executable paths in VS Code. Workbench compiles the bundled [FocusDemo.swift](../src/FocusDemo.swift) using `swiftc` in a new temporary directory. If compilation succeeds, the terminal shows the countdown, pause and completion checks and a 50-minute task list. Workbench removes the executable after the test. This is a standalone Swift console program. It uses no SwiftUI, simulator or project files.

For a real iPhone test from Windows with a **React Native** project, set up Node.js, create a project with Expo, install Expo Go on the phone and [sign into the same Expo account](https://docs.expo.dev/get-started/start-developing/) on both the phone and the CLI. Scan the development server's QR code on the same Wi-Fi network. Expo Go cannot execute SwiftUI projects.

## Flutter

Install Git and refresh. Workbench can clone the stable release from [Flutter’s repository](https://github.com/flutter/flutter) into a new `flutter` subfolder and remember that SDK after a successful clone. Choose a writable parent directory without spaces on Windows. The [Flutter extension workflow](https://docs.flutter.dev/install/with-vs-code) is another option. Check Flutter Doctor to verify the SDK and target toolchains. The first run may download Dart and other artifacts.

For [Android builds](https://docs.flutter.dev/platform-integration/android/setup), the checklist offers Build-Tools 36.0.0 and NDK 28.2.13676358 for the Flutter 3.50 template, following the [Flutter toolchain defaults](https://github.com/flutter/flutter/blob/stable/packages/flutter_tools/lib/src/android/gradle_utils.dart) and [AGP 9.3 compatibility table](https://developer.android.com/build/releases/agp-9-3-0-release-notes). CMake 3.22.1 is optional. Verify plugin-specific versions in the project. For [iOS builds](https://docs.flutter.dev/platform-integration/ios/setup), install Xcode on a Mac and add CocoaPods where required. Generate the platform folders once for the bundled Flutter demo before building it.

## SDK folders and AI permissions

Use the folder picker to choose a trusted SDK installation root. Select the folder again and choose automatic detection to remove the override. Overrides apply across local projects in the current VS Code profile. Workbench stores these in its local extension state. Workbench passes SDK variables to its own tasks without editing shell profiles. Other extensions may require their own SDK settings.

| Setting | Choose the folder containing |
| --- | --- |
| JDK | `bin/javac` or `Contents/Home/bin/javac` |
| Android SDK | `platforms`, `cmdline-tools` or `platform-tools` |
| Android Studio | `bin/studio`, `bin/studio64.exe` or the macOS app bundle |
| Flutter | `bin/flutter` or `bin/flutter.bat` |
| Swift | `bin/swift` or `usr/bin/swift` |
| Xcode | Choose `Xcode.app` |

Codex and Claude are optional and left unchecked. Install an agent only if you intend to use it. Open the provider's extension to sign in and review workspace access and billing. Workbench does not collect AI tokens or send the project to an AI service during setup.

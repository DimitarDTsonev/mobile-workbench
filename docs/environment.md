# Environment manager

Open **Setup** and choose SwiftUI, Jetpack Compose, Flutter or Expo. The first checklist detects tools by location. This step runs no compiler, build script, installer or SDK manager. Installed status describes the detected files.

## Check the selected framework

1. Select **Check environment**. The confirmation lists the relevant executable paths, commands and local checks. Review the paths and approve only tools you trust. A tool such as Flutter may initialize a cache or download dependencies on its first run.
2. Read the report for the active project, or the bundled Compose requirements when there is no matching saved project. A check mark identifies a passed check. An exclamation mark identifies an issue. The information marker identifies an optional component, a manual check or an unverified assumption. A successful version probe cannot guarantee a successful build.
3. Choose the suggested action beside a result. **SDK folder** lets you point at a compatible installation. Other actions open the existing installer review, the vendor guide or a diagnostic task. No license is accepted automatically. Android package installation verifies the expected components after the task completes.
4. Choose **Check again** after a change. The latest report is a timestamped snapshot. If the selected tools or project change, start a new check. Restart VS Code after changes to your system PATH. Confirm the result by building and running the sample for your target.

The report includes CPU architecture, RAM, free disk space for the project or home folder and, if detected, the Android SDK. On Windows the report also checks a separate user profile drive, where tools may still write data. The low-space reminder at 8 GiB is a Workbench suggestion. SDKs, virtual devices and caches may require more room. Checks are cancellable and each tool has a 12-second timeout. If a probe times out, run the vendor diagnostic separately.

### What gets checked

- **Compose and Flutter.** Workbench reads conventional Gradle wrapper, build, settings and version catalog declarations for the selected project after approval. Project scripts and wrappers are never executed by this check. It compares recognized versions against Google's [Android Gradle Plugin minimum Gradle versions](https://developer.android.com/build/releases/about-agp) and the [Gradle Java compatibility table](https://docs.gradle.org/current/userguide/compatibility.html). The bundled Compose project uses [AGP 8.11](https://developer.android.com/build/releases/agp-8-11-0-release-notes), Gradle 8.13, API 36 and Build Tools 35.0.0. Workbench recommends JDK 17 for this sample. Dynamic settings, custom modules, alternate build configurations and per-project overrides need manual review. Workbench checks the selected JDK. Gradle and Flutter can choose a different JDK through local overrides.
- **Android SDK.** The report checks for the SDK platform, Build Tools, ADB version and [emulator acceleration](https://developer.android.com/studio/run/emulator-acceleration). A license file is only evidence that some terms may have been accepted. Use **Review** to check pending terms via [sdkmanager](https://developer.android.com/tools/sdkmanager) and decide in the terminal. Setup prefers [Android CLI](https://developer.android.com/tools/agents/android-cli/commands/sdk_install) for package installation when available.
- **Flutter.** Check the Flutter and Git versions. Use [Flutter Doctor](https://docs.flutter.dev/reference/flutter-cli) for device, SDK and plugin configuration. If the project's Android folder is missing, use **Add Android and iOS** after reviewing the file generation step.
- **SwiftUI.** On macOS, check Xcode's version and first-launch status, Swift availability and a simulator runtime. On Windows and Linux, the Swift CLI is optional. Run supported interactions locally, then use **Devices** for a physical iPhone build with a Mac runner.
- **Expo.** The report checks Node.js and npx. Verify the [Expo prerequisites](https://docs.expo.dev/get-started/create-a-project/) for your chosen SDK.

### Preinstall the Android NDK for Flutter

If a Flutter Android build stops while Gradle tries to download the NDK, open **Setup → Flutter → Check environment**. The [Flutter 3.50.4 template](https://github.com/flutter/flutter/blob/3.50.4/packages/flutter_tools/lib/src/android/gradle_utils.dart) uses NDK `28.2.13676358`. The report recognizes this default for that SDK and an app using `flutter.ndkVersion`. It also recognizes a single numeric version string in the app module's `android/app/build.gradle` or `build.gradle.kts`. Other SDK defaults, scripts and plugin requirements need manual review.

1. Select the Android SDK folder that Gradle uses. Check `sdk.dir` in `android/local.properties` if available. Allow several GB of space on the SDK and temporary drives.
2. If the required version matches the preset, choose **Android NDK · 28.2.13676358** in the Flutter checklist. This component stays unselected in both presets. Review the command and approve it to start. Workbench prefers the Android CLI package `ndk/28.2.13676358` and uses `sdkmanager` with `ndk;28.2.13676358` on older installations. Review any licenses in the terminal.
3. If the project needs a different version, open [Android Studio → SDK Manager → SDK Tools → Show Package Details](https://developer.android.com/studio/projects/install-ndk) and select the required **NDK (Side by side)** revision. Existing versions can coexist. Workbench leaves project files unchanged.
4. Choose **Check again**, then retry the Android build. Workbench looks for `source.properties` and the [host Clang compiler](https://developer.android.com/ndk/guides/other_build_systems) inside `ndk/<version>`. If the installer reports success and either file is missing, verify the selected SDK path and repair that revision in SDK Manager. Linux ARM64 requires a newer NDK with host support, so Workbench shows the guide there.

## SDK profiles

Select **SDK paths** to pick trusted folders, then **SDK profiles → Save profile** to capture the current paths for this framework under a name. Save another profile for a different version. Choose **Apply profile**, inspect the listed paths and approve. A missing tool prevents application of the entire profile. Paths with no saved selection use automatic detection.

Profiles are local to the extension's VS Code profile. Applied SDK folders affect new Workbench tasks and terminals in all local projects. They do not edit the system PATH, reorder existing terminals or change your project files. **Remove profile** deletes the saved selection and leaves the active paths and software intact. **Auto-detect** clears explicit path selections for the chosen framework after approval.

## Isolated SDKs on Windows

A trusted local workspace with supported SDKs in `.work/sdk` can offer **Use isolated SDKs**. Only use this for installations you have verified. The folder contains executable programs in your workspace. Review all listed paths before enabling them. Closing or reloading the window, changing workspace folders or selecting **Stop using isolated SDKs** restores normal selections for future commands. Existing terminals retain their environment until closed.

| Existing directory inside `.work/sdk` | Use |
| --- | --- |
| `jdk`, `android`, `flutter` | Selected JDK, Android SDK and Flutter installation |
| `gradle` | Gradle user home |
| `pub` | Dart package cache |
| `user/.android` | Android user home |
| `tmp` | TEMP and TMP |

Workbench only uses detected directories. Create missing cache directories before enabling the session if required. The session adds Windows system tools and Windows PowerShell to its command search path. This feature selects local folders. It does not sandbox SDKs or prevent every write to other drives. Global profiles stay unchanged while this temporary selection is active.

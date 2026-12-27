# Mobile Workbench

**Preview SwiftUI, Jetpack Compose and Flutter layouts beside your code in VS Code.** Choose from [151 screen profiles](docs/devices.md), check where labels wrap and try SwiftUI interactions on Windows before installing a mobile SDK.

Free preview 1.2.0 · Desktop VS Code 1.90+ · Windows, macOS and Linux · English and Bulgarian

![The Focus timer and task list beside ContentView.swift in VS Code](docs/focus.png)

## Try the Focus timer

1. Open a trusted local folder in VS Code. Run **Mobile Workbench: Open** from the Command Palette.
2. Select **Projects → SwiftUI → Explore demo**, then **Run locally** in Studio.
3. Press **Start**, watch the timer tick and check off a task. Choose **Compare devices** to see the same session on two or three screen sizes.

To edit the example, return to **Studio**, choose **Create project** and open the code. Replace “Plan the day” with a longer task, save and compare the layout in portrait and landscape.

![The same Focus layout on iPhone 16 Pro, Galaxy S23 and Galaxy A05s screen profiles](docs/phones.png)

## What can I test?

| Goal | How it works |
| --- | --- |
| Check a layout offline | **Code sketch** reads common controls and layout values from a Swift, Kotlin or Dart file. Device frames approximate screen dimensions and safe areas. |
| Try SwiftUI interactions | **Run locally** interprets [supported views and actions](docs/setup.md#local-swiftui-on-windows) with web controls. Native iOS APIs and hardware behavior require a native build. |
| Run Android builds | **Setup** checks your tools. With the Android SDK and project dependencies installed, build a Compose or Flutter APK, run an emulator or [test on a phone](docs/hardware.md). |
| Build for iOS | Local builds and Apple's simulator require Xcode on macOS. Optional [GitHub Actions builds](docs/cloud.md) use a macOS runner and may incur charges. Installing the IPA requires separate signing. |

Use a local desktop workspace. Remote SSH, WSL, dev containers and browser workspaces are unsupported.

**Upgrading from the local 1.1.0 build?** Disable `local-tools.mobile-workbench` before installing `DimitarTsonev.mobile-workbench`. [Migration steps](docs/getting-started.md#upgrade-from-the-local-build)

## Try it on an iPhone

From **Devices → iPhone**, share a supported SwiftUI preview or static web project by QR code. To keep one Home Screen icon, add it manually in Safari or choose **Icon profile QR**. Review the **unsigned profile** in iPhone Settings. Only install it if it contains one removable Web Clip with the expected name and address. Use **Resume app** for later sessions. [Setup and removal](docs/phone-preview.md#open-from-the-iphone-home-screen)

**Share only on trusted Wi-Fi.** Sharing starts with your approval and lasts up to 30 minutes. While sharing is active, anyone on the network with the link can access the shared content over unencrypted HTTP. Use sample data and keep the reusable link private.

## Resources

[Getting started](docs/getting-started.md) · [SDK setup](docs/setup.md) · [Layouts and debugging](docs/workspace.md) · [Privacy and permissions](docs/privacy.md) · [Release notes](CHANGELOG.md)

[Report an issue](https://github.com/DimitarDTsonev/mobile-workbench/issues) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

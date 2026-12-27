# Testing on a physical phone

Open a **trusted local** VS Code workspace. The phone model in the design preview controls the picture. To use a real device, run a scan and select the connected phone. If two phones have the same model name, check the device identifier in the confirmation dialog before proceeding.

| Computer | Android | iPhone or iPad |
| --- | --- | --- |
| Windows | USB and Wi-Fi, APK install, launch, recent and live app logs | USB detection and Apple Devices guidance |
| macOS | USB and Wi-Fi, APK install, launch, recent and live app logs | Xcode device list, signed app install, launch, Console guidance |
| Linux | USB and Wi-Fi, APK install, launch, recent and live app logs | USB detection when the system exposes USB product names |

Opening the panel runs no device commands. Each scan, wireless change, install, launch or log request needs approval in VS Code. A scan is a snapshot. Scan again after reconnecting a cable, granting access, switching networks or restarting an emulator. These commands run on the local extension host. Use a local VS Code window for WSL, container or SSH projects.

## Windows and an iPhone 16 Pro

1. Open **Apple Devices** on the PC. Connect the unlocked iPhone with a USB-C cable that supports data. Approve **Trust This Computer** only on a computer you trust. Check that the iPhone appears in the Apple Devices sidebar. [Apple's USB troubleshooting guide](https://support.apple.com/en-us/108643) covers drivers, cables and trust prompts.
2. Scan for iOS devices and approve the read-only Windows check. It uses [Get-PnpDevice with the present-only filter](https://learn.microsoft.com/en-us/powershell/module/pnpdevice/get-pnpdevice) to look for portable devices whose name contains iPhone or iPad. Custom names and driver differences can hide a connected phone from this check. Use Apple Devices to verify it.
3. Choose how you want to test. A phone preview in Safari shows the shared preview. A native SwiftUI test requires an iOS device build with valid signing and provisioning. You can build and run it with [Xcode on a Mac](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices), or have a developer distribute a signed build through [TestFlight](https://testflight.apple.com/) and accept the invitation on the iPhone.

The Windows scan cannot compile, sign, install or launch iOS binaries. Saving an IPA in Files does not install it. Linux detection reads USB vendor and product names from sysfs and has the same deployment limits.

## Android on Windows, macOS or Linux

1. Install Android SDK Platform-Tools. In **Setup** select the SDK directory containing `platform-tools` if detection fails. See the [setup guide](setup.md) for build dependencies.
2. Choose a connection from [Android's ADB instructions](https://developer.android.com/tools/adb).
   - **USB**. Turn on Developer options and USB debugging. Connect a data cable, unlock the phone, scan and approve the computer's debugging key on the phone. Scan again if the row says **Authorize on device**. Windows may require an OEM USB driver. Linux may require USB permissions.
   - **Wi-Fi on Android 11 or later**. Use a trusted network shared by the computer and phone. In Developer options open **Wireless debugging → Pair device with pairing code**. Choose **Pair** in Workbench, enter the displayed private IPv4 address and pairing port together, for example `192.168.1.23:42001`, then confirm and enter the six-digit code. If the device does not appear automatically, choose **Connect** using the address and port on the **main** Wireless debugging screen. The two ports usually differ. Guest networks can block peer connections.
3. Select an authorized device. Confirm **Install / update APK** only after checking the exact APK, device and SDK path. Use a single installable APK built for that device. A Play Store bundle (`.aab`) and split APK sets need a different deployment flow. [ADB's install command](https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/docs/user/adb.1.md) uses `-r` so an existing app with compatible signing may be updated. A signature mismatch can prevent updates. Workbench never uninstalls an app to work around that.
4. Choose **Launch** and verify the installed variant's application ID, including any debug suffix. For recent logs, open the app first and request **Recent logs**. The extension looks up the main process and asks [Logcat](https://developer.android.com/tools/logcat) for up to 150 recent lines filtered to that PID. Look in **View → Output → Mobile Workbench · Logcat**. A process restart, a separate process or a device without the required shell tools can limit results.
5. **Disconnect** targets only the selected Wi-Fi connection. To revoke access, open Wireless debugging on the phone, select the paired computer and tap **Forget**. Disable debugging when finished.

### Confirm an Android update

Tap **Check version** on the authorized device and confirm the exact application ID. Workbench reads that package's [dumpsys](https://developer.android.com/tools/dumpsys) report after approval. It shows just the version name and code when Android provides them. Install the selected update, approve **Check version** again and compare. For a downgrade, raise the version code and rebuild. If a signature mismatch blocks the update, use the original signing key or a separate debug application ID. Uninstalling an app can erase its data.

### Follow the running app

Select **Live Logcat** after launching the app. Enter the application ID, choose a minimum severity and optionally enter a case-insensitive search string. Review the commands before authorizing. The search string is applied locally to matching app logs. To change it, stop and start the stream again.

Open **View → Output → Mobile Workbench · Logcat** to see a rolling window of up to 400 recent lines, each capped at 2048 characters. Use **Stop Logcat** at the top of Devices to stop immediately. A stream ends after 15 minutes or when Studio is closed, you switch projects, scan again or change the device connection. Every five seconds Workbench checks the selected transport and process ID. If the process changes, restart the stream. Android Logcat options vary by Android version. Workbench does not fall back to reading the entire device log.

## iPhone or iPad on macOS

1. Choose a full Xcode installation in **Setup**. Use [Xcode's device workflow](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) to pair, enable Developer Mode if prompted and select the development team and signing configuration.
2. Build for the physical device. In Xcode's Products group, reveal the signed `.app` in Finder. A simulator build or compressed IPA is unsuitable for this action.
3. Approve an iOS scan. Choose the paired phone and confirm **Install** with the correct app bundle. Workbench checks the bundle structure. Xcode and the phone enforce signing, provisioning and platform compatibility. Choose **Launch** and enter the exact bundle identifier. These actions use [Apple's devicectl commands](https://developer.apple.com/documentation/xcode/interacting-with-devices-using-the-command-line). If the device is unavailable, unlock it, reconnect by cable and verify Xcode can run the app.
4. For device logs, use [Console on the Mac](https://support.apple.com/guide/console/view-log-messages-cnsl1012/mac). Select the phone in the sidebar, start streaming and filter for your process.

## Record a test against the right build

1. After selecting a package or downloading an IPA, choose **Test APK** or **Test IPA** in Devices. Workbench identifies the selected file with a local SHA-256 digest. The IPA digest describes the selected package before external signing. A Mac's direct signed `.app` installation remains a separate Xcode operation.
2. Enter a device and OS label plus the app's version and build number. These are your observations. Omit serial numbers, account names and sensitive information.
3. On the phone, perform each step and record **Passed** or **Failed**. A failed step stays open for a retest. Check signing for an IPA, installation or update, startup from the app icon, a core interaction and returning from the background. Closing the extension or changing projects leaves earlier checks in the local history. Start a new record for a fresh test on a different build or phone.
4. For a browser preview, start [Home Screen sharing](phone-preview.md#open-from-the-iphone-home-screen) and choose **Test Home Screen**. Check the icon, standalone display, scrolling and interactions. To verify reconnection, stop sharing, enable **Resume app** and tap the original icon. The preview has its own record. Passing this check does not verify a native build.
5. Under **Manual results**, inspect the last 12 records for the project and platform. **Export JSON** writes a new local file containing the observations, version labels and build digests where applicable. **Clear history** removes the local records after confirmation. Files exported previously are left in place.

## Data handling

The extension keeps device identifiers in memory and sends temporary selection IDs to the panel. It removes the temporary Xcode device report after reading it. The Android pairing code goes through the tool's standard input. ADB and the phone can retain pairing credentials after a session. Android logs can include personal data and VS Code can retain Output content. Workbench masks several common token and password patterns. This cannot identify all private details. Review Output before sharing it. Device test records exclude Logcat output, sharing links, local package paths and raw device identifiers.

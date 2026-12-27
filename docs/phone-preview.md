# Try SwiftUI on your phone

Use the phone as your second screen while you edit Swift in VS Code. This preview works with a Windows PC and an iPhone on the same trusted Wi-Fi network. The computer interprets a [subset of SwiftUI](setup.md#local-swiftui-on-windows) and sends the screen to the browser. Native testing requires a separate build.

## Open from the iPhone Home Screen

Use **Devices → iPhone → Home Screen app** with the SwiftUI demo, a supported SwiftUI project or a static web folder. This creates a live web app with its own icon. You still need the computer for the preview. IPA signing and installation are separate operations.

The icon defaults to the project name and Workbench artwork. Optionally select **Rename** and **Choose PNG**. Use a square 180–1024 px PNG up to 512 KiB. Workbench keeps a local copy for this workspace. Choose one setup method per project. If you switch from a manual Safari icon to a profile, remove the manual icon first to avoid a duplicate.

### Set up one icon with a profile

1. Select **Icon profile QR**, review the network and confirm sharing. On the same trusted Wi-Fi, scan the code with the iPhone camera, open the link in Safari and allow the profile download.
2. Open **Settings → Profile Downloaded**. Review the details. Workbench creates an unsigned `.mobileconfig` containing one removable, full-screen [Web Clip](https://developer.apple.com/documentation/devicemanagement/webclip). Check the name and preview address against Workbench. Cancel if they differ or if you see extra settings, certificates or device management enrollment.
3. Tap **Install** and follow the prompts. iOS deletes a pending download after eight minutes. If it expires, scan again while sharing is active. See [Apple’s profile installation guide](https://support.apple.com/en-us/102400).

Workbench keeps the profile in memory during this session only. Each profile download link is unique to its session. The downloaded file contains the reusable preview address, so keep it private.

### Set up manually in Safari

Select **Home Screen QR**, confirm sharing and scan on the same trusted Wi-Fi. Open the link in Safari and tap **Share → Add to Home Screen**. Depending on the Safari layout, open the Page menu to find Share. Switch on **Open as Web App** if available and tap **Add**. See [Apple’s iPhone guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios).

### Reuse, update or remove the icon

Tap the icon to open the full-screen preview. Links outside the app can open in the browser. Keep VS Code running and the Workbench tab open. Sharing stops after 30 minutes or when you close the panel, switch projects or select **Stop sharing**. For later sessions, select **Resume app** for the same project and tap the existing icon. You can skip the download and installation. This preview requires a live connection and has no offline cache.

**Privacy and reuse.** The Home Screen link is stored in VS Code secret storage. Resuming the link restores access to everyone who has a copy. Static projects expose their public web files. SwiftUI previews serve the rendered screen. Select **Stop sharing** and **Forget link** when you no longer want to reuse an address. This invalidates the link for future sessions. Remove the icon on the phone separately.

**If the icon stops working**, check Wi-Fi and select **Resume app**. If the computer's IP address changed or the port is busy, restore the original address and port if possible. Otherwise, stop sharing, choose **Forget link** and repeat your chosen setup with a new address.

**To update the name, artwork or address**, use **Icon profile QR** again for the same project. Workbench reuses its profile identifiers. Review the replacement before installing it. To remove the profile, select the matching entry in [Settings → General → VPN & Device Management](https://support.apple.com/guide/iphone/iph6c493b19/ios) and tap **Remove Profile**. For a manually added Safari icon, remove the old Home Screen entry before adding it again.

A static project with its own restrictive content security policy or external base URL may need to adjust those settings. Workbench adds metadata to the served response only. Your project files stay unchanged.

## First run

1. Open a trusted local folder in VS Code for desktop. In Mobile Workbench, choose **Projects → SwiftUI → Explore demo**. For an editable project, create a copy of the demo or select your own project.
2. Select **Devices → iPhone → Live preview → Show QR code**. If prompted, select the network connected to your phone. Read the sharing details and choose **Enable for 30 minutes**.
3. Scan the QR code with the iPhone camera and open the link in Safari. Leave VS Code running. On the Focus screen, tap **Start**, watch the timer tick, then pause or check off a task.
4. Save an edit to a Swift file in the selected project. Each connected page starts over with the saved files. Unsaved editor changes stay on the computer. The circular arrow in the phone header resets your own page.
5. Choose **Stop phone sharing** in the VS Code status bar when finished. Closing Studio or changing projects also ends sharing. Ordinary QR previews get a new link for each session.

Up to three pages can run independently. Reconnecting resets the page state. If the preview pauses on unsupported code, use **Run locally** in Studio for diagnostics. Save a correction to retry. Check the final layout, device hardware and performance using a native build.

## Transfer a package

Stop any current preview. Under **Devices**, select **iPhone → Choose IPA** or **Android → Choose APK**, select a file and click **Share by QR**. Review the exact file and network before enabling access. Scan the new code and tap **Download IPA** or **Download APK**. Only the chosen package is available. If you rebuild or replace the file, select it again. The transfer count records full responses sent by the computer. It cannot confirm installation.

- On iPhone the download saves the IPA file. Opening a downloaded file in Safari does not install a native iOS app. Use a valid signing and installation method for your device. See [SwiftUI and iPhone](setup.md#swiftui-and-iphone).
- On Android, open a downloaded APK to review the system installation prompt. Install only builds from trusted sources.

Workbench checks the file extension and ZIP header. It does not validate package contents or signatures. Stopping sharing cannot remove a copy already downloaded.

## Privacy and connection checks

The QR code contains a private IPv4 link. Only the Home Screen option reuses the link after you explicitly enable sharing again. Anyone who can reach the computer and knows the link can see the rendered screen and interact with a separate preview, or download the selected file. HTTP traffic is unencrypted. Use a trusted network, share the QR code only with intended testers and keep passwords, real customer information and other sensitive data out of the demo. Swift source files and parser diagnostics stay on the computer. Text rendered by the app is visible to testers. Password controls are disabled.

If the phone cannot connect, check that the phone and computer are on the same network and that the link is still active. Guest networks can block communication between devices. If your PC has multiple network adapters, restart sharing and select the adapter used by your phone's network. Keep the computer awake and the Studio tab open.

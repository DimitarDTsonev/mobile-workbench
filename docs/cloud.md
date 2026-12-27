# Build an iPhone app from Windows

Use this route for a complete SwiftUI or Flutter project. GitHub Actions runs Xcode on a hosted Mac. The result is **MobileWorkbench-unsigned.ipa**, an iPhone application package that still needs a signature before iOS can install it. The model selected in the editor only controls the preview.

## 1. Prepare the project

Open a trusted local project in Mobile Workbench. Select **Devices → iPhone → Prepare workflow** and review `.github/workflows/ios-device.yml`. Preparing this file only writes to the project. It can coexist with the separate simulator screenshot workflow.

| Project | Files expected at the GitHub repository root | Build choice |
| --- | --- | --- |
| SwiftUI starter | `Focus.xcodeproj/` including its shared scheme, plus `Focus/` | Choose `swiftui`, scheme `Focus`. |
| Existing SwiftUI app | An Xcode project or workspace and its source files | Pick the container and its shared app scheme. When several containers exist, enter the full directory name in GitHub, such as `Example.xcworkspace`. |
| Flutter | `pubspec.yaml`, `lib/main.dart`, assets and local packages, plus `ios/` if customized | Choose `flutter`. The runner creates a missing iOS scaffold in its temporary checkout. Your local Dart files stay unchanged. |

Review the files before publishing. Keep credentials, private signing keys, local configuration, build outputs and unrelated projects out of the repository. Include required source files, resources, shared schemes and lockfiles. The template assumes public dependencies and a standard release configuration. Private package registries, custom build scripts, CocoaPods setup in native SwiftUI projects, Flutter flavors and nonstandard layouts can require a custom workflow.

### Send your code for the first build

For a small app, save your work and choose **Review & upload**. Select the required files in the VS Code picker. For the SwiftUI demo choose both Swift files, `project.pbxproj`, the shared `.xcscheme` and the workflow. Only the workflow is preselected. For the Flutter demo select `pubspec.yaml`, `lib/main.dart` and the workflow. This shortcut uses a fixed list of allowed file types. It excludes links, build products, many local configuration files and unrelated workflows. The picker applies project `.gitignore` rules before reading eligible file contents. A local scan also checks for private keys, common access tokens and credential-like values. These checks cannot identify all private information. Review every selection.

Confirm access through the VS Code GitHub provider, enter an unused repository name under your account, then review the destination and file count. Confirm **Upload files** to create a private repository and send only those saved files. An interrupted initial upload can leave a private repository in your account. Check GitHub before retrying.

For an update, select **all** required files again, including unchanged ones, and keep the suggested repository name. The extension reads the private branch and [Git tree](https://docs.github.com/en/rest/git/trees) for the last snapshot. Review additions, edits, removals and retained paths. Select **Continue to confirmation** at the top of the list. Selecting a file or pressing Escape cancels the update. The final approval shows the number of paths to remove and the size of the new file contents. Files omitted from the selection are removed from the current branch, including newly ignored files. Git history retains older versions. An external change to the branch or public visibility blocks the update. Unchanged files reuse existing blob IDs. An identical selection requires no write to GitHub.

### Ignore rules and large projects

The snapshot uses the selected app folder as its root. It reads `.gitignore` in that folder and its descendants. Common [Git patterns](https://git-scm.com/docs/gitignore) work, including rooted paths, directory rules, `*`, `?`, `**`, simple ASCII character ranges, escaped characters and `!` exceptions. An excluded folder is skipped entirely. Ignore rules apply to all eligible files, even if Git already tracks them. Workbench does not run Git or read parent or global exclusion files, Git configuration or `.git/info/exclude`. A linked or oversized ignore file, unsupported syntax such as POSIX character classes, nested Git repositories or an ignored workflow can require a manual Git review.

Quick upload supports **500 files**, **4 MiB per file**, and **24 MiB overall** before comparing versions. It handles supported Flutter sources and resources under `packages/<name>/` and `modules/<name>/`. The app and device workflow must remain at the repository root.

For larger projects, nonstandard structures or assets outside the supported set, review and push changes separately in your Git tools. Choose **Connect existing** to save the repository and branch in this workspace. Connecting does not upload files or trigger a build. The extension only updates the last unchanged private snapshot it created for this project. For an app nested in a monorepo, prepare a dedicated build repository with the app at its root or manage your own workflow in GitHub.

## 2. Run the build

1. Put the reviewed project and workflow in your GitHub repository. The app directory must be at the repository root. Enable Actions and include the workflow on the **default branch** and the branch that you will build. GitHub documents the [requirements for manual runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
2. If you used **Connect existing**, enter the GitHub.com repository in `owner/repository` format and the branch. A successful quick upload selects the target automatically.
3. Choose **Build IPA**. For SwiftUI, confirm the scheme. VS Code requests a GitHub session with repository and workflow permissions. The extension compares the committed workflow with its bundled copy. Review the displayed repository, branch and commit before approving macOS execution. Uncommitted edits stay on your machine.
4. Check [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) before starting. Private repository usage depends on the plan and available quota. The workflow has a 40-minute timeout. Builds run code from the repository and its dependencies. Use repositories you trust.
5. Use **Check status** to refresh the last reported state. After success, select **Download IPA** and save the unsigned IPA to a **new** local filename. Mobile Workbench checks the workflow revision, expected artifact name, file length, IPA header and SHA-256 digest. The extension accepts files up to 1 GiB. Anyone with access to the run may be able to download its artifact during the retention period of up to three days.

**Browser option** — For a manual run without the VS Code GitHub session, open GitHub → Actions → iPhone device package → Run workflow. Select your branch and framework. For SwiftUI, specify the shared scheme. The optional expected commit can stay empty. Select the completed run and download `MobileWorkbench-unsigned.ipa` from Artifacts. This [single-file artifact](https://github.com/actions/upload-artifact) is ready to transfer as an IPA. Keep its file extension.

## 3. Try the app on your own iPhone

On Windows, [AltStore Classic](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows) provides a third-party signing and installation option. Review the provider, its credentials policy and device requirements first. The extension and build workflow never request your Apple credentials.

1. Follow the linked Windows instructions for iTunes and AltServer. Connect the unlocked iPhone by USB, trust your computer, enable Wi-Fi sync in iTunes and install AltStore Classic from AltServer.
2. On the iPhone, follow the developer trust prompts and enable Developer Mode if required. Leave AltServer running and keep both devices on the same trusted network.
3. Transfer your IPA to Files on the iPhone, for example with the extension's local sharing option. Stop sharing once the transfer finishes. Opening a download in Safari saves the file. The next step installs it.
4. In AltStore Classic, open **My Apps**, tap **+** and select the IPA. Follow the signing prompts and launch the app. A free Apple account has [limits on active apps and seven-day refreshes](https://faq.altstore.io/altstore-classic/your-altstore). Apps using restricted entitlements can require an Apple developer team and a different signing setup.

**Apple distribution option** — For [TestFlight](https://developer.apple.com/testflight/), use an enrolled Apple Developer Program team, register your app identifier and create an App Store Connect record. Configure distribution signing and app icons in the Xcode project. Create and [upload a signed build](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/) using Xcode or a configured Xcode Cloud workflow. Add testers in App Store Connect → TestFlight. Accept the invitation on the iPhone in Apple's TestFlight app. The unsigned IPA workflow does not handle this signing or upload.

## Troubleshooting

- **No Run workflow button** — Check repository write access, Actions policy and the workflow on the default branch.
- **Different workflow** — Review the remote file and local template. A custom workflow can still run through GitHub in the browser. The integrated build and download require the bundled version.
- **Another commit arrived** — Check the branch again and approve the new revision. The standard workflow checks its expected commit before checkout.
- **Build failed** — Open the run log. Check the shared scheme, Release settings, dependency access, app resources and deployment target. For Flutter, see [building for iOS](https://docs.flutter.dev/deployment/ios).
- **Missing or expired package** — Start another build. If the run succeeded and the file is still present, try the browser download. Open GitHub Actions directly to inspect older runs.
- **The IPA downloaded but did not install** — Finish signing in AltStore Classic or use the signed TestFlight route. An iOS Simulator build cannot be installed on a physical iPhone.

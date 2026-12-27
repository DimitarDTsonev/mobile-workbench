# Verification before release

The local scripts and the manual workflow are tools for collecting evidence. A successful mock check demonstrates command handling only. Record each real build, device run and operating system separately. Leave unperformed checks marked **Pending**.

## Local checks

Use a clean checkout with Node.js 22 or later. The extension runtime, these checks and the offline Windows packager work without installing development dependencies. The [Marketplace packaging and publishing workflow](publishing.md) uses npm and VSCE.

```sh
node scripts/ci.js verify
node --test "test/*.test.js" scripts/ci.test.js
```

The first command creates and validates six temporary projects, covering blank and demo variants of SwiftUI, Compose and Flutter. It uses the extension’s template generator and removes only its private temporary directory. The tests include mocked native commands. Browser checks are opt-in. Set `MOBILE_BRIDGE_BROWSER` to an installed Edge or Chrome executable to enable the loopback browser test. The browser test emulates an iPhone viewport and the standalone launch flag. Check actual iOS behavior separately.

On Windows, build the offline test package in `dist/local/` and check a fresh installation in a temporary VS Code profile.

```powershell
.\scripts\package.ps1
$version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
node .\scripts\check-vscode.js ".\dist\local\mobile-workbench-$version.vsix"
```

To check a Marketplace candidate, run the same driver with the VSCE package from `dist/`. Use one argument for the first release under `DimitarTsonev.mobile-workbench`. The earlier `local-tools.mobile-workbench` builds have a different extension ID and require a [fresh installation](getting-started.md#upgrade-from-the-local-build).

For an upgrade and rollback check, pass a trusted, older VSIX as a second argument. Both packages must have the same publisher and extension name. The older file must be named `mobile-workbench-<version>.vsix`. The driver stages that version, runs the current build, then restores the older version and checks that the edited test source survived. Existing personal settings and projects remain outside this test.

If VS Code is installed outside the standard per-user folder, set `MOBILE_WORKBENCH_CODE` to its full Code.exe path first. The desktop check creates a disposable workspace and local screenshots. It does not publish an extension or upload a project. The run writes `.work/profile-results.json` with elapsed time and CPU milliseconds and initial and final resident memory in bytes. This sample covers the disposable extension host, VS Code services and the test probe together. It excludes the webview renderer and external SDK processes. Compare the same workflow under similar load.

## Manual GitHub Actions workflow

Use the source checkout's `.github/workflows/check.yml` only in a repository you control, after reviewing the source, dependencies and branch. No pushes or scheduled triggers start the workflow. Place the workflow on the default branch. For [manual dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), select **Actions → Mobile Workbench verification → Run workflow** and review each option. Check [runner costs and included usage](https://docs.github.com/en/billing/concepts/product-billing/github-actions) before dispatching. All runs include a macOS job, even when native builds are disabled.

The workflow checks out the selected revision with repository contents read-only, without persisted Git credentials. It uses pinned [actions/checkout](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1) and [actions/setup-node](https://github.com/actions/setup-node/commit/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce) actions. GitHub retains the run logs according to repository settings. The workflow publishes no packages and uploads no APKs, screenshots, signing material or other artifacts. Keep personal apps, untracked secrets and SDK folders out of the repository.

| Job | What a successful run establishes |
| --- | --- |
| Default | Node 22 automated tests and temporary sample generation on Ubuntu, macOS and Windows. Windows also builds the offline test VSIX in `dist/local/`. |
| Desktop option | Downloads [Microsoft's stable Windows ZIP](https://code.visualstudio.com/docs/supporting/faq), checks the Code.exe signature and runs the isolated VSIX and Edge tests. |
| Compose option | Uses the hosted Ubuntu runner’s JDK 17 and Android SDK, runs the generated project's unit tests, checks for a test result, builds a debug APK and verifies its signature, package ID and launcher. |
| Flutter option | Downloads Flutter 3.50.4 at the pinned revision and SDK dependencies. Generates Android platform files in a temporary project, checks that the Dart source and tests were preserved, runs widget tests, builds a debug APK and checks the signature and launcher. |
| SwiftUI option | Uses Xcode on macOS and an installed iOS 17 or newer simulator, preferring iPhone 16 Pro. Builds Focus, installs it in the simulator, requests launch, checks a temporary screenshot header and shuts the simulator down. |

Native jobs depend on the cross-platform checks. The Android jobs use existing runner license agreements. Missing package permissions or unaccepted terms may stop a build. License acceptance is never automated. The iOS simulator job requires a suitable runtime on the hosted image. It checks launch and screen capture, leaving visual accuracy, signing, iPhone behavior and physical Android execution for separate testing.

## Physical release checklist

Create an evidence record for each supported host and target combination. Include the revision, VS Code version, OS, SDK versions, device model and OS, date, tester, result and a redacted error description. Do not retain tokens, device serials, Wi-Fi addresses or provisioning material.

| Check | Acceptance |
| --- | --- |
| Clean setup | Install the VSIX on clean Windows, macOS and Linux machines. Verify both languages, SDK detection, explicit install reviews and a successful recheck. Confirm cancellation performs no work. |
| Upgrade and rollback | When an earlier version with the same extension ID exists, update it and verify that projects and SDK paths remain intact. Restore the earlier VSIX in an isolated profile and verify the source remains readable. |
| Real Android | Build Compose and Flutter on clean hosts. Test USB and wireless authorization, cancellation, installation, launch, update and filtered logs. Verify a disconnected phone cannot receive an install. |
| iPhone browser | On a trusted network, add a Home Screen icon in Safari, reopen, scroll, edit and save. Stop sharing, reopen the saved link after explicit resume, then forget the link and verify the old address no longer works. |
| iPhone icon profile | On a trusted network, test **Icon profile QR** with SwiftUI and a static web project. Review the unsigned profile for exactly one removable Web Clip with the expected URL. Check cancellation, installation and full-screen launch. Stop sharing and confirm **Resume app** restores the same icon while the old profile download stays unavailable. Replace the profile after a rename and check for a single updated icon. Remove the profile and verify the other project is unaffected. |
| Native iPhone | Review the repository and costs. Run a real device build, verify the downloaded IPA, sign it externally and launch it on the iPhone. Repeat for an update. Record any restricted capabilities. |
| Usability | Check a small split editor and a second display. Exercise keyboard navigation, large type, light and dark themes, focus recovery, code diagnostics and a screen reader. |
| Recovery | Try a missing SDK, incompatible JDK, stopped task, lost network, revoked GitHub access and insufficient storage. Confirm the next safe recovery step is visible. |
| Resource usage | Record CPU, memory, startup, save-to-preview latency and behavior on a representative large project. Check that closing the panel stops capture, preview workers and listeners. |
| Release | Verify exact package identity, version, icons and permissions. Review all user-facing changes and known limits. Obtain separate approval for every distribution or Marketplace action. |

Release only after critical defects are resolved and actual supported environments have evidence. Keep unverified platforms and experimental features clearly marked until tested.

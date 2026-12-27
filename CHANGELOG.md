# Mobile Workbench changes

## 1.2.0 · Preview

- Prepared a free preview for the VS Code Marketplace with a short walkthrough, screenshots and guidance on local previews, native builds and phone sharing.
- Changed the extension ID to `DimitarTsonev.mobile-workbench`. Disable `local-tools.mobile-workbench` before switching. See the [migration steps](docs/getting-started.md#upgrade-from-the-local-build).
- Moved the detailed setup, testing and development instructions to [Getting started](docs/getting-started.md).

## 1.1.0 · iPhone icon profiles

- **Icon profile QR** prepares one removable, full-screen Web Clip for a SwiftUI or static web preview. Review and install the unsigned profile in iPhone Settings. Use **Resume app** for later sessions. The manual Safari option remains available. See [setup and removal](docs/phone-preview.md#open-from-the-iphone-home-screen).

## 1.0.0 · Local validation build

The version identifies the installable desktop package. Physical device testing, other host operating systems and store review have separate acceptance checks. See [verification](docs/verification.md) and [privacy](docs/privacy.md).

### Environment

- Check tool versions and compatibility after review, inspect recovery actions and save named SDK path profiles. A Windows test workspace can opt in to isolated SDKs for the current session.
- Review framework-specific components before installation. Android package checks inspect files after the installer exits.

### Devices

- Follow filtered Android app logs, check device installations and record test outcomes against a build. Android and iPhone delivery have independent controls.
- Preserve the existing iPhone Safari and Home Screen preview. A native iOS installation requires a compatible build and signing route.

### Studio

- Compare two or three phone and tablet sizes, share interactions in the local SwiftUI preview and rotate the frames.
- Change the editor split for code, design, chat, debugging and phone tests. Save and restore two-group proportions. Open project diagnostics and use an installed VS Code debugger.
- Preview more SwiftUI controls and restrict source loading to a view and its dependencies in a large project.

### Release

- Explore 32 library examples. Review version and identifier edits, export artwork for manual integration and inspect build outputs before choosing a package for Devices.
- Review incremental GitHub uploads and nested ignore rules. Existing repositories remain available for larger projects.
- Added local checks and a manually dispatched verification workflow. Publishing is separate.

## 0.5.1

The previous local build includes mobile project templates, bilingual Studio, phone previews, device delivery and Home Screen sharing.

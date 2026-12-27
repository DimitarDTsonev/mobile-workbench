# Publish Mobile Workbench

The public extension ID is `DimitarTsonev.mobile-workbench`. The package uses the free **Preview** label. This label is independent of GitHub's pre-release checkbox. Version 1.2.0 is a fresh installation for people who used the [local build](getting-started.md#upgrade-from-the-local-build).

## Set up the publisher once

1. Sign in to [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage) with your Microsoft account. Create or select the publisher with ID `DimitarTsonev`. Confirm that you control that ID and that the extension name is available before sharing the installation instructions. If you choose a different ID, update the manifest, release checks, documentation and publishing policy, then rebuild.
2. Create the public GitHub repository `DimitarDTsonev/mobile-workbench` with `main` as its default branch. Use the reviewed source archive from the build below. Extract it into an empty directory first. Include the hidden `.github` folder. Keep personal projects, SDKs, logs, the local VSIX files and signing material out of GitHub. Verify that README screenshots and links load when signed out.
3. In the repository settings, create a GitHub Actions environment named `marketplace`. Restrict it to release tags such as `v*`. Protect who can create tags and edit release workflows. Add required reviewers if you want a human approval before each upload.
4. On the Marketplace publisher page, create a [Trusted Publishing policy](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing) for owner `DimitarDTsonev`, repository `mobile-workbench`, workflow file `publish.yml` and environment `marketplace`. The publishing job requests a short-lived GitHub OIDC identity. No personal access token is needed.

## Check a candidate

From the project root with Node.js 22.24 or newer and npm, run the following commands. Only packaging requires the development dependencies.

```sh
npm ci --ignore-scripts
node scripts/ci.js verify
npm test
npm run package:marketplace
```

Inspect the versioned VSIX and source ZIP in `dist/`. The source ZIP is for GitHub. The VSIX is the installable extension. The local build rewrites Marketplace links to the repository's `main` branch. GitHub builds link to the exact commit. The publishing workflow never uploads the source ZIP to the Marketplace.

Run **Actions → Mobile Workbench Marketplace → Run workflow** on GitHub for a build without publication. Download the VSIX artifact, compare the SHA-256 digest and follow the [verification checklist](verification.md). For the first preview, pay particular attention to the permissions, iPhone profile and device tests. An automated pass cannot establish physical device behavior.

## Publish a version

1. Update the version in `package.json` and `package-lock.json`, the release notes and the listing. Commit and review all changes on `main`. Run the candidate checks.
2. Create a GitHub release from that reviewed commit with a matching tag such as `v1.2.0`. Keep it as a draft until the release is approved. **Publishing the GitHub release triggers the public Marketplace upload.** GitHub pre-releases and manual workflow runs only build and test.
3. Check the Actions run, approve the environment if configured and check the [publisher dashboard](https://marketplace.visualstudio.com/manage). After Marketplace validation, look for `@id:DimitarTsonev.mobile-workbench` in VS Code. Check the banner, screenshots, help links and a fresh installation.

If publishing fails, check the exact policy settings, release tag and publisher ownership first. A reviewed VSIX can also be uploaded manually through the [publisher dashboard](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-an-extension). Check whether the version already exists before retrying. To fix a published build, release a higher version with the correction.

# Large SwiftUI projects

Use normal local preview when you want the application's supported entry point. For a larger codebase, select a screen or app file and choose **Preview only this view and its dependencies**. The same interpreter and rendering limits apply. This mode helps isolate a screen from unrelated targets and avoid loading all source text into a preview worker.

## Choose a screen

1. Open a trusted project at the smallest practical app or module folder. Select the Swift file you want to explore.
2. Choose focused source selection. When the selected file declares an App, the preview follows that declaration. Otherwise it starts with ContentView in that file or its first top-level View.
3. Run the preview and test actions. In a separate file, change a referenced view and save it. The next refresh checks the current files and reuses unchanged disk data. The local editor can supply open document text. The phone bridge reads saved files only.
4. Return to standard mode to test the normal app entry point. Compare with a real iPhone build before making release decisions.

## What gets loaded

The focused index examines conventional top-level SwiftUI declarations using the bounded local Swift lexer. It follows directly named constructors across Swift files, including files with several views and filenames that differ from the type name. A call mentioned only in a comment or string does not pull in a view. Cyclic references are visited once during selection. Duplicate reachable names require a narrower project folder. During rendering, recursion is still subject to the interpreter's own limits.

This lightweight index has no knowledge of Xcode targets, import resolution, conditional builds, generated code, extensions or package registries. It can miss declarations using syntax outside the local subset. For an unknown view, inspect the source and build the target in its native toolchain. Selecting a child view that requires arguments can require a small wrapper view for local testing.

| Limit | Standard | Focused |
| --- | --- | --- |
| Candidate Swift files | 128 | 1024 |
| Combined candidate size | 2 MiB | 16 MiB |
| Individual Swift file | 512 KiB | 512 KiB |
| Worker input | 128 files, 2 MiB | 128 reachable files, 2 MiB |
| Folder walk | 16 levels, 8192 entries | 16 levels, 8192 entries |

The index also limits declaration and call counts and reuses the bounded token and nesting checks. Hidden files, tests, build directories, linked files, shared package paths and known dependency directories are skipped. A single loose file stays isolated unless the existing project detection opens its enclosing app.

The optional in-memory cache uses the absolute path, file identity, size and timestamps. It keeps only the selected source bodies and a bounded symbol index. Editor overlays never enter the cache. A new scan drops removed files and rechecks file types, link count and workspace containment. File changes during a read stop that attempt. Save once and retry. Close the preview or change projects to discard the session cache.

## Deliver larger apps

Use your existing repository for projects beyond the quick-upload limits or with custom build steps. Inspect the [cloud build guide](cloud.md) before sharing code. Focused source selection changes only local preview selection. It leaves the native compiler, dependency resolution, upload selection and release artifacts unchanged.

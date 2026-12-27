# Privacy and permissions

Mobile Workbench runs in a trusted, local desktop workspace. Only open projects and select SDK locations you trust. Build scripts, debug adapters, package managers and AI extensions can execute code with your account's permissions.

| Action | Data involved | How to control it |
| --- | --- | --- |
| Local Studio | Local code, open buffers, sample data and layout settings. The SwiftUI worker processes a limited set of expressions. | Close the preview or switch projects. Avoid real credentials in demo forms. Connected web pages run their own scripts. |
| Local preferences | VS Code stores recent project paths, language, appearance, per-workspace options, SDK paths, build history and saved testing information. | Remove projects from the list, clear or change SDK selections, and use the relevant history controls. Removing a reference leaves the original files in place. |
| Tools and debugging | Version checks can initialize SDK caches. Installs, builds and dependency resolution may contact vendors. Debug sessions can run tasks and deploy to a device. | Review the pending actions, terms, target and terminal output. Cancel before approving anything unexpected. Some tools keep separate settings or usage metrics. |
| Device tests | ADB or Apple tools can expose identifiers, screenshots and logs. Device logs and user-entered notes may include private data. | Use test data. Review logs before sharing. Stop log capture and disconnect devices after testing. |
| Local Wi-Fi | A link can expose a rendered preview, a public web folder or a selected package over unencrypted HTTP to anyone on the network who has the link. | Use a trusted network. Stop sharing after testing. For Home Screen links, VS Code secret storage holds the reusable link credentials. Forget a link when retiring it. |
| Optional iPhone icon profile | **Icon profile QR** serves an unsigned profile over local HTTP for the current session. It contains one Web Clip with the name, PNG and reusable preview address. Anyone who downloads it can retain that address. | Use trusted Wi-Fi. Check the address and reject any additional settings or enrollment. Remove the [profile on the phone](phone-preview.md#reuse-update-or-remove-the-icon) separately from forgetting the link. |
| Optional GitHub build | Reviewed project files, workflow code, run logs and artifacts can reach GitHub. Repository and runner permissions, billing and retention apply. | Review all paths and contents, including ignored files and workflow permissions. Never include signing keys or passwords. Upload and workflow dispatch are separate decisions. |
| Optional AI tools | Providers have their own authentication, access rules, retention and pricing. | Review provider settings and context before sending anything. No AI account is required for Studio. |

The extension has no built-in analytics endpoint. The test harness measures its own disposable VS Code host and writes the figures under `.work` only when explicitly run. Inspect [phone sharing](phone-preview.md), [cloud builds](cloud.md) and [device tests](hardware.md) before using those features.

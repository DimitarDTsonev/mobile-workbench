# Improvements after 1.0.0

## Before wider distribution

1. Complete the [verification matrix](verification.md) on clean Windows, macOS and Linux hosts. Record the SDK, host version and actual device results. Test updating and rolling back in an isolated profile.
2. Test Safari and a signed native build separately on an iPhone 16 Pro. On a physical Android phone, verify first install, update, app launch, filtered logs and reconnection. Run offline, with a slow network and with a revoked device authorization.
3. Try the [workspace layouts](workspace.md) on a small laptop, with a screen reader and with an external monitor disconnected. Measure startup and save latency on larger projects. Check build cancellation and low disk space.
4. Review privacy, permissions, distribution terms, publisher identity and support channels before any public release.

## Product backlog

| Priority | Improvement | Evidence of value |
| --- | --- | --- |
| 1 | Compare native screenshots | Capture baselines by OS, device, orientation and locale. Show pixel differences after a change. Keep previews in a separate collection. |
| 2 | Accessibility checks | Find clipped text, insufficient contrast and small targets. Test large type, right-to-left layouts and keyboard overlap on real devices. |
| 3 | Better single-screen workflows | Remember proportions by display width and task. Offer an optional small preview while the terminal is open. Preserve the active cursor and chat when moving between displays. |
| 4 | Team setup | Export a versioned requirements file without credentials or personal SDK paths. Review changes and versions before installing anything on another machine. |
| 5 | Trusted Mac runner | Let Windows users review files, cost and retention before sending a job to their own Mac. Return simulator captures and source diagnostics. Keep signing keys on that Mac. |
| 6 | Device catalogue | Review Bulgarian operator and retailer reports quarterly. Add measured viewport sizes and safe insets with OS version and display scaling. Label estimates explicitly. |

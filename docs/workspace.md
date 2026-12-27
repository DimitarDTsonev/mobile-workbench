# Code, preview and diagnostics

Start with **Projects → SwiftUI → Explore demo**, then **Run locally**. Choose **Compare devices** in the bottom toolbar or run **Mobile Workbench: Compare devices**. Select a model at the top of each frame. Switch between two and three screens and rotate them together. Try a small Android phone and a tablet next to the iPhone 16 Pro. Check truncation, scrolling and space around the camera.

**Shared SwiftUI session** uses one local interpreter. Interactions on any screen update all screens. **Layout sketch** draws supported source elements. **Independent browser sessions** load the page in separate frames and can send extra requests. Browser storage and cookies may be shared. Native captures stay in Studio. None of the frames emulate the selected phone's OS or hardware. Check accessibility, gestures and safe areas on a native target.

## Work on one screen

1. Open a saved project and use **Open code**. Select **Workspace and debugger** in the bottom toolbar. **Code** gives the editor about 65% of the available editor area. **Design** gives Studio about 68%. Use **Focus** to hide Studio controls and Escape to bring them back.
2. Drag the divider to a comfortable position and choose **Save split**. **Restore** reapplies the orientation and proportions of two editor groups. VS Code limits minimum widths. With three or more editor groups, the panel leaves the split alone. Sidebar sizes, individual tabs, chat history and terminal contents belong to VS Code.
3. **AI chat** opens the VS Code chat view. Choose and authorize a provider yourself. The layout action sends no prompt or source. **Debug** opens Run and Debug. **Phone** leaves extra room for code while you choose a test target in Devices. For another display, move Studio to a separate window from the layout controls.
4. **Hide task terminal after success** is optional. It only targets the active terminal whose process ID matches a successful Workbench task. Keep the terminal visible when you need build output.

## Debug and fix errors

- Select an editable project. Project errors and warnings from VS Code appear in the panel. Select one to open its file and line. The list is limited to 100 diagnostics. Use **Problems** for all diagnostics. Build matchers recognize common source locations. Compiler formats vary.
- Place the cursor on the desired line and press F9 in the editor. The panel's **Breakpoint** command opens the selected source. **Start…** lists workspace launch configurations and offers a Flutter launch when the Dart extension is available. Review the adapter, scripts, selected device and target before confirming. The adapter can execute local code or install the application.
- Pause, continue, step and stop control the active VS Code debug session. Available operations depend on the adapter. The local SwiftUI interpreter cannot attach an Apple debugger. Use Xcode for a native iOS session.
- For logs from a running Android app, see [testing on a phone](hardware.md). For setup failures, run [Check environment](environment.md).

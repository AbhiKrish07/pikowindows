# Piko for Windows

A port of Piko (the macOS menu-bar and notch companion) to Windows 10/11, built with Tauri 2: Rust for the system work, a web interface for the windows.

## Build the installer (on Windows)

You need Node 18+, Rust (stable, MSVC toolchain), and the WebView2 runtime (already part of Windows 11).

    npm install
    npm test                 # the core logic tests
    npm run tauri build      # installers in src-tauri/target/release/bundle/ (nsis and msi)

For development: `npm run tauri dev`.

## See the look without Windows

    npm install && npx vite --port 1420
    open http://localhost:1420/sim.html

`sim.html` puts the real windows on a mock Windows desktop with demo media, lyrics, Bluetooth and mixer data.

## How it fits together

| Part | Where |
|---|---|
| Core logic ported from PocketCore, with its tests | `src/core`, `tests/core.test.ts` |
| Windows (island, pet, bubble, capture, sticky, pocket, settings, ambient, desktop lyrics, edge light) | `src/windows`, `src/ui` |
| Always-running logic: reminders, lyric lookup, singing, screen saver, typing sounds, tray menu | `src/windows/controller.ts` (a 1 × 1 window) |
| Files, network, meters | `src-tauri/src/data.rs` |
| Windows, tray, hotkeys | `src-tauri/src/windows_mgr.rs` |
| Calls into Windows | `src-tauri/src/win.rs` |

macOS → Windows mapping: now playing and seeking use GSMTC; app volume uses WASAPI audio sessions; the beat uses WASAPI loopback (cpal); Bluetooth uses WinRT with ConnectionStatusChanged events for instant updates; reminders are scheduled toasts; idle time comes from GetLastInputInfo; "someone is watching" is ES_DISPLAY_REQUIRED or a full-screen/busy notification state, remembered for 2 minutes; keeping the screen on uses SetThreadExecutionState; typing sounds use low-level hooks that pass on only "key down / key up / click"; desktop lyrics sit in the WorkerW layer above the wallpaper and below the icons.

Ambient mode is an ordinary (not topmost) full-screen window, so Alt-Tab brings other apps in front of it. The island is topmost and stays usable over it. Only the screen saver is topmost, and it hides the island.

Data lives in `%APPDATA%\com.piko.pocketpet\` (settings.json, pocket.json, lyrics\). The Mac `pocket.json` loads as is.

## Untested

None of the Rust has been compiled or run. It was written on a Mac with no network access, so neither the crates nor the Windows target could be downloaded. Expect a round of compile fixes on the first `npm run tauri build`, especially in `win.rs`, where the `windows` crate signatures were written from memory. The TypeScript core passes 37 tests, and the interface was checked in a browser with mock data only.

Things most likely to need work on real Windows:

- Scheduled toasts need Piko's app ID (`com.piko.pocketpet`) on a Start menu shortcut, which the installer must set. The toast's Done button only opens Piko; it does not tick the task yet.
- The desktop-lyrics WorkerW trick varies between Windows builds (24H2 changed it).
- Window details: focus without stealing it (WS_EX_NOACTIVATE), and the controller window being a 1 × 1 see-through window.
- Bluetooth: Windows has no public way to connect a paired device, so a click opens Bluetooth settings. Battery levels are not read yet.
- Quick access app icons are not extracted; a plain tile shows instead.
- "Open the playing app" uses `shell:AppsFolder\<id>`, which suits Store apps best.
- Calendar events (EventKit on the Mac) and Apple Shortcuts have no Windows equivalent here; the Calendar widget shows reminders and dated tasks.
- The glass on the island is a dark translucent fill, not a live blur.

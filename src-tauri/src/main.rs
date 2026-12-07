// Piko for Windows: the host process. The web windows hold the interface and logic; this file owns
// files, windows, the tray, hotkeys and every call into Windows (see win.rs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod data;
mod platform;
mod windows_mgr;

use serde_json::Value;
use std::sync::Mutex;
use tauri::Emitter;

#[derive(Default)]
pub struct Shared {
    pub lyrics: Mutex<Option<Value>>,
    pub menu_spec: Mutex<Vec<Value>>,
    pub capture_key: Mutex<Option<String>>,
}

#[allow(unexpected_cfgs)]
fn main() {
    platform::early_init();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| { let _ = app.emit("hotkey", "capture"); }))
        .plugin(tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, shortcut, event| {
                if event.state() != tauri_plugin_global_shortcut::ShortcutState::Pressed { return; }
                use tauri_plugin_global_shortcut::{Code, Modifiers};
                if shortcut.matches(Modifiers::empty(), Code::Escape) { windows_mgr::escape(app); return; }
                let name = if shortcut.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyO) { "note" } else { "capture" };
                let _ = app.emit("hotkey", name);
            })
            .build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .manage(Shared::default())
        .setup(|app| {
            data::init(app.handle())?;
            windows_mgr::setup(app.handle())?;
            platform::start(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            data::settings_read, data::settings_write, data::store_read, data::store_write, data::store_quarantine,
            data::lyrics_read, data::lyrics_write, data::lyrics_get, data::lyrics_publish, data::http_get,
            data::image_data, data::wallpaper, data::pick_files, data::export_pocket, data::open_path, data::open_url,
            data::autostart, data::meters, data::file_icon,
            windows_mgr::open_window, windows_mgr::close_window, windows_mgr::island_resize, windows_mgr::bubble_show,
            windows_mgr::window_pos, windows_mgr::window_move, windows_mgr::pet_dropped, windows_mgr::pet_sit,
            windows_mgr::apply_visibility, windows_mgr::tray_set, windows_mgr::menu_popup, windows_mgr::hotkey_set,
            windows_mgr::watch_drops, windows_mgr::quit_app,
            platform::media_get, platform::media_control, platform::media_seek, platform::idle_seconds, platform::display_held,
            platform::keep_awake, platform::bluetooth_list, platform::bluetooth_open_settings, platform::mixer_list,
            platform::mixer_set, platform::mixer_mute, platform::ears, platform::clicks, platform::toast_schedule, platform::toast_cancel,
        ])
        ;
    #[cfg(not(piko_check))]
    builder.run(tauri::generate_context!()).expect("Piko failed to start");
    #[cfg(piko_check)]
    let _ = builder;
}

// Calls into the operating system. The real work is in win.rs; other systems get quiet stand-ins
// so the project still builds there (for checking, not for use).
use serde_json::Value;
use tauri::{AppHandle, WebviewWindow};

#[cfg(windows)] #[path = "win.rs"] mod imp;
#[cfg(not(windows))] mod imp {
    use super::*;
    pub fn early_init() {}
    pub fn start(_: AppHandle) {}
    pub fn no_activate(_: &WebviewWindow, _: bool) {}
    pub fn behind_desktop_icons(_: &WebviewWindow) {}
    pub fn click_through(w: &WebviewWindow) { let _ = w.set_ignore_cursor_events(true); }
    pub fn wallpaper_path() -> Option<String> { None }
    pub fn icon_png(_: &str) -> Option<Vec<u8>> { None }
    pub fn visible_window_pids() -> Vec<u32> { vec![] }
    pub fn battery() -> (Option<f64>, bool) { (None, false) }
    pub fn work_area() -> Option<(i32, i32, i32, i32)> { None }
    pub fn media_get() -> Option<Value> { None }
    pub fn media_control(_: &str) {}
    pub fn media_seek(_: f64) {}
    pub fn idle_seconds() -> f64 { 0.0 }
    pub fn display_held() -> bool { false }
    pub fn keep_awake(_: bool) {}
    pub fn bluetooth_list() -> Vec<Value> { vec![] }
    pub fn bluetooth_open_settings() {}
    pub fn mixer_list() -> Vec<Value> { vec![] }
    pub fn mixer_set(_: u32, _: f32) {}
    pub fn mixer_mute(_: u32, _: bool) {}
    pub fn ears(_: AppHandle, _: String, _: bool) {}
    pub fn clicks(_: AppHandle, _: bool) {}
    pub fn toast_schedule(_: &str, _: &str, _: i64) -> Option<String> { Some("Notifications need Windows".into()) }
    pub fn toast_cancel(_: &str) {}
}

pub use imp::{icon_png, battery, behind_desktop_icons, click_through, early_init, no_activate, start, visible_window_pids, wallpaper_path, work_area};

#[tauri::command] pub fn media_get() -> Option<Value> { imp::media_get() }
#[tauri::command] pub async fn media_control(action: String) { tauri::async_runtime::spawn_blocking(move || imp::media_control(&action)).await.ok(); }
#[tauri::command] pub async fn media_seek(seconds: f64) { tauri::async_runtime::spawn_blocking(move || imp::media_seek(seconds)).await.ok(); }
#[tauri::command] pub fn idle_seconds() -> f64 { imp::idle_seconds() }
#[tauri::command] pub fn display_held() -> bool { imp::display_held() }
#[tauri::command] pub fn keep_awake(on: bool) { imp::keep_awake(on) }
#[tauri::command] pub async fn bluetooth_list() -> Vec<Value> { tauri::async_runtime::spawn_blocking(imp::bluetooth_list).await.unwrap_or_default() }
#[tauri::command] pub fn bluetooth_open_settings() { imp::bluetooth_open_settings() }
#[tauri::command] pub async fn mixer_list() -> Vec<Value> { tauri::async_runtime::spawn_blocking(imp::mixer_list).await.unwrap_or_default() }
#[tauri::command] pub async fn mixer_set(id: String, volume: f32) { if let Ok(pid) = id.parse() { tauri::async_runtime::spawn_blocking(move || imp::mixer_set(pid, volume.clamp(0.0, 1.0))).await.ok(); } }
#[tauri::command] pub async fn mixer_mute(id: String, muted: bool) { if let Ok(pid) = id.parse() { tauri::async_runtime::spawn_blocking(move || imp::mixer_mute(pid, muted)).await.ok(); } }
#[tauri::command] pub fn ears(app: AppHandle, window: tauri::Window, on: bool) { imp::ears(app, window.label().to_string(), on) }
#[tauri::command] pub fn clicks(app: AppHandle, on: bool) { imp::clicks(app, on) }
#[tauri::command] pub async fn toast_schedule(id: String, text: String, at: i64) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || imp::toast_schedule(&id, &text, at)).await.unwrap_or(Some("Could not schedule".into()))
}
#[tauri::command] pub async fn toast_cancel(id: String) { tauri::async_runtime::spawn_blocking(move || imp::toast_cancel(&id)).await.ok(); }

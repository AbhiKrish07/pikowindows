// Files on disk (settings, the pocket, saved lyrics), network lookups, pictures and system meters.
use base64::Engine;
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

static DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
fn dir() -> PathBuf { DIR.get().cloned().unwrap_or_default() }

pub fn init(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let d = app.path().app_data_dir()?;
    fs::create_dir_all(d.join("lyrics"))?;
    let _ = DIR.set(d);
    Ok(())
}

/// Writes through a temporary file, so a crash never leaves half a file behind.
fn atomic_write(path: &PathBuf, text: &str) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    // Keep one previous copy of the pocket, as a cheap backup.
    if path.exists() && path.file_name().map(|n| n == "pocket.json").unwrap_or(false) { let _ = fs::copy(path, path.with_extension("json.bak")); }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command] pub fn settings_read() -> Option<String> { fs::read_to_string(dir().join("settings.json")).ok() }
#[tauri::command] pub fn settings_write(text: String) -> Result<(), String> { atomic_write(&dir().join("settings.json"), &text) }
#[tauri::command] pub fn store_read() -> Option<String> { fs::read_to_string(dir().join("pocket.json")).ok() }
#[tauri::command] pub fn store_write(app: AppHandle, text: String, origin: String) -> Result<(), String> {
    atomic_write(&dir().join("pocket.json"), &text)?;
    let _ = app.emit("store-changed", origin);
    Ok(())
}
#[tauri::command] pub fn store_quarantine(name: String) -> Result<(), String> {
    let safe: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '.').collect();
    fs::rename(dir().join("pocket.json"), dir().join(safe)).map_err(|e| e.to_string())
}

fn lyric_path(key: &str) -> PathBuf {
    let safe: String = key.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' { c } else { '_' }).take(120).collect();
    dir().join("lyrics").join(format!("{safe}.lrc"))
}
#[tauri::command] pub fn lyrics_read(key: String) -> Option<String> { fs::read_to_string(lyric_path(&key)).ok() }
#[tauri::command] pub fn lyrics_write(key: String, text: String) -> Result<(), String> { fs::write(lyric_path(&key), text).map_err(|e| e.to_string()) }
#[tauri::command] pub fn lyrics_get(state: State<crate::Shared>) -> Option<Value> { state.lyrics.lock().unwrap().clone() }
#[tauri::command] pub fn lyrics_publish(app: AppHandle, state: State<crate::Shared>, payload: Value) {
    *state.lyrics.lock().unwrap() = Some(payload.clone());
    let _ = app.emit("lyrics", payload);
}

/// Only lrclib.net is asked anything; the page builds the address.
#[tauri::command] pub async fn http_get(url: String) -> Option<String> {
    if !url.starts_with("https://lrclib.net/api/") { return None; }
    tauri::async_runtime::spawn_blocking(move || {
        let agent = ureq::AgentBuilder::new().tls_connector(std::sync::Arc::new(native_tls::TlsConnector::new().ok()?)).build();
        let r = agent.get(&url).set("User-Agent", "PikoWindows/0.1 (https://lrclib.net)").timeout(std::time::Duration::from_secs(12)).call().ok()?;
        if r.status() != 200 { return None; }
        r.into_string().ok()
    }).await.ok().flatten()
}

fn data_url(path: &str) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let lower = path.to_lowercase();
    let mime = if lower.ends_with(".png") { "image/png" } else if lower.ends_with(".gif") { "image/gif" } else if lower.ends_with(".webp") { "image/webp" } else if lower.ends_with(".bmp") { "image/bmp" } else { "image/jpeg" };
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}
#[tauri::command] pub fn image_data(path: String) -> Option<String> { data_url(&path) }
#[tauri::command] pub fn wallpaper() -> Option<String> { crate::platform::wallpaper_path().and_then(|p| data_url(&p)) }

#[tauri::command] pub async fn pick_files(app: AppHandle, apps: Option<bool>, folders: Option<bool>, images: Option<bool>) -> Option<Vec<String>> {
    let d = app.dialog().file();
    let picked = if folders.unwrap_or(false) {
        // Files and folders are separate pickers on Windows; a folder is offered first.
        d.blocking_pick_folders().or_else(|| app.dialog().file().blocking_pick_files())
    } else if apps.unwrap_or(false) {
        d.add_filter("Apps", &["exe", "lnk"]).blocking_pick_files()
    } else if images.unwrap_or(false) {
        d.add_filter("Pictures", &["png", "jpg", "jpeg", "gif", "webp", "bmp"]).blocking_pick_files()
    } else { d.blocking_pick_files() };
    picked.map(|v| v.into_iter().filter_map(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect())
}
#[tauri::command] pub async fn export_pocket(app: AppHandle, markdown: String, json: String) -> Result<(), String> {
    let Some(folder) = app.dialog().file().blocking_pick_folder() else { return Ok(()) };
    let folder = folder.into_path().map_err(|e| e.to_string())?;
    fs::write(folder.join("pocket-export.md"), markdown).map_err(|e| e.to_string())?;
    fs::write(folder.join("pocket-export.json"), json).map_err(|e| e.to_string())
}
#[tauri::command] pub fn open_path(app: AppHandle, path: String) -> Result<(), String> { app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string()) }
#[tauri::command] pub fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("not a web address".into()); }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}
#[tauri::command] pub fn autostart(app: AppHandle, on: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let m = app.autolaunch();
    if on { m.enable() } else { m.disable() }.map_err(|e| e.to_string())
}
static ICONS: Mutex<Option<std::collections::HashMap<String, Option<String>>>> = Mutex::new(None);
/// The icon Windows shows for a file or app, as a PNG data address. Remembered, as lookups are slow.
#[tauri::command] pub async fn file_icon(path: String) -> Option<String> {
    if let Some(known) = ICONS.lock().unwrap().get_or_insert_with(Default::default).get(&path) { return known.clone(); }
    let p = path.clone();
    let out = tauri::async_runtime::spawn_blocking(move || crate::platform::icon_png(&p)).await.ok().flatten()
        .map(|bytes| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)));
    ICONS.lock().unwrap().get_or_insert_with(Default::default).insert(path, out.clone());
    out
}

static SYS: Mutex<Option<sysinfo::System>> = Mutex::new(None);
/// Per-process load since the previous call, plus totals. The page groups processes into apps.
#[tauri::command] pub async fn meters() -> Value {
    tauri::async_runtime::spawn_blocking(|| {
        use sysinfo::{Disks, ProcessesToUpdate, System};
        let mut guard = SYS.lock().unwrap();
        let first = guard.is_none();
        let sys = guard.get_or_insert_with(System::new);
        sys.refresh_processes(ProcessesToUpdate::All, true);
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        if first {
            // CPU is a difference between two readings, so the first one waits briefly.
            std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL.max(std::time::Duration::from_millis(500)));
            sys.refresh_processes(ProcessesToUpdate::All, true);
            sys.refresh_cpu_usage();
        }
        let cores = sys.cpus().len().max(1) as f32;
        let readings: Vec<Value> = sys.processes().iter().filter_map(|(pid, p)| {
            let path = p.exe()?.to_string_lossy().to_string();
            Some(json!({ "pid": pid.as_u32(), "path": path, "cpu": p.cpu_usage() / cores, "megabytes": p.memory() as f64 / 1_048_576.0 }))
        }).collect();
        let visible: Vec<String> = crate::platform::visible_window_pids().into_iter()
            .filter_map(|pid| sys.process(sysinfo::Pid::from_u32(pid)).and_then(|p| p.exe()).map(|e| e.to_string_lossy().to_string())).collect();
        let disks = Disks::new_with_refreshed_list();
        let disk = disks.list().iter().find(|d| d.mount_point().to_string_lossy().to_uppercase().starts_with("C:")).or(disks.list().first())
            .map(|d| 100.0 * (1.0 - d.available_space() as f64 / d.total_space().max(1) as f64)).unwrap_or(0.0);
        let (battery, charging) = crate::platform::battery();
        json!({ "readings": readings, "visible": visible, "cpu": sys.global_cpu_usage(), "memory": 100.0 * sys.used_memory() as f64 / sys.total_memory().max(1) as f64, "disk": disk, "battery": battery, "charging": charging })
    }).await.unwrap_or(Value::Null)
}

// Windows (the app's own), the tray, hotkeys and small system commands.
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder, AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

static CAPTURE_KEY: Mutex<String> = Mutex::new(String::new());
static BUBBLE_GEN: Mutex<u64> = Mutex::new(0);

fn url(kind: &str, params: &Value) -> String {
    let mut q = String::new();
    if let Some(o) = params.as_object() {
        for (k, v) in o { if k == "kind" { continue; } let s = match v { Value::String(s) => s.clone(), Value::Bool(b) => if *b { "1".into() } else { "0".into() }, Value::Null => continue, other => other.to_string() };
            q.push(if q.is_empty() { '?' } else { '&' }); q.push_str(&format!("{}={}", k, urlenc(&s))); }
    }
    format!("index.html#{kind}{q}")
}
fn urlenc(s: &str) -> String { s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{:02X}", b) }).collect() }

fn monitor_rect(app: &AppHandle) -> (i32, i32, u32, u32, f64) {
    match app.primary_monitor() { Ok(Some(m)) => (m.position().x, m.position().y, m.size().width, m.size().height, m.scale_factor()), _ => (0, 0, 1920, 1080, 1.0) }
}

/// The controller is a 1 px transparent window that stays alive and visible, so web timers and audio are never paused.
pub fn start_windows(app: &AppHandle) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, "controller", WebviewUrl::App("index.html#controller".into()))
        .title("Piko").inner_size(1.0, 1.0).position(0.0, 0.0).decorations(false).transparent(true).skip_taskbar(true).focused(false).shadow(false).resizable(false).always_on_top(false).build()?;
    let _ = w.set_ignore_cursor_events(true);
    crate::win::make_unobtrusive(&w);
    Ok(())
}

#[tauri::command]
pub fn apply_visibility(app: AppHandle, pet: bool, island: bool) {
    let has = |l: &str| app.get_webview_window(l);
    if pet && has("pet").is_none() { let _ = make_pet(&app); } else if !pet { if let Some(w) = has("pet") { let _ = w.close(); } if let Some(w) = has("bubble") { let _ = w.hide(); } }
    if island && has("island").is_none() { let _ = make_island(&app); } else if !island { if let Some(w) = has("island") { let _ = w.close(); } }
}

fn make_pet(app: &AppHandle) -> tauri::Result<()> {
    let (mx, my, mw, mh, _s) = monitor_rect(app);
    let saved: Option<(i32, i32)> = std::fs::read_to_string(crate::data::dir(app).join("pet.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| Some((v["x"].as_i64()? as i32, v["y"].as_i64()? as i32)));
    let (x, y) = saved.filter(|(x, y)| *x > mx - 90 && *x < mx + mw as i32 && *y > my - 90 && *y < my + mh as i32).unwrap_or((mx + mw as i32 - 190, my + mh as i32 - 220));
    let w = WebviewWindowBuilder::new(app, "pet", WebviewUrl::App("index.html#pet".into()))
        .title("Piko").inner_size(96.0, 96.0).decorations(false).transparent(true).always_on_top(true).skip_taskbar(true).shadow(false).resizable(false).build()?;
    let _ = w.set_position(PhysicalPosition::new(x, y));
    crate::win::make_unobtrusive(&w);
    Ok(())
}

fn make_island(app: &AppHandle) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, "island", WebviewUrl::App("index.html#island".into()))
        .title("Piko island").inner_size(200.0, 40.0).decorations(false).transparent(true).always_on_top(true).skip_taskbar(true).shadow(false).resizable(false).focused(false).build()?;
    crate::win::make_unobtrusive(&w);
    crate::win::set_activatable(&w, false);
    let (a, w2) = (app.clone(), w.clone());
    w.on_window_event(move |e| {
        if let WindowEvent::DragDrop(d) = e {
            use tauri::DragDropEvent::*;
            match d { Enter { .. } => { let _ = a.emit_to("island", "island-drag", true); }
                Drop { paths, .. } => { let list: Vec<String> = paths.iter().map(|p| p.to_string_lossy().into_owned()).collect(); let _ = a.emit_to("island", "island-files", list); } _ => {} }
        }
        let _ = &w2;
    });
    island_resize(app.clone(), 200.0, 40.0, false, 0.0);
    Ok(())
}

#[tauri::command]
pub fn island_resize(app: AppHandle, width: f64, height: f64, activatable: bool, gap: f64) {
    let Some(w) = app.get_webview_window("island") else { return };
    let (mx, my, mw, _mh, scale) = monitor_rect(&app);
    let _ = w.set_size(LogicalSize::new(width, height));
    let px = mx + ((mw as f64 - width * scale) / 2.0) as i32;
    let _ = w.set_position(PhysicalPosition::new(px, my + (gap * scale) as i32));
    crate::win::set_activatable(&w, activatable);
    // Stays above ambient mode, which is an ordinary window.
    let _ = w.set_always_on_top(true);
    if activatable { let _ = w.set_focus(); }
}

#[tauri::command] pub fn watch_drops(_target: String) {}

pub fn open_window_inner(app: &AppHandle, kind: &str, params: Value) -> tauri::Result<()> {
    let target = url(kind, &params);
    if let Some(w) = app.get_webview_window(kind) {
        let _ = w.eval(&format!("location.hash = {:?}", target.trim_start_matches("index.html")));
        let _ = w.emit("window-params", true); let _ = w.show(); let _ = w.set_focus();
        return Ok(());
    }
    let (mx, my, mw, mh, scale) = monitor_rect(app);
    let b = |t: &str| WebviewWindowBuilder::new(app, kind, WebviewUrl::App(target.clone().into())).title(t);
    match kind {
        "ambient" => {
            let saver = params["saver"].as_bool().unwrap_or(false);
            // Above every window only while it is the screen saver. Otherwise it is an ordinary window, so Alt-Tab brings the other app in front.
            let w = b("Piko ambient").decorations(false).always_on_top(saver).skip_taskbar(saver).position(mx as f64 / scale, my as f64 / scale).inner_size(mw as f64 / scale, mh as f64 / scale).fullscreen(true).build()?;
            let a = app.clone();
            w.on_window_event(move |e| if matches!(e, WindowEvent::Destroyed) { let _ = a.emit("ambient-closed", true); crate::shell::after_ambient(&a); });
            let _ = w.set_focus();
            // The pet steps out of the way; the island stays, floating over ambient mode, unless this is the screen saver.
            if let Some(p) = app.get_webview_window("pet") { let _ = p.hide(); }
            if let Some(i) = app.get_webview_window("island") { if saver { let _ = i.hide(); } else { let _ = i.show(); let _ = i.set_always_on_top(true); } }
        }
        "desktop" => {
            let w = b("Piko desktop lyrics").decorations(false).transparent(true).skip_taskbar(true).shadow(false).resizable(false).focused(false).position(mx as f64 / scale, my as f64 / scale).inner_size(mw as f64 / scale, mh as f64 / scale).build()?;
            let _ = w.set_ignore_cursor_events(true);
            crate::win::attach_to_desktop(&w, mx, my, mw, mh);
        }
        "desklight" => {
            let w = b("Piko screen light").decorations(false).transparent(true).always_on_top(true).skip_taskbar(true).shadow(false).resizable(false).focused(false).position(mx as f64 / scale, my as f64 / scale).inner_size(mw as f64 / scale, mh as f64 / scale).build()?;
            let _ = w.set_ignore_cursor_events(true);
            crate::win::make_unobtrusive(&w);
        }
        "capture" => {
            let w = b("Piko capture").decorations(false).transparent(true).always_on_top(true).skip_taskbar(true).shadow(false).resizable(false).inner_size(560.0, 260.0)
                .position(mx as f64 / scale + (mw as f64 / scale - 560.0) / 2.0, my as f64 / scale + mh as f64 / scale * 0.28).build()?;
            let _ = w.set_focus(); register_escape(app);
        }
        "sticky" => { let w = b("Piko note").always_on_top(true).inner_size(360.0, 420.0).min_inner_size(340.0, 380.0).build()?; let _ = w.set_focus(); register_escape(app); }
        "pocket" => { b("Piko pocket").inner_size(920.0, 640.0).min_inner_size(640.0, 420.0).build()?; }
        "settings" => { b("Piko settings").inner_size(600.0, 760.0).build()?; }
        _ => {}
    }
    Ok(())
}

/// Escape closes the capture box and sticky note even when another app has the keyboard.
fn register_escape(app: &AppHandle) {
    let a = app.clone();
    let _ = app.global_shortcut().on_shortcut("Escape", move |app, _, ev| {
        if ev.state != ShortcutState::Pressed { return; }
        for l in ["capture", "sticky"] { if let Some(w) = app.get_webview_window(l) { let _ = w.close(); } }
        let _ = &a;
    });
}
fn release_escape(app: &AppHandle) {
    if app.get_webview_window("capture").is_none() && app.get_webview_window("sticky").is_none() { let _ = app.global_shortcut().unregister("Escape"); }
}

pub fn after_ambient(app: &AppHandle) {
    if let Some(p) = app.get_webview_window("pet") { let _ = p.show(); }
    if let Some(i) = app.get_webview_window("island") { let _ = i.show(); let _ = i.set_always_on_top(true); }
}

#[tauri::command]
pub fn open_window(app: AppHandle, kind: String, note: Option<String>, prefill: Option<String>, adding: Option<String>, saver: Option<bool>) -> Result<(), String> {
    let params = json!({ "note": note, "prefill": prefill, "adding": adding, "saver": saver });
    open_window_inner(&app, &kind, params).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn close_window(app: AppHandle, kind: String) {
    if let Some(w) = app.get_webview_window(&kind) { let _ = w.close(); }
    if kind == "ambient" { after_ambient(&app); }
    let a = app.clone(); std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(200)); release_escape(&a); });
}

#[tauri::command]
pub fn bubble_show(app: AppHandle, text: String, seconds: f64) {
    let Some(pet) = app.get_webview_window("pet") else { return };
    let (_, _, _, _, scale) = monitor_rect(&app);
    let (bw, bh) = (340.0, 70.0);
    let pos = pet.outer_position().unwrap_or(PhysicalPosition::new(100, 100));
    let mut x = pos.x as f64 + 48.0 * scale - bw * scale / 2.0; let mut y = pos.y as f64 - bh * scale - 4.0 * scale;
    if y < 0.0 { y = pos.y as f64 + 100.0 * scale; } if x < 0.0 { x = 8.0; }
    let existing = app.get_webview_window("bubble");
    let w = match existing { Some(w) => w, None => match WebviewWindowBuilder::new(&app, "bubble", WebviewUrl::App("index.html#bubble".into()))
        .inner_size(bw, bh).decorations(false).transparent(true).always_on_top(true).skip_taskbar(true).shadow(false).resizable(false).focused(false).build() {
            Ok(w) => { let _ = w.set_ignore_cursor_events(true); crate::win::make_unobtrusive(&w); std::thread::sleep(Duration::from_millis(350)); w } Err(_) => return } };
    let _ = w.set_position(PhysicalPosition::new(x as i32, y as i32)); let _ = w.show();
    let _ = w.emit("bubble-text", json!({ "text": text }));
    let gen = { let mut g = BUBBLE_GEN.lock().unwrap(); *g += 1; *g };
    std::thread::spawn(move || { std::thread::sleep(Duration::from_secs_f64(seconds)); if *BUBBLE_GEN.lock().unwrap() == gen { let _ = w.hide(); } });
}

#[tauri::command] pub fn window_pos(window: WebviewWindow) -> Option<Value> { let p = window.outer_position().ok()?; Some(json!({ "x": p.x, "y": p.y })) }
#[tauri::command] pub fn window_move(window: WebviewWindow, x: i32, y: i32) { let _ = window.set_position(PhysicalPosition::new(x, y)); }

#[tauri::command]
pub fn pet_dropped(app: AppHandle, window: WebviewWindow) {
    let (l, _t, r, b) = crate::win::work_area(&app);
    if let (Ok(p), Ok(s)) = (window.outer_position(), window.outer_size()) {
        let mut y = p.y; let bottom = p.y + s.height as i32;
        // Dropped near the taskbar: Wisp sits on it.
        if (b - bottom).abs() < 48 { y = b - s.height as i32 + 6; }
        let x = p.x.clamp(l - 20, r - s.width as i32 + 20);
        let _ = window.set_position(PhysicalPosition::new(x, y));
        let _ = std::fs::write(crate::data::dir(&app).join("pet.json"), json!({ "x": x, "y": y }).to_string());
    }
}
#[tauri::command]
pub fn pet_sit(app: AppHandle) {
    if let Some(w) = app.get_webview_window("pet") {
        let (_l, _t, r, b) = crate::win::work_area(&app); let s = w.outer_size().unwrap_or(PhysicalSize::new(96, 96));
        let (x, y) = (r - s.width as i32 - 120, b - s.height as i32 + 6);
        let _ = w.set_position(PhysicalPosition::new(x, y)); let _ = std::fs::write(crate::data::dir(&app).join("pet.json"), json!({ "x": x, "y": y }).to_string());
    }
}

// ---- Tray and menus ----
fn build_menu(app: &AppHandle, spec: &Value) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    fill(app, &menu, spec.as_array().cloned().unwrap_or_default())?;
    Ok(menu)
}
trait Appendable { fn add(&self, item: &dyn tauri::menu::IsMenuItem<tauri::Wry>) -> tauri::Result<()>; }
impl Appendable for Menu<tauri::Wry> { fn add(&self, i: &dyn tauri::menu::IsMenuItem<tauri::Wry>) -> tauri::Result<()> { self.append(i) } }
impl Appendable for Submenu<tauri::Wry> { fn add(&self, i: &dyn tauri::menu::IsMenuItem<tauri::Wry>) -> tauri::Result<()> { self.append(i) } }
fn fill(app: &AppHandle, into: &dyn Appendable, items: Vec<Value>) -> tauri::Result<()> {
    for it in items {
        if it["separator"].as_bool().unwrap_or(false) { into.add(&PredefinedMenuItem::separator(app)?)?; continue; }
        let label = it["label"].as_str().unwrap_or("");
        if let Some(children) = it["children"].as_array() { let sub = Submenu::new(app, label, true)?; fill(app, &sub, children.clone())?; into.add(&sub)?; continue; }
        let id = it["id"].as_str().unwrap_or(label);
        if let Some(c) = it["checked"].as_bool() { into.add(&CheckMenuItem::with_id(app, id, label, true, c, None::<&str>)?)?; } else { into.add(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?; }
    }
    Ok(())
}

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app, &json!([{ "id": "pocket", "label": "Open Pocket" }, { "id": "quit", "label": "Quit Piko" }]))?;
    TrayIconBuilder::with_id("main").tooltip("Piko").icon(app.default_window_icon().cloned().unwrap()).menu(&menu).show_menu_on_left_click(true).build(app)?;
    app.on_menu_event(|app, ev| { let _ = app.emit("tray", ev.id().0.clone()); });
    Ok(())
}
#[tauri::command]
pub fn tray_set(app: AppHandle, shared: tauri::State<crate::Shared>, items: Value) {
    *shared.menu.lock().unwrap() = items.clone();
    if let (Some(tray), Ok(menu)) = (app.tray_by_id("main"), build_menu(&app, &items)) { let _ = tray.set_menu(Some(menu)); }
}
#[tauri::command]
pub fn menu_popup(app: AppHandle, shared: tauri::State<crate::Shared>) {
    let spec = shared.menu.lock().unwrap().clone();
    if let (Some(w), Ok(menu)) = (app.get_webview_window("pet"), build_menu(&app, &spec)) { let _ = menu.popup(w.as_ref().window().clone()); }
}

// ---- Hotkeys ----
pub fn register_hotkeys(app: &AppHandle) {
    let a = app.clone();
    let _ = app.global_shortcut().on_shortcut("Ctrl+Alt+O", move |_, _, ev| { if ev.state == ShortcutState::Pressed { let _ = a.emit("hotkey", "note"); } });
}
#[tauri::command]
pub fn hotkey_set(app: AppHandle, accelerator: String) -> bool {
    let gs = app.global_shortcut();
    let mut cur = CAPTURE_KEY.lock().unwrap();
    if !cur.is_empty() && *cur != accelerator { let _ = gs.unregister(cur.as_str()); }
    let a = app.clone();
    let ok = gs.on_shortcut(accelerator.as_str(), move |_, _, ev| { if ev.state == ShortcutState::Pressed { let _ = a.emit("hotkey", "capture"); } }).is_ok();
    if ok { *cur = accelerator; } ok
}

// ---- Small things ----
#[tauri::command] pub fn quit_app(app: AppHandle) { app.exit(0); }
#[tauri::command] pub fn open_path(app: AppHandle, path: String) { use tauri_plugin_opener::OpenerExt; let _ = app.opener().open_path(path, None::<&str>); }
#[tauri::command] pub fn open_url(app: AppHandle, url: String) { use tauri_plugin_opener::OpenerExt; if url.starts_with("http://") || url.starts_with("https://") { let _ = app.opener().open_url(url, None::<&str>); } }
#[tauri::command] pub fn autostart(app: AppHandle, on: bool) { use tauri_plugin_autostart::ManagerExt; let m = app.autolaunch(); let _ = if on { m.enable() } else { m.disable() }; }
#[tauri::command] pub fn keep_awake(on: bool) { crate::win::keep_awake(on); }
#[tauri::command] pub fn idle_seconds() -> f64 { crate::win::idle_seconds() }
#[tauri::command] pub fn display_held() -> bool { crate::win::display_held() }
#[tauri::command] pub fn file_icon(path: String) -> Option<String> { crate::win::file_icon(&path) }

// Every Piko window, the tray and the hotkeys.
use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, Runtime, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

const TRAY: &str = "piko-tray";

fn esc_js(s: &str) -> String { serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()) }

/// Builds a window that loads the one page and is told which window it is through the address's hash.
fn build<'a>(app: &'a AppHandle, label: &str, hash: &str) -> tauri::WebviewWindowBuilder<'a, Wry, AppHandle> {
    let script = format!("if (!location.hash || location.hash === '#') location.hash = {};", esc_js(hash));
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into())).initialization_script(&script)
}
fn overlay<'a>(b: tauri::WebviewWindowBuilder<'a, Wry, AppHandle>) -> tauri::WebviewWindowBuilder<'a, Wry, AppHandle> {
    b.decorations(false).transparent(true).shadow(false).skip_taskbar(true).resizable(false)
}

pub fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // The controller runs all the time. It is a 1 x 1 see-through window rather than a hidden one,
    // because WebView2 slows timers and audio in hidden windows.
    let c = overlay(build(app, "controller", "controller")).inner_size(1.0, 1.0).position(0.0, 0.0).focused(false).always_on_top(false).build()?;
    let _ = c.set_ignore_cursor_events(true);
    island(app)?;
    pet(app)?;
    let b = overlay(build(app, "bubble", "bubble")).inner_size(340.0, 90.0).always_on_top(true).focused(false).visible(false).build()?;
    let _ = b.set_ignore_cursor_events(true);
    crate::platform::no_activate(&b, true);

    let tray_menu = Menu::with_items(app, &[&MenuItem::with_id(app, "pocket", "Open Pocket", true, None::<&str>)?])?;
    TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().ok_or("no icon")?)
        .tooltip("Piko")
        .menu(&tray_menu)
        .build(app)?;
    // One handler for the tray and Wisp's right-click menu.
    app.on_menu_event(|app, e| { let _ = app.emit("tray", e.id().as_ref()); });
    let _ = app.global_shortcut().register("Ctrl+Alt+O");
    Ok(())
}

fn monitor_rect(app: &AppHandle) -> (f64, f64, f64, f64, f64) {
    // x, y, width, height in logical pixels, and the scale factor, of the primary display.
    if let Some(m) = app.primary_monitor().ok().flatten() {
        let s = m.scale_factor();
        let p = m.position(); let z = m.size();
        return (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s, s);
    }
    (0.0, 0.0, 1440.0, 900.0, 1.0)
}

fn island(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let (x, y, w, _, _) = monitor_rect(app);
    let win = overlay(build(app, "island", "island")).inner_size(200.0, 40.0).position(x + (w - 200.0) / 2.0, y).always_on_top(true).focused(false).build()?;
    crate::platform::no_activate(&win, true);
    // Files dropped on the island go to its shelf.
    let handle = app.clone();
    win.on_window_event(move |e| if let WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = e {
        let list: Vec<String> = paths.iter().map(|p| p.to_string_lossy().to_string()).collect();
        let _ = handle.emit_to("island", "island-files", list);
    });
    Ok(win)
}

fn pet(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let saved = crate::data::settings_read().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let (x, y, w, h, _) = monitor_rect(app);
    let (px, py) = saved.as_ref().and_then(|s| Some((s.get("petX")?.as_f64()?, s.get("petY")?.as_f64()?)))
        .filter(|(px, py)| *px >= x - 50.0 && *px < x + w && *py >= y - 50.0 && *py < y + h)
        .unwrap_or((x + w - 170.0, y + h - 190.0));
    overlay(build(app, "pet", "pet")).inner_size(110.0, 110.0).position(px, py).always_on_top(true).focused(false).build()
}

fn ensure<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<WebviewWindow<R>> { app.get_webview_window(label) }

#[tauri::command]
pub async fn open_window(app: AppHandle, kind: String, saver: Option<bool>, note: Option<String>, prefill: Option<String>, adding: Option<String>) -> Result<(), String> {
    let mut q: Vec<String> = vec![];
    let enc = |s: &str| s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
    if saver.unwrap_or(false) { q.push("saver=1".into()); }
    if let Some(n) = &note { q.push(format!("note={}", enc(n))); }
    if let Some(p) = &prefill { q.push(format!("prefill={}", enc(p))); }
    if let Some(a) = &adding { q.push(format!("adding={}", enc(a))); }
    let hash = if q.is_empty() { kind.clone() } else { format!("{kind}?{}", q.join("&")) };
    let label = kind.as_str();
    if let Some(w) = ensure(&app, label) {
        // Already open: hand it the new details and bring it forward.
        let _ = w.eval(&format!("location.hash = {}", esc_js(&hash)));
        let _ = w.emit_to(label, "window-params", ());
        let _ = w.show(); let _ = w.set_focus();
        if label == "capture" { let _ = w.emit_to(label, "focus-capture", ()); }
        return Ok(());
    }
    let (mx, my, mw, mh, _) = monitor_rect(&app);
    let r = (|| -> tauri::Result<WebviewWindow> {
        Ok(match label {
            "capture" => overlay(build(&app, label, &hash)).inner_size(560.0, 300.0).center().always_on_top(true).build()?,
            "sticky" => overlay(build(&app, label, &hash)).inner_size(380.0, 440.0).resizable(true).center().always_on_top(true).build()?,
            "pocket" => build(&app, label, &hash).title("Piko").inner_size(900.0, 620.0).min_inner_size(640.0, 420.0).center().build()?,
            "settings" => build(&app, label, &hash).title("Piko Settings").inner_size(520.0, 640.0).center().build()?,
            "ambient" => {
                let saving = saver.unwrap_or(false);
                // Not topmost unless it is the screen saver, so Alt-Tab brings other apps in front of it.
                let w = overlay(build(&app, label, &hash)).position(mx, my).inner_size(mw, mh).always_on_top(saving).skip_taskbar(saving).transparent(false).build()?;
                let _ = w.set_fullscreen(true);
                let _ = w.set_focus();
                if saving { if let Some(i) = ensure(&app, "island") { let _ = i.hide(); } }
                else if let Some(i) = ensure(&app, "island") { let _ = i.set_always_on_top(false); let _ = i.set_always_on_top(true); }
                w
            }
            "desktop" => {
                let w = overlay(build(&app, label, &hash)).position(mx, my).inner_size(mw, mh).focused(false).build()?;
                let _ = w.set_ignore_cursor_events(true);
                crate::platform::behind_desktop_icons(&w);
                w
            }
            "desklight" => {
                let w = overlay(build(&app, label, &hash)).position(mx, my).inner_size(mw, mh).always_on_top(true).focused(false).build()?;
                let _ = w.set_ignore_cursor_events(true);
                crate::platform::no_activate(&w, true);
                w
            }
            _ => return Err(tauri::Error::WindowNotFound),
        })
    })().map_err(|e| e.to_string())?;
    let handle = app.clone();
    let lbl = label.to_string();
    r.on_window_event(move |e| if let WindowEvent::Destroyed = e { closed(&handle, &lbl); });
    if label == "capture" || label == "sticky" { let _ = app.global_shortcut().register("Escape"); }
    Ok(())
}

fn closed(app: &AppHandle, label: &str) {
    match label {
        "ambient" => {
            let _ = app.emit("ambient-closed", ());
            let show = crate::data::settings_read().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|s| s.get("showIsland")?.as_bool()).unwrap_or(true);
            if let Some(i) = ensure(app, "island") { if show { let _ = i.show(); } let _ = i.set_always_on_top(true); }
        }
        "capture" | "sticky" => {
            if ensure(app, "capture").is_none() || ensure(app, "sticky").is_none() {
                if ensure(app, "capture").is_none() && ensure(app, "sticky").is_none() { let _ = app.global_shortcut().unregister("Escape"); }
            }
        }
        _ => {}
    }
}

#[tauri::command] pub async fn close_window(app: AppHandle, kind: String) { if let Some(w) = ensure(&app, &kind) { let _ = w.destroy(); } }

/// Escape closes capture and the sticky note even when another app has the keyboard.
pub fn escape(app: &AppHandle) {
    for l in ["capture", "sticky"] { if let Some(w) = ensure(app, l) { let _ = w.destroy(); return; } }
}

#[tauri::command]
pub async fn island_resize(app: AppHandle, width: f64, height: f64, activatable: bool, gap: f64) {
    let Some(w) = ensure(&app, "island") else { return };
    let (x, y, mw, _, _) = monitor_rect(&app);
    let _ = w.set_size(LogicalSize::new(width, height));
    let _ = w.set_position(LogicalPosition::new(x + (mw - width) / 2.0, y + gap));
    crate::platform::no_activate(&w, !activatable);
    if activatable { let _ = w.set_focus(); }
}

static BUBBLE_GEN: AtomicU64 = AtomicU64::new(0);
#[tauri::command]
pub async fn bubble_show(app: AppHandle, text: String, seconds: f64) {
    let (Some(b), Some(p)) = (ensure(&app, "bubble"), ensure(&app, "pet")) else { return };
    if !p.is_visible().unwrap_or(false) { return; }
    if let (Ok(pos), Ok(size), Ok(bs)) = (p.outer_position(), p.outer_size(), b.outer_size()) {
        let x = pos.x + size.width as i32 / 2 - bs.width as i32 / 2;
        let mut y = pos.y - bs.height as i32 + 6;
        if y < 0 { y = pos.y + size.height as i32; }
        let _ = b.set_position(PhysicalPosition::new(x.max(0), y));
    }
    let _ = app.emit_to("bubble", "bubble-text", serde_json::json!({ "text": text }));
    let _ = b.show();
    let gen = BUBBLE_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs_f64(seconds.clamp(0.5, 30.0)));
        if BUBBLE_GEN.load(Ordering::SeqCst) == gen { let _ = b.hide(); }
    });
}

#[tauri::command] pub fn window_pos(window: tauri::Window) -> Value {
    let p = window.outer_position().unwrap_or_default(); serde_json::json!({ "x": p.x, "y": p.y })
}
#[tauri::command] pub fn window_move(window: tauri::Window, x: i32, y: i32) { let _ = window.set_position(PhysicalPosition::new(x, y)); }

fn save_pet(app: &AppHandle) {
    let Some(p) = ensure(app, "pet") else { return };
    let (Ok(pos), Ok(s)) = (p.outer_position(), p.scale_factor()) else { return };
    let mut v = crate::data::settings_read().and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or(serde_json::json!({}));
    v["petX"] = (pos.x as f64 / s).into(); v["petY"] = (pos.y as f64 / s).into();
    let _ = crate::data::settings_write(v.to_string());
}
/// Dropped near the taskbar, Wisp sits on it.
#[tauri::command] pub async fn pet_dropped(app: AppHandle) {
    if let (Some(p), Some((_, _, _, bottom))) = (ensure(&app, "pet"), crate::platform::work_area()) {
        if let (Ok(pos), Ok(size)) = (p.outer_position(), p.outer_size()) {
            let foot = pos.y + size.height as i32;
            if (foot - bottom).abs() < 70 { let _ = p.set_position(PhysicalPosition::new(pos.x, bottom - size.height as i32 + 8)); }
        }
    }
    save_pet(&app);
}
#[tauri::command] pub async fn pet_sit(app: AppHandle) {
    if let (Some(p), Some((_, _, right, bottom))) = (ensure(&app, "pet"), crate::platform::work_area()) {
        if let Ok(size) = p.outer_size() { let _ = p.show(); let _ = p.set_position(PhysicalPosition::new(right - size.width as i32 - 120, bottom - size.height as i32 + 8)); }
    }
    save_pet(&app);
}

#[tauri::command] pub async fn apply_visibility(app: AppHandle, pet: bool, island: bool) {
    if let Some(w) = ensure(&app, "pet") { let _ = if pet { w.show() } else { w.hide() }; }
    if !pet { if let Some(b) = ensure(&app, "bubble") { let _ = b.hide(); } }
    let saving = ensure(&app, "ambient").map(|a| a.is_always_on_top().unwrap_or(false)).unwrap_or(false);
    if let Some(w) = ensure(&app, "island") { let _ = if island && !saving { w.show() } else { w.hide() }; }
}

fn build_menu(app: &AppHandle, items: &[Value]) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
    let mut out: Vec<Box<dyn IsMenuItem<Wry>>> = vec![];
    for it in items {
        if it.get("separator").and_then(Value::as_bool).unwrap_or(false) { out.push(Box::new(PredefinedMenuItem::separator(app)?)); continue; }
        let label = it.get("label").and_then(Value::as_str).unwrap_or("");
        if let Some(children) = it.get("children").and_then(Value::as_array) {
            let kids = build_menu(app, children)?;
            let refs: Vec<&dyn IsMenuItem<Wry>> = kids.iter().map(|b| b.as_ref()).collect();
            out.push(Box::new(Submenu::with_items(app, label, true, &refs)?));
            continue;
        }
        let id = it.get("id").and_then(Value::as_str).unwrap_or(label);
        match it.get("checked").and_then(Value::as_bool) {
            Some(c) => out.push(Box::new(CheckMenuItem::with_id(app, id, label, true, c, None::<&str>)?)),
            None => out.push(Box::new(MenuItem::with_id(app, id, label, true, None::<&str>)?)),
        }
    }
    Ok(out)
}
fn menu_from(app: &AppHandle, spec: &[Value]) -> tauri::Result<Menu<Wry>> {
    let items = build_menu(app, spec)?;
    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
    Menu::with_items(app, &refs)
}
#[tauri::command] pub fn tray_set(app: AppHandle, state: State<crate::Shared>, items: Vec<Value>) -> Result<(), String> {
    let menu = menu_from(&app, &items).map_err(|e| e.to_string())?;
    if let Some(t) = app.tray_by_id(TRAY) { t.set_menu(Some(menu)).map_err(|e| e.to_string())?; }
    *state.menu_spec.lock().unwrap() = items;
    Ok(())
}
/// Wisp's right-click menu, the same as the tray's.
#[tauri::command] pub async fn menu_popup(app: AppHandle, state: State<'_, crate::Shared>) -> Result<(), String> {
    let spec = state.menu_spec.lock().unwrap().clone();
    let menu = menu_from(&app, &spec).map_err(|e| e.to_string())?;
    let Some(p) = ensure(&app, "pet") else { return Ok(()) };
    p.popup_menu(&menu).map_err(|e| e.to_string())
}

/// Registers the capture hotkey; false when another app already owns it.
#[tauri::command] pub fn hotkey_set(app: AppHandle, state: State<crate::Shared>, accelerator: String) -> bool {
    let gs = app.global_shortcut();
    let mut current = state.capture_key.lock().unwrap();
    if let Some(old) = current.as_ref() { if *old == accelerator { return true; } let _ = gs.unregister(old.as_str()); }
    if gs.register(accelerator.as_str()).is_ok() { *current = Some(accelerator); true }
    else { if let Some(old) = current.as_ref() { let _ = gs.register(old.as_str()); } false }
}
#[tauri::command] pub fn watch_drops() {}
#[tauri::command] pub fn quit_app(app: AppHandle) { app.exit(0); }

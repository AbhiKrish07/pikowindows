// Windows: now playing (GSMTC), per-app volume (WASAPI sessions), Bluetooth (WinRT), notifications
// (scheduled toasts), idle time, display requests, input counts for typing sounds, the audio
// listener for the beat, and window placement tricks.
#![allow(non_snake_case)]
use base64::Engine;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::core::{w, Interface, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::UI::WindowsAndMessaging::*;

const AUMID: &str = "com.piko.pocketpet";
static APP: OnceLock<AppHandle> = OnceLock::new();
fn com() { unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); } }
fn now_ms() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }
fn hwnd_of(w: &WebviewWindow) -> Option<HWND> { w.hwnd().ok().map(|h| HWND(h.0 as _)) }

pub fn early_init() {
    // Notifications are sent under Piko's own identity.
    unsafe { let _ = windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(AUMID)); }
}

pub fn start(app: AppHandle) {
    let _ = APP.set(app.clone());
    let a = app.clone(); std::thread::spawn(move || media_loop(a));
    let a = app.clone(); std::thread::spawn(move || bluetooth_loop(a));
    std::thread::spawn(move || lock_loop(app));
}

// ---------------- Windows and the desktop ----------------
pub fn no_activate(w: &WebviewWindow, on: bool) {
    let Some(h) = hwnd_of(w) else { return };
    unsafe {
        let style = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let flag = WS_EX_NOACTIVATE.0 as isize | WS_EX_TOOLWINDOW.0 as isize;
        let next = if on { style | flag } else { (style & !(WS_EX_NOACTIVATE.0 as isize)) | WS_EX_TOOLWINDOW.0 as isize };
        SetWindowLongPtrW(h, GWL_EXSTYLE, next);
    }
}

/// Mouse clicks pass straight through to whatever is underneath, and the window never takes focus.
pub fn click_through(w: &WebviewWindow) {
    let _ = w.set_ignore_cursor_events(true);
    let Some(h) = hwnd_of(w) else { return };
    unsafe {
        let style = GetWindowLongPtrW(h, GWL_EXSTYLE);
        SetWindowLongPtrW(h, GWL_EXSTYLE, style | (WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0 | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize);
    }
    // WebView2 can reset this when it first shows, so it is applied again a moment later.
    let w2 = w.clone();
    std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(600)); let _ = w2.set_ignore_cursor_events(true); });
}

unsafe extern "system" fn find_worker(top: HWND, out: LPARAM) -> BOOL {
    if FindWindowExW(top, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null()).map(|h| !h.is_invalid()).unwrap_or(false) {
        if let Ok(worker) = FindWindowExW(HWND::default(), top, w!("WorkerW"), PCWSTR::null()) { *(out.0 as *mut HWND) = worker; }
    }
    BOOL(1)
}
/// Places the desktop lyrics above the wallpaper and below the icons, the classic "live wallpaper" spot.
pub fn behind_desktop_icons(w: &WebviewWindow) {
    let Some(me) = hwnd_of(w) else { return };
    unsafe {
        let Ok(progman) = FindWindowW(w!("Progman"), PCWSTR::null()) else { return };
        let _ = SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(1), SMTO_NORMAL, 1000, None);
        let mut worker = HWND::default();
        let _ = EnumWindows(Some(find_worker), LPARAM(&mut worker as *mut HWND as isize));
        // Windows 11 24H2 keeps the WorkerW inside Progman instead.
        if worker.is_invalid() || worker.0.is_null() { worker = FindWindowExW(progman, HWND::default(), w!("WorkerW"), PCWSTR::null()).unwrap_or_default(); }
        if !worker.0.is_null() { let _ = SetParent(me, worker); }
        else { let _ = SetWindowPos(me, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
    }
}

/// A file's or app's large icon, read with SHGetFileInfo and encoded as PNG.
pub fn icon_png(path: &str) -> Option<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS};
    use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    com();
    unsafe {
        let mut info = SHFILEINFOW::default();
        let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
        if SHGetFileInfoW(PCWSTR(wide.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(0), Some(&mut info), std::mem::size_of::<SHFILEINFOW>() as u32, SHGFI_ICON | SHGFI_LARGEICON) == 0 || info.hIcon.is_invalid() { return None; }
        let mut ii = ICONINFO::default();
        let ok = GetIconInfo(info.hIcon, &mut ii).is_ok();
        let _ = DestroyIcon(info.hIcon);
        if !ok { return None; }
        let mut bm = BITMAP::default();
        GetObjectW(ii.hbmColor, std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut BITMAP as _));
        let (w, h) = (bm.bmWidth.max(1), bm.bmHeight.max(1));
        let mut bi = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
        let mut px = vec![0u8; (w * h * 4) as usize];
        let dc = CreateCompatibleDC(None);
        let got = GetDIBits(dc, ii.hbmColor, 0, h as u32, Some(px.as_mut_ptr() as _), &mut bi, DIB_RGB_COLORS);
        let _ = DeleteDC(dc); let _ = DeleteObject(ii.hbmColor); let _ = DeleteObject(ii.hbmMask);
        if got == 0 { return None; }
        let has_alpha = px.chunks(4).any(|c| c[3] != 0);
        for c in px.chunks_mut(4) { c.swap(0, 2); if !has_alpha { c[3] = 255; } }
        let mut out = Vec::new();
        { let mut enc = png::Encoder::new(&mut out, w as u32, h as u32); enc.set_color(png::ColorType::Rgba); enc.set_depth(png::BitDepth::Eight);
          let mut wr = enc.write_header().ok()?; wr.write_image_data(&px).ok()?; }
        Some(out)
    }
}

pub fn wallpaper_path() -> Option<String> {
    let mut buf = [0u16; 520];
    unsafe { SystemParametersInfoW(SPI_GETDESKWALLPAPER, buf.len() as u32, Some(buf.as_mut_ptr() as _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)).ok()?; }
    let s = String::from_utf16_lossy(&buf[..buf.iter().position(|c| *c == 0).unwrap_or(0)]);
    (!s.is_empty()).then_some(s)
}
pub fn work_area() -> Option<(i32, i32, i32, i32)> {
    let mut r = RECT::default();
    unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut r as *mut RECT as _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)).ok()?; }
    Some((r.left, r.top, r.right, r.bottom))
}

unsafe extern "system" fn collect_visible(h: HWND, out: LPARAM) -> BOOL {
    let list = &mut *(out.0 as *mut Vec<u32>);
    let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    if IsWindowVisible(h).as_bool() && GetWindowTextLengthW(h) > 0 && GetWindow(h, GW_OWNER).map(|o| o.0.is_null()).unwrap_or(true) && ex & WS_EX_TOOLWINDOW.0 as isize == 0 {
        let mut pid = 0u32; GetWindowThreadProcessId(h, Some(&mut pid)); if pid != 0 { list.push(pid); }
    }
    BOOL(1)
}
/// The apps you opened: processes with an ordinary visible window.
pub fn visible_window_pids() -> Vec<u32> {
    let mut list: Vec<u32> = vec![];
    unsafe { let _ = EnumWindows(Some(collect_visible), LPARAM(&mut list as *mut Vec<u32> as isize)); }
    list.sort(); list.dedup(); list
}

pub fn battery() -> (Option<f64>, bool) {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut s = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut s) }.is_err() || s.BatteryFlag & 128 != 0 || s.BatteryLifePercent == 255 { return (None, false); }
    (Some(s.BatteryLifePercent as f64), s.ACLineStatus == 1)
}

fn exe_path(pid: u32) -> Option<String> {
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024]; let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        ok.then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }
}

fn exe_name(pid: u32) -> String {
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return format!("App {pid}") };
        let mut buf = [0u16; 1024]; let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        if !ok { return format!("App {pid}"); }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        let file = path.rsplit('\\').next().unwrap_or(&path).to_string();
        let stem = file.strip_suffix(".exe").or(file.strip_suffix(".EXE")).unwrap_or(&file).to_string();
        let mut c = stem.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or(stem)
    }
}

// ---------------- Idle, display requests, keeping awake, lock ----------------
pub fn idle_seconds() -> f64 {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe {
        if !GetLastInputInfo(&mut info).as_bool() { return 0.0; }
        windows::Win32::System::SystemInformation::GetTickCount().wrapping_sub(info.dwTime) as f64 / 1000.0
    }
}
static AWAKE: AtomicBool = AtomicBool::new(false);
/// True while something keeps the display on (a video, a call) or a full-screen app or presentation runs.
pub fn display_held() -> bool {
    use windows::Win32::System::Power::{CallNtPowerInformation, SystemExecutionState, ES_DISPLAY_REQUIRED};
    use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
    let mut state = 0u32;
    let held = unsafe { CallNtPowerInformation(SystemExecutionState, None, 0, Some(&mut state as *mut u32 as _), 4) }.is_ok()
        && state & ES_DISPLAY_REQUIRED.0 != 0 && !AWAKE.load(Ordering::SeqCst);
    let busy = unsafe { SHQueryUserNotificationState() }.map(|q| q == QUNS_BUSY || q == QUNS_RUNNING_D3D_FULL_SCREEN || q == QUNS_PRESENTATION_MODE).unwrap_or(false);
    held || busy
}
static AWAKE_TX: OnceLock<Mutex<mpsc::Sender<bool>>> = OnceLock::new();
pub fn keep_awake(on: bool) {
    use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
    // The request belongs to a thread, so one thread holds it for as long as it is wanted.
    let tx = AWAKE_TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<bool>();
        std::thread::spawn(move || for on in rx { unsafe {
            SetThreadExecutionState(if on { ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS });
        } });
        Mutex::new(tx)
    });
    AWAKE.store(on, Ordering::SeqCst);
    let _ = tx.lock().unwrap().send(on);
}
fn lock_loop(app: AppHandle) {
    use windows::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS};
    let mut locked = false;
    loop {
        std::thread::sleep(Duration::from_secs(2));
        // The input desktop cannot be opened while the lock screen is up.
        let now = unsafe { match OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_ACCESS_FLAGS(0x0100)) { Ok(h) => { let _ = CloseDesktop(h); false } Err(_) => true } };
        if now && !locked { let _ = app.emit("session-locked", ()); }
        locked = now;
    }
}

// ---------------- Now playing (Global System Media Transport Controls) ----------------
use windows::Media::Control::{GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
static MEDIA: Mutex<Option<Value>> = Mutex::new(None);
fn ticks_to_s(t: i64) -> f64 { t as f64 / 10_000_000.0 }
fn session() -> Option<Session> { com(); Manager::RequestAsync().ok()?.get().ok()?.GetCurrentSession().ok() }
fn app_name(aumid: &str) -> String {
    let tail = aumid.rsplit('!').next().unwrap_or(aumid);
    let tail = tail.rsplit('\\').next().unwrap_or(tail);
    let tail = tail.strip_suffix(".exe").unwrap_or(tail);
    tail.rsplit('.').next().unwrap_or(tail).to_string()
}
fn read_art(s: &Session) -> Option<String> {
    use windows::Storage::Streams::DataReader;
    let props = s.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 8_000_000 { return None; }
    let mime = stream.ContentType().map(|c| c.to_string()).unwrap_or_else(|_| "image/png".into());
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).ok()?).ok()?;
    reader.LoadAsync(size).ok()?.get().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    Some(format!("data:{};base64,{}", if mime.is_empty() { "image/png" } else { &mime }, base64::engine::general_purpose::STANDARD.encode(buf)))
}
fn media_loop(app: AppHandle) {
    com();
    let mut art_for = String::new(); let mut art: Option<String> = None; let mut last: Option<Value> = None;
    loop {
        let reading = (|| -> Option<Value> {
            let mgr = Manager::RequestAsync().ok()?.get().ok()?;
            let s = mgr.GetCurrentSession().ok()?;
            let props = s.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
            let title = props.Title().ok()?.to_string();
            if title.is_empty() { return None; }
            let artist = props.Artist().map(|a| a.to_string()).unwrap_or_default();
            let info = s.GetPlaybackInfo().ok()?;
            let playing = info.PlaybackStatus().ok() == Some(Status::Playing);
            let can_seek = info.Controls().and_then(|c| c.IsPlaybackPositionEnabled()).unwrap_or(false);
            let tl = s.GetTimelineProperties().ok()?;
            let position = ticks_to_s(tl.Position().map(|t| t.Duration).unwrap_or(0));
            let duration = ticks_to_s(tl.EndTime().map(|t| t.Duration).unwrap_or(0) - tl.StartTime().map(|t| t.Duration).unwrap_or(0)).max(0.0);
            let updated = tl.LastUpdatedTime().map(|d| d.UniversalTime).unwrap_or(0);
            // FILETIME ticks to Unix milliseconds. Players that never update this get "now".
            let stamp = if updated > 0 { (updated - 116_444_736_000_000_000) / 10_000 } else { now_ms() };
            let aumid = s.SourceAppUserModelId().map(|a| a.to_string()).unwrap_or_default();
            let key = format!("{artist}\u{1}{title}");
            if key != art_for { art_for = key; art = read_art(&s); }
            Some(json!({ "title": title, "artist": artist, "album": props.AlbumTitle().map(|a| a.to_string()).unwrap_or_default(),
                "appId": aumid, "appName": app_name(&aumid), "playing": playing, "position": position, "duration": duration,
                "stamp": stamp, "artwork": art, "canSeek": can_seek }))
        })();
        let changed = match (&last, &reading) {
            (None, None) => false,
            (Some(a), Some(b)) => {
                let el = |v: &Value, at: i64| v["position"].as_f64().unwrap_or(0.0) + if v["playing"].as_bool().unwrap_or(false) { ((at - v["stamp"].as_i64().unwrap_or(at)) as f64 / 1000.0).max(0.0) } else { 0.0 };
                let t = now_ms();
                a["title"] != b["title"] || a["artist"] != b["artist"] || a["playing"] != b["playing"] || a["artwork"] != b["artwork"] || (el(a, t) - el(b, t)).abs() > 1.5
            }
            _ => true,
        };
        if changed { *MEDIA.lock().unwrap() = reading.clone(); let _ = app.emit("media", reading.clone()); last = reading; }
        std::thread::sleep(Duration::from_millis(700));
    }
}
pub fn media_get() -> Option<Value> { MEDIA.lock().unwrap().clone() }
pub fn media_control(action: &str) {
    let Some(s) = session() else { return };
    let _ = match action {
        "toggle" => s.TryTogglePlayPauseAsync().and_then(|o| o.get()).map(|_| ()),
        "next" => s.TrySkipNextAsync().and_then(|o| o.get()).map(|_| ()),
        "previous" => s.TrySkipPreviousAsync().and_then(|o| o.get()).map(|_| ()),
        "open" => {
            if let Ok(id) = s.SourceAppUserModelId() { let _ = std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{}", id)).spawn(); }
            Ok(())
        }
        _ => Ok(()),
    };
}
pub fn media_seek(seconds: f64) {
    if let Some(s) = session() { let _ = s.TryChangePlaybackPositionAsync((seconds * 10_000_000.0) as i64).and_then(|o| o.get()); }
}

// ---------------- Per-app volume (WASAPI audio sessions) ----------------
use windows::Win32::Media::Audio::{eConsole, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator};
use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
fn sessions() -> Vec<(u32, ISimpleAudioVolume, f32, bool)> {
    com();
    let mut out = vec![];
    unsafe {
        let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return out };
        let Ok(dev) = en.GetDefaultAudioEndpoint(eRender, eConsole) else { return out };
        let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { return out };
        let Ok(list) = mgr.GetSessionEnumerator() else { return out };
        for i in 0..list.GetCount().unwrap_or(0) {
            let Ok(c) = list.GetSession(i) else { continue };
            let Ok(c2) = c.cast::<IAudioSessionControl2>() else { continue };
            let pid = c2.GetProcessId().unwrap_or(0);
            if pid == 0 { continue; } // system sounds
            let active = c.GetState().map(|s| s == AudioSessionStateActive).unwrap_or(false);
            let peak = c.cast::<IAudioMeterInformation>().and_then(|m| m.GetPeakValue()).unwrap_or(0.0);
            let Ok(vol) = c.cast::<ISimpleAudioVolume>() else { continue };
            out.push((pid, vol, peak, active));
        }
    }
    out
}
/// Apps that are making sound right now.
pub fn mixer_list() -> Vec<Value> {
    let mut seen: HashMap<u32, Value> = HashMap::new();
    for (pid, vol, peak, active) in sessions() {
        if !active { continue; }
        let (v, m) = unsafe { (vol.GetMasterVolume().unwrap_or(1.0), vol.GetMute().map(|b| b.as_bool()).unwrap_or(false)) };
        seen.entry(pid).or_insert_with(|| json!({ "id": pid.to_string(), "name": exe_name(pid), "path": exe_path(pid), "volume": v, "muted": m, "level": peak }));
    }
    let mut list: Vec<Value> = seen.into_values().collect();
    list.sort_by(|a, b| b["level"].as_f64().partial_cmp(&a["level"].as_f64()).unwrap_or(std::cmp::Ordering::Equal));
    list
}
pub fn mixer_set(pid: u32, volume: f32) { for (p, v, _, _) in sessions() { if p == pid { unsafe { let _ = v.SetMasterVolume(volume, std::ptr::null()); } } } }
pub fn mixer_mute(pid: u32, muted: bool) { for (p, v, _, _) in sessions() { if p == pid { unsafe { let _ = v.SetMute(BOOL::from(muted), std::ptr::null()); } } } }

// ---------------- Bluetooth (paired devices, with connection changes as they happen) ----------------
use windows::Devices::Bluetooth::{BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::DeviceInformation;
use windows::Foundation::TypedEventHandler;
enum Bt { Classic(BluetoothDevice), Le(BluetoothLEDevice) }
static BT: Mutex<Vec<(String, Bt)>> = Mutex::new(Vec::new());
fn bt_value(id: &str, d: &Bt) -> Option<Value> {
    let (name, addr, connected) = match d {
        Bt::Classic(d) => (d.Name().ok()?.to_string(), d.BluetoothAddress().ok()?, d.ConnectionStatus().ok()? == BluetoothConnectionStatus::Connected),
        Bt::Le(d) => (d.Name().ok()?.to_string(), d.BluetoothAddress().ok()?, d.ConnectionStatus().ok()? == BluetoothConnectionStatus::Connected),
    };
    if name.is_empty() { return None; }
    Some(json!({ "name": name, "address": format!("{addr:012X}"), "id": id, "kind": "", "connected": connected, "battery": [] }))
}
fn bt_snapshot() -> Vec<Value> {
    let list = BT.lock().unwrap();
    let mut out: Vec<Value> = vec![]; let mut names = HashSet::new();
    for (id, d) in list.iter() { if let Some(v) = bt_value(id, d) {
        // A device paired both ways shows once, connected if either side is.
        let n = v["name"].as_str().unwrap_or("").to_string();
        if names.insert(n.clone()) { out.push(v); } else if v["connected"] == true { if let Some(o) = out.iter_mut().find(|o| o["name"] == n.as_str()) { o["connected"] = true.into(); } }
    } }
    out.sort_by(|a, b| (b["connected"] == true).cmp(&(a["connected"] == true)).then(a["name"].as_str().unwrap_or("").to_lowercase().cmp(&b["name"].as_str().unwrap_or("").to_lowercase())));
    out
}
fn bt_scan(app: &AppHandle) {
    let mut known: HashSet<String> = BT.lock().unwrap().iter().map(|(i, _)| i.clone()).collect();
    let selectors = [BluetoothDevice::GetDeviceSelectorFromPairingState(true), BluetoothLEDevice::GetDeviceSelectorFromPairingState(true)];
    for (n, sel) in selectors.into_iter().enumerate() {
        let Ok(sel) = sel else { continue };
        let Some(infos) = DeviceInformation::FindAllAsyncAqsFilter(&sel).ok().and_then(|o| o.get().ok()) else { continue };
        for info in infos {
            let Ok(id) = info.Id() else { continue };
            let id_s = id.to_string();
            if !known.insert(id_s.clone()) { continue; }
            let a = app.clone();
            let notify = move || { let _ = a.emit("bluetooth", bt_snapshot()); };
            let dev = if n == 0 {
                let Some(d) = BluetoothDevice::FromIdAsync(&id).ok().and_then(|o| o.get().ok()) else { continue };
                let f = notify.clone();
                let _ = d.ConnectionStatusChanged(&TypedEventHandler::new(move |_, _| { f(); Ok(()) }));
                Bt::Classic(d)
            } else {
                let Some(d) = BluetoothLEDevice::FromIdAsync(&id).ok().and_then(|o| o.get().ok()) else { continue };
                let f = notify.clone();
                let _ = d.ConnectionStatusChanged(&TypedEventHandler::new(move |_, _| { f(); Ok(()) }));
                Bt::Le(d)
            };
            BT.lock().unwrap().push((id_s, dev));
        }
    }
}
fn bluetooth_loop(app: AppHandle) {
    com();
    loop {
        bt_scan(&app);
        let _ = app.emit("bluetooth", bt_snapshot());
        // Newly paired devices are picked up now and then; connection changes arrive at once by event.
        std::thread::sleep(Duration::from_secs(60));
    }
}
pub fn bluetooth_list() -> Vec<Value> { bt_snapshot() }
pub fn bluetooth_open_settings() { let _ = std::process::Command::new("explorer.exe").arg("ms-settings:bluetooth").spawn(); }

// ---------------- Notifications (scheduled toasts survive quitting Piko) ----------------
use windows::UI::Notifications::{ScheduledToastNotification, ToastNotificationManager};
fn toast_id(id: &str) -> String { id.chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect() }
fn xml_escape(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;") }
pub fn toast_schedule(id: &str, text: &str, at: i64) -> Option<String> {
    com();
    let r = (|| -> windows::core::Result<()> {
        let xml = windows::Data::Xml::Dom::XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(format!("<toast scenario=\"reminder\"><visual><binding template=\"ToastGeneric\"><text>Piko</text><text>{}</text></binding></visual><actions><action content=\"Done\" arguments=\"done\" activationType=\"foreground\"/><action activationType=\"system\" arguments=\"dismiss\" content=\"\"/></actions></toast>", xml_escape(text))))?;
        let when = windows::Foundation::DateTime { UniversalTime: at.max(now_ms() + 1000) * 10_000 + 116_444_736_000_000_000 };
        let toast = ScheduledToastNotification::CreateScheduledToastNotification(&xml, when)?;
        toast.SetId(&HSTRING::from(toast_id(id)))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(AUMID))?.AddToSchedule(&toast)
    })();
    r.err().map(|e| format!("Windows did not accept the notification ({}). Allow notifications for Piko in Settings → System → Notifications", e.message()))
}
pub fn toast_cancel(id: &str) {
    com();
    let want = toast_id(id);
    if let Ok(n) = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(AUMID)) {
        if let Ok(list) = n.GetScheduledToastNotifications() {
            for t in list { if t.Id().map(|i| i.to_string() == want).unwrap_or(false) { let _ = n.RemoveFromSchedule(&t); } }
        }
    }
}

// ---------------- Typing and click sounds: only "a key went down / up" and "a click" are passed on ----------------
static CLICKS_ON: AtomicBool = AtomicBool::new(false);
static INPUT_TX: OnceLock<Mutex<mpsc::Sender<&'static str>>> = OnceLock::new();
static HELD: Mutex<Option<HashSet<u32>>> = Mutex::new(None);
fn send(kind: &'static str) { if let Some(tx) = INPUT_TX.get() { let _ = tx.lock().unwrap().send(kind); } }
unsafe extern "system" fn key_hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code >= 0 && CLICKS_ON.load(Ordering::Relaxed) {
        // The key code is used only to ignore auto-repeat, and is never stored or sent.
        let vk = (*(l.0 as *const KBDLLHOOKSTRUCT)).vkCode;
        let mut held = HELD.lock().unwrap(); let set = held.get_or_insert_with(HashSet::new);
        match w.0 as u32 { WM_KEYDOWN | WM_SYSKEYDOWN => { if set.insert(vk) { send("key"); } } WM_KEYUP | WM_SYSKEYUP => { set.remove(&vk); send("release"); } _ => {} }
    }
    CallNextHookEx(HHOOK::default(), code, w, l)
}
unsafe extern "system" fn mouse_hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code >= 0 && CLICKS_ON.load(Ordering::Relaxed) && (w.0 as u32 == WM_LBUTTONDOWN || w.0 as u32 == WM_RBUTTONDOWN) { send("click"); }
    CallNextHookEx(HHOOK::default(), code, w, l)
}
pub fn clicks(app: AppHandle, on: bool) {
    CLICKS_ON.store(on, Ordering::SeqCst);
    if !on || INPUT_TX.get().is_some() { return; }
    let (tx, rx) = mpsc::channel::<&'static str>();
    let _ = INPUT_TX.set(Mutex::new(tx));
    std::thread::spawn(move || for kind in rx { let _ = app.emit("input", json!({ "kind": kind })); });
    std::thread::spawn(|| unsafe {
        let module = windows::Win32::System::LibraryLoader::GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
        let inst = windows::Win32::Foundation::HINSTANCE(module.0);
        let _k = SetWindowsHookExW(WH_KEYBOARD_LL, Some(key_hook), inst, 0);
        let _m = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), inst, 0);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() { let _ = TranslateMessage(&msg); DispatchMessageW(&msg); }
    });
}

// ---------------- The audio listener: two loudness numbers, nothing stored or sent ----------------
static EARS_USERS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static EARS_RUNNING: AtomicBool = AtomicBool::new(false);
pub fn ears(app: AppHandle, label: String, on: bool) {
    let mut g = EARS_USERS.lock().unwrap(); let users = g.get_or_insert_with(HashSet::new);
    if on { users.insert(label); } else { users.remove(&label); }
    let wanted = !users.is_empty();
    drop(g);
    if wanted && !EARS_RUNNING.swap(true, Ordering::SeqCst) { std::thread::spawn(move || listen(app)); }
    if !wanted { EARS_RUNNING.store(false, Ordering::SeqCst); }
}
fn listen(app: AppHandle) {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let run = || -> Option<cpal::Stream> {
        let dev = cpal::default_host().default_output_device()?;
        let cfg = dev.default_output_config().ok()?;
        if cfg.sample_format() != cpal::SampleFormat::F32 { return None; }
        let channels = cfg.channels().max(1) as usize;
        let (mut low, mut peak, mut bass_avg, mut last) = (0f32, 0.05f32, 0f32, Instant::now());
        let a = app.clone();
        // Building an input stream on an output device gives WASAPI loopback: what the PC is playing.
        let stream = dev.build_input_stream(&cfg.config(), move |data: &[f32], _: &cpal::InputCallbackInfo| {
            let (mut sum, mut bsum, mut n) = (0f32, 0f32, 0f32);
            for frame in data.chunks(channels) {
                let x = frame.iter().sum::<f32>() / channels as f32;
                low += (x - low) * 0.02;
                sum += x * x; bsum += low * low; n += 1.0;
            }
            if n == 0.0 { return; }
            let rms = (sum / n).sqrt(); let bass = (bsum / n).sqrt();
            peak = (peak * 0.9995).max(rms).max(0.02);
            bass_avg = bass_avg * 0.95 + bass * 0.05;
            if rms < 1e-4 || last.elapsed() < Duration::from_millis(33) { return; }
            last = Instant::now();
            let level = (rms / peak).min(1.0);
            let kick = ((bass - bass_avg * 1.3) / peak * 3.0).clamp(0.0, 1.0);
            let _ = a.emit("beat", json!({ "level": level, "kick": kick }));
        }, |_| {}, None).ok()?;
        stream.play().ok()?;
        Some(stream)
    };
    let stream = run();
    while EARS_RUNNING.load(Ordering::SeqCst) && stream.is_some() { std::thread::sleep(Duration::from_millis(150)); }
    drop(stream);
    EARS_RUNNING.store(false, Ordering::SeqCst);
}

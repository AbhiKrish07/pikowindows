// Busiest apps and system load, read with sysinfo. CPU is the time spent between two readings, as in Activity Monitor.
use serde_json::json;
use std::sync::Mutex;
use sysinfo::{Disks, ProcessesToUpdate, System};

static SYS: Mutex<Option<System>> = Mutex::new(None);

#[tauri::command]
pub fn meters() -> serde_json::Value {
    let mut guard = SYS.lock().unwrap();
    let sys = guard.get_or_insert_with(System::new_all);
    sys.refresh_processes(ProcessesToUpdate::All, true);
    sys.refresh_cpu_usage(); sys.refresh_memory();
    let cores = sys.cpus().len().max(1) as f32;
    let readings: Vec<_> = sys.processes().iter().filter_map(|(pid, p)| {
        let exe = p.exe()?.to_string_lossy().into_owned();
        // sysinfo reports a share of one core; Task Manager shows a share of all of them.
        Some(json!({ "pid": pid.as_u32(), "path": exe, "cpu": p.cpu_usage() / cores, "megabytes": p.memory() as f64 / 1_048_576.0 }))
    }).collect();
    let disks = Disks::new_with_refreshed_list();
    let disk = disks.iter().find(|d| d.mount_point().to_string_lossy().starts_with("C:")).or(disks.iter().next())
        .map(|d| 100.0 * (1.0 - d.available_space() as f64 / d.total_space().max(1) as f64)).unwrap_or(0.0);
    let (battery, charging) = crate::win::battery();
    json!({ "readings": readings, "visible": crate::win::visible_window_exes(), "cpu": sys.global_cpu_usage(),
            "memory": 100.0 * sys.used_memory() as f64 / sys.total_memory().max(1) as f64, "disk": disk, "battery": battery, "charging": charging })
}

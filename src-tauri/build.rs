fn main() {
    // PIKO_CHECK_ONLY skips the Windows resource step, so the code can be type-checked from a Mac.
    if std::env::var("PIKO_CHECK_ONLY").is_ok() { println!("cargo:rustc-cfg=desktop"); println!("cargo:rustc-cfg=piko_check"); return; }
    tauri_build::build()
}

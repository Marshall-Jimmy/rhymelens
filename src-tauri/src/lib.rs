mod fast_export;
mod ne_proxy;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            use tauri::Manager;
            // 本地网易云代理：监听 127.0.0.1:17823，前端 apiBase.ts 会切到这个地址。
            // 登录态存在应用数据目录，重启后自动恢复。
            let dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            let _ = std::fs::create_dir_all(&dir);
            std::thread::spawn(move || ne_proxy::start(17823, dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fast_export::fast_export_begin,
            fast_export::fast_export_frames,
            fast_export::fast_export_write_file,
            fast_export::fast_export_extract_video,
            fast_export::fast_export_video_batch,
            fast_export::fast_export_encode,
            fast_export::fast_export_cleanup,
            fast_export::fast_export_capabilities,
        ])
        .run(tauri::generate_context!())
        .expect("error while running RhymeLens");
}

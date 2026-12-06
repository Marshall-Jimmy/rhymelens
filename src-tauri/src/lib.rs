mod fast_export;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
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

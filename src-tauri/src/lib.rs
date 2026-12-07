mod fast_export;
mod ne_proxy;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// 桌面歌词小窗由 Rust 同步创建。
///
/// 前端 `new WebviewWindow()` 只是发起异步 invoke，紧接着 show() 会拿不到窗口；
/// 而且每条 JS→Rust 错误都被包在 promise 里很难排查。这里 build() 是同步的，
/// 失败会把具体原因原样返回给前端。窗口按需创建一次，后续只是 show/hide。
#[tauri::command]
fn ensure_mini_window(app: AppHandle, url: Option<String>) -> Result<bool, String> {
    if app.get_webview_window("mini").is_some() {
        return Ok(true)
    }
    // 不要写进 tauri.conf.json：启动阶段第二个 webview 会抢在自定义协议注册前导航。
    // 直接复用主窗口的真实 URL（http(s)://...），而不是 WebviewUrl::App：
    // 后者在第二个 WebView2 里会解析到错误入口，窗口建出来却是一片纯白（实测）。
    // mini 身份靠 label 判断，不需要 query。
    let parsed = url
        .and_then(|s| tauri::Url::parse(&s).ok())
        .unwrap_or_else(|| tauri::Url::parse("http://tauri.localhost/").unwrap());
    WebviewWindowBuilder::new(&app, "mini", WebviewUrl::External(parsed))
        .title("韵镜 · 桌面歌词")
        .inner_size(520.0, 168.0)
        .min_inner_size(360.0, 120.0)
        .resizable(false)
        .decorations(false)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        // 主窗口在 tauri.conf.json 里也带这两个参数；新窗口不继承，
        // 本机 WebView2 缺了就会建出白屏（实测）。
        .additional_browser_args("--no-sandbox --disable-gpu-sandbox")
        .build()
        .map_err(|e| e.to_string())?;
    Ok(false)
}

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

            // 小窗在启动时就建好并隐藏：按需新建的第二个 WebView2 在这台机器上
            // 不会触发任何 page-load（只有白框）。此时自定义协议已注册，
            // 让它提前把页面加载完，用户点按钮时只做 show。
            let handle = app.handle().clone();
            if ensure_mini_window(handle, None).is_ok() {
                if let Some(w) = app.get_webview_window("mini") {
                    let _ = w.hide();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ensure_mini_window,
            fast_export::fast_export_begin,
            fast_export::fast_export_frames,
            fast_export::fast_export_write_file,
            fast_export::fast_export_extract_video,
            fast_export::fast_export_video_batch,
            fast_export::fast_export_encode,
            fast_export::fast_export_cancel,
            fast_export::fast_export_cleanup,
            fast_export::fast_export_capabilities,
        ])
        .run(tauri::generate_context!())
        .expect("error while running RhymeLens");
}

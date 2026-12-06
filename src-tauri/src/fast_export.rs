//! 高速导出：接收前端离屏渲染的 JPEG 帧，调用内置 ffmpeg 编码成 MP4。
//! 与浏览器 MediaRecorder 不同，这里不受实时时长限制——渲染多快，导出就多快。

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri::path::BaseDirectory;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeProgress {
    pub ratio: f64,
    pub message: String,
}

fn safe_name(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect()
}

fn temp_job_dir(job: &str) -> PathBuf {
    std::env::temp_dir().join(format!("rhymelens-fast-{}", safe_name(job)))
}

/// 定位内置 ffmpeg：优先 Tauri externalBin，其次开发目录，最后系统 PATH。
fn find_ffmpeg(app: &AppHandle) -> PathBuf {
    let name = "ffmpeg-x86_64-pc-windows-msvc.exe";
    let mut candidates = Vec::new();
    if let Ok(p) = app.path().resolve(&format!("binaries/{}", name), BaseDirectory::Resource) {
        candidates.push(p);
    }
    if let Ok(p) = app.path().resolve(name, BaseDirectory::Resource) {
        candidates.push(p);
    }
    if let Ok(p) = app.path().resolve(
        &format!("../src-tauri/binaries/{}", name),
        BaseDirectory::Resource,
    ) {
        candidates.push(p);
    }
    candidates.push(PathBuf::from(name)); // PATH
    for p in candidates {
        if p.exists() {
            return p;
        }
    }
    PathBuf::from("ffmpeg")
}

/// 创建一次导出任务的临时目录，返回绝对路径。
#[tauri::command]
pub fn fast_export_begin(job: String) -> Result<String, String> {
    let dir = temp_job_dir(&job);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// 批量写入帧：frames[i] 对应 start+i 号帧的 JPEG 二进制。
#[tauri::command]
pub fn fast_export_frames(dir: String, start: u32, frames: Vec<Vec<u8>>) -> Result<(), String> {
    let base = Path::new(&dir);
    for (i, bytes) in frames.into_iter().enumerate() {
        let path = base.join(format!("f{:05}.jpg", start + i as u32));
        fs::write(path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 写入字幕轨（SRT）或音频等辅助文件。
#[tauri::command]
pub fn fast_export_write_file(dir: String, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let path = Path::new(&dir).join(safe_name(&name));
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// 视频背景：把用户选的 mp4 抽成逐帧 JPEG。
/// 用 `v%05d.jpg`，和歌词帧的 `f%05d.jpg` 不冲突。
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoExtractOpts {
    pub dir: String,
    /// 已写进临时目录的视频绝对路径
    pub input: String,
    pub fps: u32,
    /// 从视频的第几秒开始（对应导出的 startAt）
    pub from: f64,
    pub duration: f64,
}

#[tauri::command]
pub fn fast_export_extract_video(app: AppHandle, opts: VideoExtractOpts) -> Result<u32, String> {
    let ffmpeg = find_ffmpeg(&app);
    let input = PathBuf::from(&opts.input);
    let pattern = Path::new(&opts.dir).join("v%05d.jpg");
    let status = Command::new(ffmpeg)
        .arg("-y")
        .arg("-ss")
        .arg(opts.from.to_string())
        .arg("-i")
        .arg(&input)
        .arg("-t")
        .arg(opts.duration.to_string())
        .arg("-vf")
        .arg(format!("fps={}", opts.fps))
        .arg("-q:v")
        .arg("3")
        .arg(&pattern)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| e.to_string())?;
    if !status.status.success() {
        let msg = String::from_utf8_lossy(&status.stderr);
        return Err(format!("ffmpeg 抽帧失败: {}", &msg[..msg.len().min(300)]));
    }
    let count = fs::read_dir(&opts.dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            n.starts_with('v') && n.ends_with(".jpg")
        })
        .count() as u32;
    Ok(count)
}

/// 按批次取回抽好的视频帧（比逐帧 IPC 少两个数量级的往返）。
#[tauri::command]
pub fn fast_export_video_batch(dir: String, start: u32, count: u32) -> Result<Vec<Vec<u8>>, String> {
    let base = Path::new(&dir);
    let mut out = Vec::with_capacity(count as usize);
    for i in start..start + count {
        // ffmpeg 的 %05d 从 1 开始计数，前端的帧下标从 0 开始
        let path = base.join(format!("v{:05}.jpg", i + 1));
        match fs::read(&path) {
            Ok(b) => out.push(b),
            Err(_) => break,
        }
    }
    Ok(out)
}

/// 编码参数
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeOpts {
    pub dir: String,
    pub output: String,
    pub fps: u32,
    pub total_frames: u32,
    pub hardware: bool,
    pub quality: String, // fast | balanced | quality
    pub audio: Option<String>, // 临时音频文件绝对路径
    pub subtitle: Option<String>, // 外挂 SRT 绝对路径
}

/// 调 ffmpeg 编码。进度通过 `fast-export-progress` 事件广播。
#[tauri::command]
pub async fn fast_export_encode(app: AppHandle, opts: EncodeOpts) -> Result<String, String> {
    let ffmpeg = find_ffmpeg(&app);
    let base = Path::new(&opts.dir);
    let pattern = base.join("f%05d.jpg");

    // 质量档位
    let (vcodec, preset, crf) = if opts.hardware {
        ("h264_nvenc", "p1", if opts.quality == "quality" { "16" } else { "21" })
    } else {
        let preset = match opts.quality.as_str() {
            "fast" => "ultrafast",
            "quality" => "medium",
            _ => "veryfast",
        };
        let crf = match opts.quality.as_str() {
            "fast" => "26",
            "quality" => "18",
            _ => "22",
        };
        ("libx264", preset, crf)
    };

    let _ = app.emit(
        "fast-export-progress",
        EncodeProgress { ratio: 0.0, message: "正在编码…".into() },
    );

    let mut args: Vec<String> = vec![
        "-y".into(),
        "-framerate".into(), opts.fps.to_string(),
        // 前端帧号从 0 开始；image2 默认从 1 开始，不写这句会丢掉第一帧
        "-start_number".into(), "0".into(),
        "-i".into(), pattern.to_string_lossy().into_owned(),
    ];
    if let Some(audio) = &opts.audio {
        args.push("-i".into());
        args.push(audio.clone());
    }
    args.push("-c:v".into());
    args.push(vcodec.into());
    if opts.hardware {
        args.push("-preset".into()); args.push(preset.into());
        args.push("-cq".into()); args.push(crf.into());
        args.push("-pix_fmt".into()); args.push("yuv420p".into());
    } else {
        args.push("-preset".into()); args.push(preset.into());
        args.push("-crf".into()); args.push(crf.into());
        args.push("-pix_fmt".into()); args.push("yuv420p".into());
    }

    // 外挂 SRT：转成 mov_text 内封（MP4 兼容）
    if let Some(sub) = &opts.subtitle {
        args.push("-i".into()); args.push(sub.clone());
        args.push("-c:s".into()); args.push("mov_text".into());
    }

    if opts.audio.is_some() {
        args.push("-c:a".into()); args.push("aac".into());
        args.push("-b:a".into()); args.push("192k".into());
        args.push("-shortest".into());
    }
    args.push("-movflags".into()); args.push("+faststart".into());
    args.push("-progress".into()); args.push("pipe:1".into());
    args.push("-nostats".into());
    args.push(opts.output.clone());

    let mut child = Command::new(&ffmpeg)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动 ffmpeg 失败：{}（路径 {}）", e, ffmpeg.display()))?;

    let total_us = opts.total_frames as f64 * 1_000_000.0 / opts.fps.max(1) as f64;
    let stdout = child.stdout.take().ok_or("无法读取 ffmpeg 进度")?;
    for line in BufReader::new(stdout).lines().flatten() {
        if let Some(v) = line.strip_prefix("out_time_us=") {
            if let Ok(us) = v.parse::<f64>() {
                let ratio = (us / total_us).clamp(0.0, 1.0);
                let _ = app.emit(
                    "fast-export-progress",
                    EncodeProgress { ratio, message: format!("编码中 {}%", (ratio * 100.0) as u32) },
                );
            }
        }
    }

    let status = child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("ffmpeg 编码失败（退出码 {}）", status.code().unwrap_or(-1)));
    }

    let _ = app.emit(
        "fast-export-progress",
        EncodeProgress { ratio: 1.0, message: "编码完成".into() },
    );
    Ok(opts.output)
}

/// 清理临时目录
#[tauri::command]
pub fn fast_export_cleanup(job: String) -> Result<(), String> {
    let dir = temp_job_dir(&job);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 探测 ffmpeg 是否可用（含硬件编码器）
#[tauri::command]
pub fn fast_export_capabilities(app: AppHandle) -> Result<serde_json::Value, String> {
    let ffmpeg = find_ffmpeg(&app);
    let out = Command::new(&ffmpeg)
        .arg("-encoders")
        .output()
        .map_err(|e| format!("无法执行 ffmpeg：{}", e))?;
    let text = String::from_utf8_lossy(&out.stdout);
    Ok(serde_json::json!({
        "available": out.status.success(),
        "path": ffmpeg.to_string_lossy(),
        "nvenc": text.contains("h264_nvenc"),
        "qsv": text.contains("h264_qsv"),
        "x264": text.contains("libx264"),
    }))
}

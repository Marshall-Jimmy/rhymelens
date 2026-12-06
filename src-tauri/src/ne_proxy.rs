//! 本地网易云代理：桌面版内起 HTTP 服务，复刻 server/ne.mjs 的接口。
//! 前端按环境切换 API base（src/core/import/apiBase.ts），两版共用登录/导入逻辑。
//!
//! 接口（均 /ne/ 前缀）：
//!   GET  /login/status              登录状态
//!   GET  /login/qr                  生成二维码（返回 unikey + qrUrl）
//!   GET  /login/check?key=          轮询扫码（803 成功写 cookie）
//!   POST /login/logout              退出
//!   GET  /login/playlists?uid=      我的歌单（带登录态可见私有）
//!   其他 /api/*  /resolve  /cover  /parse/audio  透传到网易云（带 cookie）

use aes::cipher::{generic_array::GenericArray, BlockDecrypt, BlockEncrypt, KeyInit};
use aes::Aes128;
use md5::{Digest, Md5};
use reqwest::blocking::Client;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const NE: &str = "https://music.163.com";

#[derive(Default)]
pub struct State {
    pub cookie: Mutex<String>,
    pub sessions: Mutex<HashMap<String, String>>,
}

fn hex_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let val = |c: u8| match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        b'A'..=b'F' => c - b'A' + 10,
        _ => 0,
    };
    let mut out = Vec::with_capacity(b.len() / 2);
    let mut i = 0;
    while i + 1 < b.len() {
        out.push((val(b[i]) << 4) | val(b[i + 1]));
        i += 2;
    }
    out
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{:02X}", b));
    }
    s
}

fn hex_encode_lower(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

/// AES-128-ECB 加密，PKCS7 padding
fn aes_ecb_encrypt(data: &[u8], key: &[u8; 16]) -> Vec<u8> {
    let cipher = Aes128::new_from_slice(key).expect("aes128 key");
    let pad = 16 - (data.len() % 16);
    let mut buf = data.to_vec();
    buf.extend(std::iter::repeat(pad as u8).take(pad));
    for chunk in buf.chunks_mut(16) {
        let block = GenericArray::from_mut_slice(chunk);
        cipher.encrypt_block(block);
    }
    buf
}

/// AES-128-ECB 解密，去 PKCS7 padding
fn aes_ecb_decrypt(data: &[u8], key: &[u8; 16]) -> Option<Vec<u8>> {
    if data.is_empty() || data.len() % 16 != 0 {
        return None;
    }
    let cipher = Aes128::new_from_slice(key).ok()?;
    let mut buf = data.to_vec();
    for chunk in buf.chunks_mut(16) {
        let block = GenericArray::from_mut_slice(chunk);
        cipher.decrypt_block(block);
    }
    let pad = *buf.last()? as usize;
    if pad == 0 || pad > 16 || pad > buf.len() {
        return None;
    }
    buf.truncate(buf.len() - pad);
    Some(buf)
}

/// eapi 加密：返回 params=hex
fn eapi_params(url: &str, object: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(format!("nobody{}use{}md5forencrypt", url, object).as_bytes());
    // eapi 拼接串里的 md5 必须小写（Node crypto digest('hex') 是小写）
    let digest = hex_encode_lower(&hasher.finalize());
    let data = format!("{}-36cd479b6b5-{}-36cd479b6b5-{}", url, object, digest);
    hex_encode(&aes_ecb_encrypt(data.as_bytes(), EAPI_KEY))
}

fn eapi_decrypt(text: &str) -> Option<String> {
    let bytes = hex_decode(text);
    let plain = aes_ecb_decrypt(&bytes, EAPI_KEY)?;
    String::from_utf8(plain).ok()
}

fn make_device_cookie() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let nuid = format!("{:032x}", now.as_nanos());
    let ts = now.as_millis();
    format!(
        "_ntes_nuid={nuid}; _ntes_nnid={nuid},{ts}; WNMCID={}.{ts}.01.0; WEVNSM=1.0.0; os=pc; osver=Microsoft-Windows-10-Professional-build-19045-64bit; appver=3.1.17.204416; channel=netease",
        &nuid[..6]
    )
}

fn merge_cookie(base: &str, set_cookies: &[String]) -> String {
    let mut jar: HashMap<String, String> = HashMap::new();
    for pair in base.split(';') {
        if let Some((k, v)) = pair.trim().split_once('=') {
            jar.insert(k.to_string(), v.to_string());
        }
    }
    for raw in set_cookies {
        if let Some(pair) = raw.split(';').next() {
            if let Some((k, v)) = pair.trim().split_once('=') {
                jar.insert(k.to_string(), v.to_string());
            }
        }
    }
    jar.into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ")
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            _ => out.push(c),
        }
    }
    out
}

/// 从 JSON 里取字段值（字符串或数字，够用，不处理转义）
fn json_get(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let idx = json.find(&needle)? + needle.len();
    let rest = &json[idx..];
    let colon = rest.find(':')?;
    let rest = rest[colon + 1..].trim_start();
    if rest.starts_with('"') {
        let end = rest[1..].find('"')? + 1;
        Some(rest[1..end].to_string())
    } else {
        // 数字 / bool：取到逗号或 } 为止
        let end = rest
            .find(|c: char| c == ',' || c == '}' || c.is_whitespace())
            .unwrap_or(rest.len());
        Some(rest[..end].to_string())
    }
}

fn http() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::limited(5))
        .no_proxy()
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .build()
        .expect("http client")
}

/// 调 eapi，返回 (响应文本, set-cookie 列表)。
/// 用系统 curl.exe 而非 reqwest：已验证 reqwest 在这个环境对 eapi POST 返回空 body，
/// 而 curl 用完全相同的 params 能正常拿到 JSON（Windows 10+ 自带 curl）。
fn eapi_request(_client: &Client, url: &str, object: &str, cookie: &str) -> (String, Vec<String>) {
    let params = eapi_params(url, object);
    let full = format!("{}/eapi{}", NE, url);
    let header_file = std::env::temp_dir().join(format!("rl_h_{}.txt", std::process::id()));
    let mut cmd = std::process::Command::new("curl");
    cmd.arg("-s")
        .arg("-m").arg("15")
        .arg("-X").arg("POST")
        .arg(&full)
        .arg("-H").arg(format!("User-Agent: {}", UA))
        .arg("-H").arg("Referer: https://music.163.com/")
        .arg("-H").arg("Origin: https://music.163.com")
        .arg("-H").arg("Content-Type: application/x-www-form-urlencoded")
        .arg("-H").arg("X-Real-IP: 116.25.146.177")
        .arg("-H").arg("X-Forwarded-For: 116.25.146.177")
        .arg("-H").arg(format!("Cookie: {}", cookie))
        .arg("-D").arg(&header_file)
        .arg("--data-urlencode").arg(format!("params={}", params));
    let out = cmd.output();
    let body = match out {
        Ok(o) => String::from_utf8_lossy(&o.stdout).to_string(),
        Err(e) => return (format!("{{\"error\":\"{}\"}}", json_escape(&e.to_string())), vec![]),
    };
    // 从 header 文件读 set-cookie
    let mut cookies = Vec::new();
    if let Ok(h) = std::fs::read_to_string(&header_file) {
        for line in h.lines() {
            if line.to_ascii_lowercase().starts_with("set-cookie:") {
                if let Some(v) = line.split_once(':').map(|x| x.1.trim().to_string()) {
                    cookies.push(v);
                }
            }
        }
        let _ = std::fs::remove_file(&header_file);
    }
    let plain = if body.trim_start().starts_with('{') {
        body
    } else {
        eapi_decrypt(body.trim()).unwrap_or(body)
    };
    (plain, cookies)
}

/// 启动本地代理（独立线程）
pub fn start(port: u16, data_dir: std::path::PathBuf) {
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[ne_proxy] bind {port} failed: {e}");
            return;
        }
    };
    let state = Arc::new(State::default());
    let cookie_file = data_dir.join("netease_cookie.txt");
    if let Ok(c) = std::fs::read_to_string(&cookie_file) {
        *state.cookie.lock().unwrap() = c.trim().to_string();
    }
    eprintln!("[ne_proxy] listening http://127.0.0.1:{port}");
    for stream in listener.incoming() {
        if let Ok(s) = stream {
            let st = Arc::clone(&state);
            let cf = cookie_file.clone();
            std::thread::spawn(move || handle(s, st, cf));
        }
    }
}

struct Request {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
    body: String,
}

fn parse_request(raw: &str) -> Option<Request> {
    let mut lines = raw.split("\r\n");
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let mut headers = HashMap::new();
    let mut body = String::new();
    let mut in_body = false;
    for line in lines {
        if line.is_empty() && !in_body {
            in_body = true;
            continue;
        }
        if in_body {
            body.push_str(line);
        } else if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    let (path, query_str) = target.split_once('?').unwrap_or((&target, ""));
    let query: HashMap<String, String> = query_str
        .split('&')
        .filter(|s| !s.is_empty())
        .filter_map(|kv| {
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            Some((url_decode(k), url_decode(v)))
        })
        .collect();
    Some(Request { method, path: path.to_string(), query, headers, body })
}

fn url_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn handle(mut stream: TcpStream, state: Arc<State>, cookie_file: std::path::PathBuf) {
    let mut buf = [0u8; 16384];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return,
    };
    let raw = String::from_utf8_lossy(&buf[..n]).to_string();
    let req = match parse_request(&raw) {
        Some(r) => r,
        None => return respond(&mut stream, 400, "text/plain", "bad request"),
    };
    if !req.path.starts_with("/ne/") {
        return respond(&mut stream, 404, "text/plain", "not found");
    }
    let p = &req.path[3..];
    let client = http();

    match p {
        "/login/status" => {
            let cookie = state.cookie.lock().unwrap().clone();
            if !cookie.contains("MUSIC_U=") {
                return respond_json(&mut stream, "{\"loggedIn\":false,\"account\":null}");
            }
            let (body, _) = eapi_request(&client, "/api/w/nuser/account/get", "{}", &cookie);
            let uid = json_get(&body, "userId").unwrap_or_default();
            if uid.is_empty() {
                return respond_json(&mut stream, "{\"loggedIn\":false,\"account\":null}");
            }
            let vip = json_get(&body, "vipType").unwrap_or_default();
            let json = format!(
                "{{\"loggedIn\":true,\"account\":{{\"userId\":\"{}\",\"nickname\":\"{}\",\"avatar\":\"{}\",\"vipType\":{}}}}}",
                json_escape(&uid),
                json_escape(&json_get(&body, "nickname").unwrap_or_default()),
                json_escape(&json_get(&body, "avatarUrl").unwrap_or_default()),
                vip.parse::<u32>().unwrap_or(0)
            );
            return respond_json(&mut stream, &json);
        }
        "/login/qr" => {
            let device = make_device_cookie();
            let (_, sc) = eapi_request(&client, "/api/register/anonimous", "{}", &device);
            let device = merge_cookie(&device, &sc);
            let (body, _) = eapi_request(&client, "/api/login/qrcode/unikey", "{\"type\":3}", &device);
            let unikey = json_get(&body, "unikey").unwrap_or_default();
            if unikey.is_empty() {
                return respond_json(&mut stream, &format!("{{\"error\":\"unikey failed\"}}"));
            }
            state.sessions.lock().unwrap().insert(unikey.clone(), device);
            let json = format!(
                "{{\"unikey\":\"{}\",\"qrUrl\":\"https://music.163.com/login?codekey={}\"}}",
                json_escape(&unikey),
                json_escape(&unikey)
            );
            return respond_json(&mut stream, &json);
        }
        "/login/check" => {
            let key = req.query.get("key").cloned().unwrap_or_default();
            let device = match state.sessions.lock().unwrap().get(&key).cloned() {
                Some(c) => c,
                None => return respond_json(&mut stream, "{\"code\":800,\"message\":\"二维码已过期\"}"),
            };
            let obj = format!("{{\"key\":\"{}\",\"type\":3}}", json_escape(&key));
            let (body, sc) = eapi_request(&client, "/api/login/qrcode/client/login", &obj, &device);
            let code = json_get(&body, "code").unwrap_or_default();
            if code == "803" {
                let cookie = merge_cookie(&device, &sc);
                *state.cookie.lock().unwrap() = cookie.clone();
                let _ = std::fs::write(&cookie_file, &cookie);
                state.sessions.lock().unwrap().remove(&key);
                return respond_json(&mut stream, "{\"code\":803,\"message\":\"登录成功\"}");
            }
            let msg = match code.as_str() {
                "802" => "已扫码，请在手机确认",
                "8821" => "触发风控，请重试",
                _ => "等待扫码",
            };
            let json = format!("{{\"code\":{},\"message\":\"{}\",\"needPoll\":true}}", code, msg);
            return respond_json(&mut stream, &json);
        }
        "/login/logout" => {
            *state.cookie.lock().unwrap() = String::new();
            let _ = std::fs::remove_file(&cookie_file);
            return respond_json(&mut stream, "{\"ok\":true}");
        }
        "/login/playlists" => {
            let cookie = state.cookie.lock().unwrap().clone();
            if !cookie.contains("MUSIC_U=") {
                return respond_json(&mut stream, "{\"code\":401,\"message\":\"请先登录\"}");
            }
            let uid = req.query.get("uid").cloned().unwrap_or_else(|| "0".into());
            let url = format!("{}/api/user/playlist?uid={}&limit=100&offset=0", NE, uid);
            let body = client
                .get(&url)
                .header("User-Agent", UA)
                .header("Referer", "https://music.163.com/")
                .header("Cookie", &cookie)
                .send()
                .and_then(|r| r.text())
                .unwrap_or_default();
            return respond_json(&mut stream, &body);
        }
        _ => {}
    }

    // 通用透传：/api/* /resolve /cover /parse/audio 等，统一用 curl（与 eapi 一致，避开 reqwest POST 空 body 问题）
    let cookie = state.cookie.lock().unwrap().clone();
    // req.path 形如 /ne/api/...，透传给网易云时要去掉 /ne 前缀
    let ne_path = if req.path.starts_with("/ne") { &req.path[3..] } else { &req.path };
    let mut upstream = format!("https://music.163.com{}", ne_path);
    if !req.query.is_empty() {
        let qs = req
            .query
            .iter()
            .map(|(k, v)| format!("{}={}", percent_encode(k), percent_encode(v)))
            .collect::<Vec<_>>()
            .join("&");
        upstream.push('?');
        upstream.push_str(&qs);
    }
    // parse/audio：先走官方 high 音质接口，失败退回外链
    if p == "/parse/audio" {
        let id = req.query.get("id").cloned().unwrap_or_default();
        let enhance_body = format!(
            "ids={}&level=exhigh&encodeType=mp3",
            percent_encode(&format!("[{}]", id))
        );
        let mut c = std::process::Command::new("curl");
        c.arg("-s").arg("-m").arg("15").arg("-X").arg("POST")
            .arg(format!("{}/api/song/enhance/player/url/v1", NE))
            .arg("-H").arg(format!("User-Agent: {}", UA))
            .arg("-H").arg("Referer: https://music.163.com/")
            .arg("-H").arg("Content-Type: application/x-www-form-urlencoded")
            .arg("-H").arg(format!("Cookie: {}", cookie))
            .arg("--data").arg(&enhance_body);
        let jr = c.output().map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        // 从 JSON 里抠 url（简易：找 "url":"..."）
        let direct = json_get(&jr, "url").unwrap_or_default();
        upstream = if direct.starts_with("http") {
            direct.replace("https://", "http://") // 下面统一走 http，避免重复 https
        } else {
            format!("{}/song/media/outer/url?id={}.mp3", NE, id)
        };
    }
    let mut c = std::process::Command::new("curl");
    c.arg("-s").arg("-L").arg("-m").arg("60")
        .arg("-H").arg(format!("User-Agent: {}", UA))
        .arg("-H").arg("Referer: https://music.163.com/");
    if !cookie.is_empty() {
        c.arg("-H").arg(format!("Cookie: {}", cookie));
    }
    if let Some(range) = req.headers.get("range") {
        c.arg("-H").arg(format!("Range: {}", range));
    }
    if req.method == "POST" && !req.body.is_empty() {
        c.arg("-X").arg("POST")
            .arg("-H").arg("Content-Type: application/x-www-form-urlencoded")
            .arg("--data").arg(&req.body);
    }
    c.arg(&upstream);
    match c.output() {
        Ok(o) => {
            let body = o.stdout;
            // 用 curl -w 拿状态码另一次请求太重，用 body 是否为空粗判
            let status = if body.is_empty() { 502 } else { 200 };
            let ct = if p == "/parse/audio" || body.starts_with(b"ID3") {
                "audio/mpeg"
            } else {
                "application/json; charset=utf-8"
            };
            respond_bytes(&mut stream, status, ct, &body);
        }
        Err(e) => respond(&mut stream, 502, "text/plain", &format!("proxy error: {e}")),
    }
}

fn percent_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn respond(stream: &mut TcpStream, code: u16, ct: &str, body: &str) {
    respond_bytes(stream, code, ct, body.as_bytes());
}

fn respond_json(stream: &mut TcpStream, body: &str) {
    respond_bytes(stream, 200, "application/json; charset=utf-8", body.as_bytes());
}

fn respond_bytes(stream: &mut TcpStream, code: u16, ct: &str, body: &[u8]) {
    let reason = match code {
        200 => "OK",
        206 => "Partial Content",
        400 => "Bad Request",
        404 => "Not Found",
        502 => "Bad Gateway",
        _ => "OK",
    };
    let header = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eapi_params_matches_node() {
        // 与 server/netease_auth.mjs 用相同输入，验证加密结果一致
        let url = "/api/login/qrcode/unikey";
        let obj = "{\"type\":3}";
        let params = eapi_params(url, obj);
        // Node 版会算 md5("nobody/api/login/qrcode/unikeyuse{\"type\":3}md5forencrypt")
        let expect_digest = {
            let mut h = Md5::new();
            h.update(format!("nobody{}use{}md5forencrypt", url, obj).as_bytes());
            hex_encode_lower(&h.finalize())
        };
        // 解密回来验证明文拼接正确
        let raw = aes_ecb_decrypt(&hex_decode(&params), EAPI_KEY).unwrap();
        let text = String::from_utf8(raw).unwrap();
        assert!(text.contains(url), "含 url: {text}");
        assert!(text.contains(obj), "含 json: {text}");
        assert!(text.contains(&expect_digest), "含 md5: {text}");
    }

    #[test]
    fn proxy_http_endpoints() {
        // 起代理线程，用 curl 实测 login/status 与 login/qr 端点
        use std::net::TcpStream;
        let port = 17824u16;
        let dir = std::env::temp_dir().join("rl_proxy_test");
        let _ = std::fs::create_dir_all(&dir);
        let dir_for_thread = dir.clone();
        std::thread::spawn(move || start(port, dir_for_thread));
        std::thread::sleep(Duration::from_millis(500));
        for path in ["/ne/login/status"] {
            let out = std::process::Command::new("curl")
                .arg("-s").arg("-m").arg("10")
                .arg(format!("http://127.0.0.1:{port}{path}"))
                .output().unwrap();
            let body = String::from_utf8_lossy(&out.stdout).to_string();
            eprintln!("GET {path} => {body}");
            assert!(body.contains("loggedIn"), "端点应返回登录状态: {body}");
        }
        // 写入一个已登录 cookie，验证 status 能识别账号
        let src = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join(".netease-cookie");
        if let Ok(ck) = std::fs::read_to_string(&src) {
            let _ = std::fs::write(dir.join("netease_cookie.txt"), ck);
        }
        let out = std::process::Command::new("curl")
            .arg("-s").arg("-m").arg("20")
            .arg(format!("http://127.0.0.1:{port}/ne/login/qr"))
            .output().unwrap();
        let body = String::from_utf8_lossy(&out.stdout).to_string();
        eprintln!("GET /ne/login/qr => {}", &body[..body.len().min(200)]);
        assert!(body.contains("unikey"), "二维码端点应返回 unikey: {body}");
        // 重新起一个带 cookie 的代理，验证 status 识别登录态（上面的 status 在写 cookie 前已调用）
        let port2 = 17825u16;
        let dir2 = std::env::temp_dir().join("rl_proxy_test2");
        let _ = std::fs::create_dir_all(&dir2);
        let src = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join(".netease-cookie");
        if let Ok(ck) = std::fs::read_to_string(&src) {
            let _ = std::fs::write(dir2.join("netease_cookie.txt"), ck);
        }
        std::thread::spawn(move || start(port2, dir2));
        std::thread::sleep(Duration::from_millis(400));
        let out2 = std::process::Command::new("curl")
            .arg("-s").arg("-m").arg("20")
            .arg(format!("http://127.0.0.1:{port2}/ne/login/status"))
            .output().unwrap();
        let body2 = String::from_utf8_lossy(&out2.stdout).to_string();
        eprintln!("STATUS WITH COOKIE => {}", &body2[..body2.len().min(200)]);
        assert!(body2.contains("\"loggedIn\":true"), "应识别持久化登录态: {body2}");
        // 确认端口在监听
        assert!(TcpStream::connect(("127.0.0.1", port)).is_ok());
    }

    #[test]
    fn eapi_live_unikey() {
        // 真实调网易云拿 unikey，验证 eapi 加密 + 请求头 + 响应解密全链路
        let client = http();
        let device = make_device_cookie();
        let (body, _) = eapi_request(&client, "/api/login/qrcode/unikey", "{\"type\":3}", &device);
        assert!(body.contains("\"code\":200") || body.contains("\"unikey\""), "unikey 响应: {body}");
    }

    #[test]
    fn aes_roundtrip() {
        let data = b"hello netease eapi 1234567890";
        let enc = aes_ecb_encrypt(data, EAPI_KEY);
        let dec = aes_ecb_decrypt(&enc, EAPI_KEY).unwrap();
        assert_eq!(&dec, data);
    }
}

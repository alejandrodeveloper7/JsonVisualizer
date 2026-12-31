// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};

/// The only address `open_url` accepts.
const REPO: &str = "https://github.com/alejandrodeveloper7/JsonVisualizer";

/// Reads a file and returns its raw bytes (sent to the UI as an ArrayBuffer).
#[tauri::command]
fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(&path).map(Response::new).map_err(|e| e.to_string())
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Writes the raw request body to `path` (header). The first save of a session
/// keeps a copy of the original as `<name>.bak`. The write goes to a temporary
/// file first and is then moved into place, so a crash never leaves half a file.
#[tauri::command]
fn write_file(request: Request) -> Result<Option<String>, String> {
    let data = match request.body() {
        InvokeBody::Raw(d) => d,
        _ => return Err("expected raw body".into()),
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(percent_decode);
    let path = PathBuf::from(header("path").ok_or("missing path")?);
    let backup = header("backup").as_deref() == Some("1");
    let name = path
        .file_name()
        .ok_or("invalid path")?
        .to_string_lossy()
        .into_owned();

    let mut bak_path = None;
    if backup && path.exists() {
        let bak = path.with_file_name(format!("{name}.bak"));
        std::fs::copy(&path, &bak).map_err(|e| format!("backup: {e}"))?;
        bak_path = Some(bak.display().to_string());
    }
    let tmp = path.with_file_name(format!(".{name}.jv-tmp"));
    std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        // fall back to a direct write (e.g. some network drives refuse rename-over)
        std::fs::write(&path, data).map_err(|e2| format!("{e} / {e2}"))?;
    }
    Ok(bak_path)
}

/// File passed on the command line ("Open with…" / drag onto the .exe).
#[tauri::command]
fn startup_file() -> Option<String> {
    std::env::args().skip(1).find(|a| !a.starts_with('-'))
}

/// Open a page of the repository of this app in the browser. Nothing else can be opened.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let page = url.strip_prefix(REPO).ok_or("address not allowed")?;
    if !page.starts_with('/') || !page.bytes().all(|c| c.is_ascii_alphanumeric() || b"/-_.".contains(&c)) || page.contains("..") { return Err("address not allowed".into()); }
    open_in_browser(&url)
}

#[cfg(windows)]
fn open_in_browser(url: &str) -> Result<(), String> {
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(hwnd: *mut std::ffi::c_void, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(url));
    // SAFETY: both strings end in 0 and live until the call returns; the other pointers may be null.
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), 1) };
    if r > 32 { Ok(()) } else { Err(format!("ShellExecute: {r}")) }
}
#[cfg(not(windows))]
fn open_in_browser(_: &str) -> Result<(), String> { Err("only on Windows".into()) }

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_file, write_file, startup_file, open_url])
        .run(tauri::generate_context!())
        .expect("error while running Json Visualizer");
}

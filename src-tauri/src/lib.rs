use futures_util::StreamExt;
use scraper::{Html, Selector};
use serde::Serialize;
use std::net::{IpAddr, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use url::{Host, Url};
#[cfg(windows)]
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

static TOAST_ID: AtomicU64 = AtomicU64::new(1);
static CAPTURE_ENABLED: AtomicBool = AtomicBool::new(true);
static MAIN_WINDOW_BOUNDS: Mutex<Option<(PhysicalPosition<i32>, PhysicalSize<u32>)>> =
    Mutex::new(None);
const MAX_HTML_BYTES: usize = 1_500_000;

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn GetClipboardSequenceNumber() -> u32;
    fn OpenClipboard(owner: *mut std::ffi::c_void) -> i32;
    fn CloseClipboard() -> i32;
    fn RegisterClipboardFormatW(format: *const u16) -> u32;
    fn IsClipboardFormatAvailable(format: u32) -> i32;
    fn GetClipboardData(format: u32) -> *mut std::ffi::c_void;
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GlobalLock(memory: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    fn GlobalUnlock(memory: *mut std::ffi::c_void) -> i32;
    fn GlobalSize(memory: *mut std::ffi::c_void) -> usize;
}

#[cfg(windows)]
fn clipboard_sequence_number() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

fn single_link_from_html(html: &str) -> Option<String> {
    let document = Html::parse_document(html);
    let selector = Selector::parse("a[href]").expect("valid anchor selector");
    let mut links = Vec::new();

    for href in document
        .select(&selector)
        .filter_map(|element| element.value().attr("href"))
    {
        let Ok(url) = Url::parse(href.trim()) else {
            continue;
        };
        if matches!(url.scheme(), "http" | "https")
            && !links.iter().any(|link| link == url.as_str())
        {
            links.push(url.to_string());
        }
    }

    (links.len() == 1).then(|| links.remove(0))
}

#[cfg(windows)]
fn read_clipboard_html_link() -> Option<String> {
    let format_name: Vec<u16> = "HTML Format\0".encode_utf16().collect();
    unsafe {
        let format = RegisterClipboardFormatW(format_name.as_ptr());
        if format == 0 || IsClipboardFormatAvailable(format) == 0 {
            return None;
        }
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return None;
        }

        let memory = GetClipboardData(format);
        if memory.is_null() {
            CloseClipboard();
            return None;
        }
        let pointer = GlobalLock(memory);
        let size = GlobalSize(memory);
        if pointer.is_null() {
            CloseClipboard();
            return None;
        }
        if size == 0 {
            GlobalUnlock(memory);
            CloseClipboard();
            return None;
        }

        let bytes = std::slice::from_raw_parts(pointer.cast::<u8>(), size);
        let length = bytes
            .iter()
            .position(|byte| *byte == 0)
            .unwrap_or(bytes.len());
        let html = String::from_utf8_lossy(&bytes[..length]);
        let link = single_link_from_html(&html);
        GlobalUnlock(memory);
        CloseClipboard();
        link
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkMetadata {
    title: Option<String>,
    favicon_url: Option<String>,
    thumbnail_url: Option<String>,
    content_type: Option<String>,
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let octets = ip.octets();
            ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
                || ip.is_multicast()
                || (octets[0] == 100 && (64..=127).contains(&octets[1]))
                || (octets[0] == 198 && (octets[1] == 18 || octets[1] == 19))
                || octets[0] >= 240
        }
        IpAddr::V6(ip) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.is_multicast()
        }
    }
}

async fn validate_remote_url(url: &Url) -> Result<(), String> {
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Only web URLs can be enriched".into());
    }

    if matches!(url.host(), Some(Host::Ipv4(ip)) if is_blocked_ip(IpAddr::V4(ip)))
        || matches!(url.host(), Some(Host::Ipv6(ip)) if is_blocked_ip(IpAddr::V6(ip)))
    {
        return Err("Local and private URLs cannot be enriched".into());
    }

    let hostname = url
        .host_str()
        .ok_or_else(|| "URL does not contain a hostname".to_string())?
        .trim_end_matches('.')
        .to_lowercase();
    if hostname == "localhost" || hostname.ends_with(".localhost") || hostname.ends_with(".local") {
        return Err("Local and private URLs cannot be enriched".into());
    }

    let port = url.port_or_known_default().unwrap_or(443);
    let lookup_hostname = hostname.clone();
    let addresses = tauri::async_runtime::spawn_blocking(move || {
        (lookup_hostname.as_str(), port)
            .to_socket_addrs()
            .map(|addresses| addresses.collect::<Vec<_>>())
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())?;

    if addresses.is_empty() || addresses.iter().any(|address| is_blocked_ip(address.ip())) {
        return Err("Local and private URLs cannot be enriched".into());
    }
    Ok(())
}

fn clean_text(value: &str) -> Option<String> {
    let normalized = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        None
    } else {
        Some(normalized.chars().take(300).collect())
    }
}

fn resolve_web_url(base_url: &Url, value: &str) -> Option<String> {
    let resolved = base_url.join(value.trim()).ok()?;
    matches!(resolved.scheme(), "http" | "https").then(|| resolved.to_string())
}

fn metadata_from_html(html: &str, base_url: &Url) -> LinkMetadata {
    let document = Html::parse_document(html);
    let base_selector = Selector::parse("base[href]").expect("valid base selector");
    let meta_selector = Selector::parse("meta").expect("valid meta selector");
    let link_selector = Selector::parse("link[href]").expect("valid link selector");
    let title_selector = Selector::parse("title").expect("valid title selector");
    let mut og_title = None;
    let mut twitter_title = None;
    let mut thumbnail_url = None;
    let mut content_type = None;
    let document_base_url = document
        .select(&base_selector)
        .next()
        .and_then(|element| element.value().attr("href"))
        .and_then(|href| base_url.join(href).ok())
        .filter(|url| matches!(url.scheme(), "http" | "https"))
        .unwrap_or_else(|| base_url.clone());

    for element in document.select(&meta_selector) {
        let value = element.value();
        let key = value
            .attr("property")
            .or_else(|| value.attr("name"))
            .unwrap_or_default()
            .to_lowercase();
        let content = value.attr("content").unwrap_or_default();
        match key.as_str() {
            "og:title" => og_title = clean_text(content),
            "twitter:title" if twitter_title.is_none() => twitter_title = clean_text(content),
            "og:image" | "twitter:image" | "twitter:image:src" if thumbnail_url.is_none() => {
                thumbnail_url = resolve_web_url(&document_base_url, content)
            }
            "og:type" => {
                let value = content.to_lowercase();
                if value.contains("article") {
                    content_type = Some("Article".into());
                } else if value.contains("video") {
                    content_type = Some("Video".into());
                }
            }
            _ => {}
        }
    }

    let title = og_title.or(twitter_title).or_else(|| {
        document
            .select(&title_selector)
            .next()
            .and_then(|element| clean_text(&element.text().collect::<String>()))
    });

    let favicon_url = document.select(&link_selector).find_map(|element| {
        let value = element.value();
        let rel = value.attr("rel")?.to_lowercase();
        rel.split_whitespace()
            .any(|token| token == "icon" || token == "shortcut" || token == "apple-touch-icon")
            .then(|| value.attr("href"))
            .flatten()
            .and_then(|href| resolve_web_url(&document_base_url, href))
    });

    LinkMetadata {
        title,
        favicon_url,
        thumbnail_url,
        content_type,
    }
}

#[tauri::command]
async fn fetch_link_metadata(url: String) -> Result<LinkMetadata, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Cofre/0.1 (+desktop metadata preview)")
        .build()
        .map_err(|error| error.to_string())?;
    let mut current_url = Url::parse(&url).map_err(|error| error.to_string())?;

    for _ in 0..=5 {
        validate_remote_url(&current_url).await?;
        let response = client
            .get(current_url.clone())
            .send()
            .await
            .map_err(|error| error.to_string())?;

        if response.status().is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| "Redirect does not contain a valid location".to_string())?;
            current_url = current_url
                .join(location)
                .map_err(|error| error.to_string())?;
            continue;
        }

        if !response.status().is_success() {
            return Err(format!("Website returned {}", response.status()));
        }
        let is_html = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_none_or(|value| {
                value.contains("text/html") || value.contains("application/xhtml+xml")
            });
        if !is_html {
            return Err("URL does not point to an HTML page".into());
        }

        let mut body = Vec::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|error| error.to_string())?;
            if body.len() + chunk.len() > MAX_HTML_BYTES {
                return Err("Page metadata exceeds the download limit".into());
            }
            body.extend_from_slice(&chunk);
        }
        return Ok(metadata_from_html(
            &String::from_utf8_lossy(&body),
            &current_url,
        ));
    }

    Err("Website redirected too many times".into())
}

#[tauri::command]
fn set_capture_enabled(enabled: bool) {
    CAPTURE_ENABLED.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn capture_enabled() -> bool {
    CAPTURE_ENABLED.load(Ordering::Relaxed)
}

#[tauri::command]
fn current_executable() -> Result<String, String> {
    std::env::current_exe()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|error| error.to_string())
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
async fn show_capture_toast(
    app: AppHandle,
    title: String,
    source: String,
    status: String,
    hostname: String,
    favicon_url: Option<String>,
    theme: String,
    motion: String,
) -> Result<(), String> {
    for (label, existing_window) in app.webview_windows() {
        if label.starts_with("capture-toast-") {
            let _ = existing_window.close();
        }
    }

    let id = TOAST_ID.fetch_add(1, Ordering::Relaxed);
    let label = format!("capture-toast-{id}");
    let url = format!(
        "index.html?view=capture&title={}&source={}&status={}&hostname={}&faviconUrl={}&theme={}&motion={}",
        urlencoding::encode(&title),
        urlencoding::encode(&source),
        urlencoding::encode(&status),
        urlencoding::encode(&hostname),
        urlencoding::encode(favicon_url.as_deref().unwrap_or_default()),
        urlencoding::encode(&theme),
        urlencoding::encode(&motion),
    );

    let window = WebviewWindowBuilder::new(&app, label, WebviewUrl::App(url.into()))
        .title("Saved to Cofre")
        .inner_size(408.0, 92.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .build()
        .map_err(|error| error.to_string())?;

    if let Ok(Some(monitor)) = window.current_monitor() {
        let work_area = monitor.work_area();
        let x = work_area.position.x + work_area.size.width as i32 - 424;
        let y = work_area.position.y + work_area.size.height as i32 - 108;
        window
            .set_position(PhysicalPosition::new(x, y))
            .map_err(|error| error.to_string())?;
    }

    Ok(())
}

#[tauri::command]
fn focus_main_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn main_window_action(app: AppHandle, action: String) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Cofre main window is unavailable".to_string())?;

    match action.as_str() {
        "minimize" => window.minimize(),
        "toggleMaximize" => {
            let mut saved_bounds = MAIN_WINDOW_BOUNDS
                .lock()
                .map_err(|_| "Cofre window state is unavailable".to_string())?;
            if let Some((position, size)) = saved_bounds.take() {
                window.set_size(size).map_err(|error| error.to_string())?;
                window
                    .set_position(position)
                    .map_err(|error| error.to_string())?;
            } else {
                let position = window.outer_position().map_err(|error| error.to_string())?;
                let size = window.outer_size().map_err(|error| error.to_string())?;
                let monitor = window
                    .current_monitor()
                    .map_err(|error| error.to_string())?
                    .ok_or_else(|| "Cofre could not determine the current monitor".to_string())?;
                let work_area = monitor.work_area();
                window
                    .set_position(work_area.position)
                    .map_err(|error| error.to_string())?;
                window
                    .set_size(work_area.size)
                    .map_err(|error| error.to_string())?;
                *saved_bounds = Some((position, size));
            }
            return Ok(());
        }
        "hide" => window.hide(),
        _ => return Err(format!("Unknown window action: {action}")),
    }
    .map_err(|error| error.to_string())
}

#[cfg(windows)]
fn windows_autostart_needs_repair() -> bool {
    let Ok(executable) = std::env::current_exe() else {
        return false;
    };
    let Ok(run_key) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run")
    else {
        return false;
    };
    let Ok(registered): Result<String, _> = run_key.get_value("Cofre") else {
        return false;
    };

    !registered
        .to_lowercase()
        .contains(&executable.to_string_lossy().to_lowercase())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(|app| {
            #[cfg(windows)]
            if windows_autostart_needs_repair() {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.autolaunch().enable();
            }

            let clipboard_app = app.handle().clone();
            std::thread::spawn(move || {
                let mut previous_text = clipboard_app.clipboard().read_text().unwrap_or_default();
                #[cfg(windows)]
                let mut previous_sequence = clipboard_sequence_number();

                loop {
                    std::thread::sleep(Duration::from_millis(400));

                    #[cfg(windows)]
                    {
                        let sequence = clipboard_sequence_number();
                        if sequence == previous_sequence {
                            continue;
                        }
                        let clipboard_value = read_clipboard_html_link()
                            .or_else(|| clipboard_app.clipboard().read_text().ok());
                        if let Some(text) = clipboard_value {
                            previous_sequence = sequence;
                            previous_text.clone_from(&text);
                            if CAPTURE_ENABLED.load(Ordering::Relaxed) {
                                let _ = clipboard_app.emit("clipboard-text-changed", text);
                            }
                        }
                    }

                    #[cfg(not(windows))]
                    if let Ok(text) = clipboard_app.clipboard().read_text() {
                        if text != previous_text {
                            previous_text.clone_from(&text);
                            if CAPTURE_ENABLED.load(Ordering::Relaxed) {
                                let _ = clipboard_app.emit("clipboard-text-changed", text);
                            }
                        }
                    }
                }
            });

            let show_item = MenuItemBuilder::with_id("show", "Show Cofre").build(app)?;
            let capture_item =
                MenuItemBuilder::with_id("toggle-capture", "Pause / Resume Capture").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
            let menu = MenuBuilder::new(app)
                .items(&[&show_item, &capture_item, &quit_item])
                .build()?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().expect("application icon").clone())
                .tooltip("Cofre")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "toggle-capture" => {
                        let enabled = !CAPTURE_ENABLED.fetch_xor(true, Ordering::Relaxed);
                        let _ = app.emit("capture-state-changed", enabled);
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            if std::env::args().any(|argument| argument == "--hidden") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            show_capture_toast,
            fetch_link_metadata,
            set_capture_enabled,
            capture_enabled,
            current_executable,
            focus_main_window,
            main_window_action
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cofre");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_declared_page_metadata_and_resolves_relative_urls() {
        let html = r#"
            <html><head>
              <title>Fallback title</title>
              <meta property="og:title" content="  A useful page  ">
              <meta property="og:type" content="article">
              <meta property="og:image" content="/images/preview.jpg">
              <link rel="icon" href="assets/icon.png">
            </head></html>
        "#;
        let base_url = Url::parse("https://example.com/articles/one").unwrap();
        let metadata = metadata_from_html(html, &base_url);

        assert_eq!(metadata.title.as_deref(), Some("A useful page"));
        assert_eq!(metadata.content_type.as_deref(), Some("Article"));
        assert_eq!(
            metadata.favicon_url.as_deref(),
            Some("https://example.com/articles/assets/icon.png")
        );
        assert_eq!(
            metadata.thumbnail_url.as_deref(),
            Some("https://example.com/images/preview.jpg")
        );
    }

    #[test]
    fn identifies_private_ip_addresses() {
        assert!(is_blocked_ip("127.0.0.1".parse().unwrap()));
        assert!(is_blocked_ip("192.168.1.10".parse().unwrap()));
        assert!(is_blocked_ip("100.64.0.1".parse().unwrap()));
        assert!(is_blocked_ip("::1".parse().unwrap()));
        assert!(!is_blocked_ip("8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn extracts_one_unique_web_link_from_clipboard_html() {
        let html = r#"<p>Open <a href="https://example.com/docs">the docs</a>.</p>"#;
        assert_eq!(
            single_link_from_html(html).as_deref(),
            Some("https://example.com/docs")
        );

        let repeated =
            r#"<a href="https://example.com">one</a><a href="https://example.com">two</a>"#;
        assert_eq!(
            single_link_from_html(repeated).as_deref(),
            Some("https://example.com/")
        );
    }

    #[test]
    fn ignores_ambiguous_clipboard_html() {
        let html = r#"<a href="https://one.example">one</a><a href="https://two.example">two</a>"#;
        assert_eq!(single_link_from_html(html), None);
        assert_eq!(
            single_link_from_html(r#"<a href="/relative">text</a>"#),
            None
        );
    }
}

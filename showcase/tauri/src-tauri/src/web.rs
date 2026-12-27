// The browser in the dashboard (dashboard/browser.js draws its tabs). Each open tab is a real web page in a window of its
// own that lives inside the dashboard's, over the space the page leaves for it. Pages keep their own data folder, apart
// from Jarvis'. A web page can't reach anything of his: Tauri refuses every command from an outside address, and only the
// dashboard may call `web` below. Nothing here reads a page, except `read` when the user asks about the one in front.
use serde_json::{json, Value};
use tauri::{AppHandle, Url, WebviewWindow};

/// What a tab may show: the web, and nothing of this PC's or of Jarvis' own pages.
pub fn allowed(url: &Url) -> bool {
    match url.scheme() {
        "https" | "http" => url.host_str().is_some_and(|h| {
            let h = h.trim_end_matches('.').to_ascii_lowercase();
            !h.is_empty() && !h.ends_with(".localhost")
        }),
        // Pages use these for frames and for things they make themselves.
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        "blob" | "data" => true,
        // The ad blocker's own warning, in place of a page known to be harmful.
        "chrome-extension" => url.path() == "/strictblock.html",
        _ => false,
    }
}

/// A tab's name comes from the dashboard page: letters and digits only.
fn tab_id(v: &Value) -> Option<String> {
    v.as_str().filter(|s| (1..=16).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())).map(str::to_owned)
}

/// Runs off the main thread: making a web view on it would wait for itself.
#[tauri::command(async)]
pub fn web(app: AppHandle, window: WebviewWindow, m: Value) -> Result<Value, String> {
    if window.label() != crate::DASH_LABEL {
        return Err("not from here".into());
    }
    run(&app, &m)
}

/// The words of the page in front, for a question about it.
pub fn read(app: &AppHandle) {
    #[cfg(windows)]
    if win::read(app) {
        return;
    }
    crate::to_sidecar(app, &json!({ "type": "web_page", "page": null }));
}

#[cfg(not(windows))]
fn run(_: &AppHandle, m: &Value) -> Result<Value, String> {
    let _ = tab_id(&m["id"]);
    Err("The browser needs Windows.".into())
}
#[cfg(not(windows))]
pub fn close_all(_: &AppHandle) {}
#[cfg(not(windows))]
pub fn check(_: &AppHandle) {}

#[cfg(windows)]
use win::run;
#[cfg(windows)]
pub use win::{check, close_all};

#[cfg(windows)]
mod win {
    use super::{allowed, tab_id};
    use serde_json::{json, Value};
    use std::collections::HashMap;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
    use tauri::{AppHandle, Manager, Url, Webview, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{
        take_pwstr, AcceleratorKeyPressedEventHandler, ContainsFullScreenElementChangedEventHandler, FaviconChangedEventHandler, HistoryChangedEventHandler,
        ClearBrowsingDataCompletedHandler, GetCookiesCompletedHandler, NavigationCompletedEventHandler, ProfileAddBrowserExtensionCompletedHandler, IsDocumentPlayingAudioChangedEventHandler, ProcessFailedEventHandler, SourceChangedEventHandler,
    };
    use windows_core::{Interface, BOOL, PWSTR};

    const PRE: &str = "web-";
    /// The tab in front, if the Browser tab is showing one.
    static FRONT: Mutex<Option<String>> = Mutex::new(None);
    static DOWNLOADS: Mutex<Option<HashMap<u64, PathBuf>>> = Mutex::new(None);
    static NEXT: AtomicU64 = AtomicU64::new(1);
    const WORDS: &str = "(() => { const s = String(getSelection() || '').trim(); const m = document.querySelector('article, main, [role=main]'); const a = m ? m.innerText : ''; const t = a.length > 600 ? a : document.body ? document.body.innerText : ''; return { picked: s.slice(0, 4000), text: t.slice(0, 40000) }; })()";

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(hwnd: isize, after: isize, x: i32, y: i32, w: i32, h: i32, flags: u32) -> i32;
        fn GetKeyState(key: i32) -> i16;
    }
    const NO_ACTIVATE: u32 = 0x0010;
    const SHOW: u32 = 0x0040;
    const HIDE: u32 = 0x0080;
    const KEEP_SIZE: u32 = 0x0001;
    const KEEP_PLACE: u32 = 0x0002;

    fn tell(app: &AppHandle, m: Value) {
        crate::to_dash(app, &m);
    }
    fn say(app: &AppHandle, id: &str, ev: &str, v: Value) {
        tell(app, json!({ "kind": "web", "id": id, "ev": ev, "v": v }));
    }
    fn page(app: &AppHandle, id: &str) -> Option<WebviewWindow> {
        app.get_webview_window(&format!("{PRE}{id}"))
    }
    fn pages(app: &AppHandle) -> Vec<WebviewWindow> {
        app.webview_windows().into_iter().filter(|(l, _)| l.starts_with(PRE)).map(|(_, w)| w).collect()
    }
    fn words(f: impl FnOnce(*mut PWSTR) -> windows_core::Result<()>) -> String {
        let mut p = PWSTR::null();
        match f(&mut p) {
            Ok(()) if !p.is_null() => take_pwstr(p),
            _ => String::new(),
        }
    }

    /// In the dashboard's own pixels, straight from its layout. Shown on top of it, or put away without closing.
    fn place(w: &WebviewWindow, at: Option<[i32; 4]>, show: bool) {
        let Ok(h) = w.hwnd() else { return };
        let [x, y, cw, ch] = at.unwrap_or_default();
        let still = if at.is_some() { 0 } else { KEEP_SIZE | KEEP_PLACE };
        let h = h.0 as isize;
        // Window calls belong to the thread that made the window.
        let _ = w.run_on_main_thread(move || unsafe {
            SetWindowPos(h, 0, x, y, cw, ch, NO_ACTIVATE | still | if show { SHOW } else { HIDE });
        });
    }
    fn at(m: &Value) -> Option<[i32; 4]> {
        let v: Vec<i32> = m["at"].as_array()?.iter().filter_map(Value::as_f64).map(|n| n.round().clamp(-20_000.0, 20_000.0) as i32).collect();
        <[i32; 4]>::try_from(v).ok().filter(|a| a[2] > 0 && a[3] > 0)
    }

    pub fn run(app: &AppHandle, m: &Value) -> Result<Value, String> {
        let what = m["do"].as_str().unwrap_or("");
        match what {
            "hide" => {
                *FRONT.lock().unwrap() = None;
                pages(app).iter().for_each(|w| place(w, None, false));
                return Ok(Value::Null);
            }
            "live" => return Ok(json!(pages(app).iter().map(|w| w.label()[PRE.len()..].to_owned()).collect::<Vec<_>>())),
            "folder" => {
                let path = DOWNLOADS.lock().unwrap().as_ref().and_then(|d| d.get(&m["n"].as_u64().unwrap_or(0)).cloned());
                // Shows the file in its folder. It's never run from here.
                if let Some(p) = path.filter(|p| p.exists()) {
                    let _ = std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", p.display())).spawn();
                }
                return Ok(Value::Null);
            }
            "shield" => return shield(app, m["on"].as_bool() != Some(false), m["off"].as_array().map(|l| l.iter().filter_map(Value::as_str).collect()).unwrap_or_default()),
            "forget" => return forget(app, m["what"].as_str() == Some("passwords")),
            _ => {}
        }
        let id = tab_id(&m["id"]).ok_or("no such tab")?;
        if what == "open" {
            let url = m["url"].as_str().and_then(|u| Url::parse(u).ok()).filter(allowed).ok_or("That isn’t a web address.")?;
            return match page(app, &id) {
                Some(w) => w.navigate(url).map_err(|e| e.to_string()),
                None => make(app, &id, url),
            }
            .map(|()| Value::Null);
        }
        let Some(w) = page(app, &id) else { return Ok(json!(false)) };
        match what {
            "show" => {
                *FRONT.lock().unwrap() = Some(id.clone());
                let spot = at(m);
                place(&w, spot, spot.is_some());
                pages(app).iter().filter(|o| o.label() != w.label()).for_each(|o| place(o, None, false));
            }
            "close" => {
                let mut f = FRONT.lock().unwrap();
                if f.as_deref() == Some(id.as_str()) {
                    *f = None;
                }
                drop(f);
                w.close().map_err(|e| e.to_string())?;
            }
            "focus" => {
                let v: &Webview<Wry> = w.as_ref();
                let _ = v.set_focus();
            }
            "back" | "forward" | "reload" | "stop" | "mute" | "unmute" => {
                let what = what.to_owned();
                w.with_webview(move |v| unsafe {
                    let Ok(c) = v.controller().CoreWebView2() else { return };
                    let _ = match what.as_str() {
                        "back" => c.GoBack(),
                        "forward" => c.GoForward(),
                        "reload" => c.Reload(),
                        "stop" => c.Stop(),
                        _ => c.cast::<ICoreWebView2_8>().and_then(|c| c.SetIsMuted(what == "mute")),
                    };
                })
                .map_err(|e| e.to_string())?;
            }
            _ => return Err("not a thing I do".into()),
        }
        Ok(json!(true))
    }

    /// The ad blocker: uBlock Origin Lite, unmodified, put into the browser's own profile (fetch-ublock.sh). It has no button
    /// of its own in here, so what the user picks is set the way its settings page would: in a page of its own nobody sees,
    /// closed again right after. Waits for it only when something changed, so a page opens at once the rest of the time.
    fn shield(app: &AppHandle, on: bool, off: Vec<&str>) -> Result<Value, String> {
        let off: Vec<&str> = off.into_iter().filter(|h| h.len() < 254 && h.contains(['.', ':']) && h.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:[]".contains(&b))).take(300).collect();
        let dir = app.path().resource_dir().map_err(|e| e.to_string())?.join("ublock");
        let Ok(about) = std::fs::read_to_string(dir.join("manifest.json")) else { return Ok(json!("missing")) };
        let version = serde_json::from_str::<Value>(&about).ok().and_then(|v| v["version"].as_str().map(str::to_owned)).unwrap_or_default();
        let want = json!({ "version": version, "on": on, "off": off }).to_string();
        let note = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("browser-shield.json");
        if std::fs::read_to_string(&note).is_ok_and(|had| had == want) {
            return Ok(json!("same"));
        }
        let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
        let w = hidden(app, "shield", {
            let tx = tx.clone();
            move |title| {
                if let Some(r) = title.strip_prefix("done ") {
                    let _ = tx.send(Ok(r.to_owned()));
                }
            }
        })?;
        // Windows shows long paths with a prefix that the browser part doesn't take.
        let dir = dir.display().to_string().trim_start_matches(r"\\?\").to_owned();
        let _ = w.with_webview(move |v| {
            let fail = tx.clone();
            let r = (|| unsafe {
                let core = v.controller().CoreWebView2()?;
                let profile = core.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile7>()?;
                profile.AddBrowserExtension(
                    &windows_core::HSTRING::from(dir),
                    &ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |r, x| {
                        match (r, x) {
                            (Ok(()), Some(x)) => {
                                let id = words(|p| x.Id(p));
                                core.Navigate(&windows_core::HSTRING::from(format!("chrome-extension://{id}/dashboard.html")))?;
                            }
                            (r, _) => {
                                let _ = tx.send(Err(format!("{r:?}")));
                            }
                        }
                        Ok(())
                    })),
                )
            })();
            if let Err(e) = r {
                let _ = fail.send(Err(e.to_string()));
            }
        });
        let ask = APPLY.replace("$ON", if on { "true" } else { "false" }).replace("$OFF", &json!(off).to_string());
        let until = std::time::Instant::now() + std::time::Duration::from_secs(12);
        // Asked again until it answers: its page and the part that listens start in their own time.
        let answer = loop {
            match rx.recv_timeout(std::time::Duration::from_millis(400)) {
                Ok(r) => break r,
                Err(_) if std::time::Instant::now() > until => break Err("no answer".into()),
                Err(_) => {
                    let _ = w.eval(&ask);
                }
            }
        };
        let _ = w.close();
        match answer {
            Ok(r) if r.starts_with('{') => {
                let _ = std::fs::write(note, want);
                Ok(json!("set"))
            }
            Ok(r) | Err(r) => {
                eprintln!("ad blocker: {r}");
                Ok(json!("failed"))
            }
        }
    }
    const APPLY: &str = "if (location.protocol === 'chrome-extension:' && !window.__asked) { window.__asked = true; (async () => { const s = (m) => chrome.runtime.sendMessage(m), on = $ON, off = $OFF; let d = null; for (let i = 0; i < 40 && !d; i++) { try { d = await s({ what: 'getFilteringModeDetails' }); } catch {} if (!d) await new Promise((r) => setTimeout(r, 150)); } if (!d) return 'no'; const base = on ? 2 : 0; await s({ what: 'setDefaultFilteringMode', level: base }); for (const h of d.none ?? []) if (h !== 'all-urls' && !off.includes(h)) await s({ what: 'setFilteringMode', hostname: h, level: base }); if (on) for (const h of off) await s({ what: 'setFilteringMode', hostname: h, level: 0 }); return JSON.stringify(await s({ what: 'getFilteringModeDetails' })); })().then((r) => { document.title = 'done ' + r; }, (e) => { document.title = 'done ' + e; }); }";

    /// A page of the browser's that is never shown, for its housekeeping.
    fn hidden(app: &AppHandle, id: &str, title: impl Fn(String) + Send + 'static) -> Result<WebviewWindow, String> {
        let dash = app.get_webview_window(crate::DASH_LABEL).ok_or("The dashboard is closed.")?;
        if let Some(old) = page(app, id) {
            let _ = old.close();
            std::thread::sleep(std::time::Duration::from_millis(400));
        }
        WebviewWindowBuilder::new(app, format!("{PRE}{id}"), WebviewUrl::External(Url::parse("about:blank").unwrap()))
            .parent_raw(dash.hwnd().map_err(|e| e.to_string())?)
            .data_directory(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("browser"))
            .browser_extensions_enabled(true)
            .decorations(false)
            .shadow(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .inner_size(400.0, 300.0)
            .on_document_title_changed(move |_, t| title(t))
            .build()
            .map_err(|e| e.to_string())
    }

    /// Puts the keyboard back in the dashboard, for the address box.
    fn to_page(app: &AppHandle) {
        if let Some(d) = app.get_webview_window(crate::DASH_LABEL) {
            let v: &Webview<Wry> = d.as_ref();
            let _ = v.set_focus();
        }
    }

    fn make(app: &AppHandle, id: &str, url: Url) -> Result<(), String> {
        let dash = app.get_webview_window(crate::DASH_LABEL).ok_or("The dashboard is closed.")?;
        let folder = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("browser");
        let (a1, i1) = (app.clone(), id.to_owned());
        let (a2, i2) = (app.clone(), id.to_owned());
        let (a3, i3) = (app.clone(), id.to_owned());
        let (a4, i4) = (app.clone(), id.to_owned());
        let w = WebviewWindowBuilder::new(app, format!("{PRE}{id}"), WebviewUrl::External(url))
            .title("Jarvis browser")
            .parent_raw(dash.hwnd().map_err(|e| e.to_string())?)
            .data_directory(folder)
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .position(0.0, 0.0)
            .inner_size(900.0, 600.0)
            .zoom_hotkeys_enabled(true)
            .disable_drag_drop_handler()
            .browser_extensions_enabled(true)
            .on_navigation(allowed)
            // A link that wants its own window becomes a tab beside this one. A small window a site asks for by size is
            // usually a sign-in, which needs to talk to the page that opened it, so it stays a window.
            .on_new_window(move |url, f| {
                if !allowed(&url) {
                    return NewWindowResponse::Deny;
                }
                if f.size().is_some() {
                    return NewWindowResponse::Allow;
                }
                // Held Ctrl means "for later": it opens behind this one.
                say(&a1, &i1, "new", json!({ "url": url.as_str(), "behind": unsafe { GetKeyState(0x11) } < 0 }));
                NewWindowResponse::Deny
            })
            .on_document_title_changed(move |_, t| say(&a2, &i2, "title", json!(t.chars().take(200).collect::<String>())))
            .on_page_load(move |_, p| say(&a3, &i3, "load", json!({ "on": matches!(p.event(), PageLoadEvent::Started), "url": p.url().as_str() })))
            .on_download(move |_, e| {
                match e {
                    DownloadEvent::Requested { destination, .. } => {
                        let n = NEXT.fetch_add(1, Ordering::Relaxed);
                        DOWNLOADS.lock().unwrap().get_or_insert_default().insert(n, destination.clone());
                        say(&a4, &i4, "download", json!({ "n": n, "name": destination.file_name().map(|f| f.to_string_lossy()), "state": "on" }));
                    }
                    DownloadEvent::Finished { path, success, .. } => {
                        // Which one it was: by where it went, or the newest still going when that isn't told.
                        let d = DOWNLOADS.lock().unwrap();
                        let n = d.as_ref().and_then(|d| path.as_ref().and_then(|p| d.iter().find(|(_, q)| *q == p)).or_else(|| d.iter().max_by_key(|(n, _)| **n)).map(|(n, _)| *n));
                        drop(d);
                        say(&a4, &i4, "download", json!({ "n": n, "state": if success { "done" } else { "failed" } }));
                    }
                    _ => {}
                }
                true
            })
            .build()
            .map_err(|e| e.to_string())?;
        let (app, id) = (app.clone(), id.to_owned());
        w.with_webview(move |v| {
            if let Err(e) = unsafe { listen(&app, &id, &v.controller()) } {
                eprintln!("browser tab {id}: {e}");
            }
        })
        .map_err(|e| e.to_string())
    }

    /// What the page tells about itself, and the browser keys, which would otherwise stay in the page.
    unsafe fn listen(app: &AppHandle, id: &str, c: &ICoreWebView2Controller) -> windows_core::Result<()> {
        let core = c.CoreWebView2()?;
        // "Save password?" and filling it in again, as in any browser. Windows keeps them encrypted for this user; nothing of
        // Jarvis' can read one back, and neither can he.
        if let Ok(s) = core.Settings().and_then(|s| s.cast::<ICoreWebView2Settings4>()) {
            let _ = s.SetIsPasswordAutosaveEnabled(true);
            let _ = s.SetIsGeneralAutofillEnabled(true);
        }
        let mut t = 0;
        let me = || (app.clone(), id.to_owned());

        let (a, _) = me();
        c.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, e| {
                let Some(e) = e else { return Ok(()) };
                let (mut kind, mut key) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0u32);
                e.KeyEventKind(&mut kind)?;
                e.VirtualKey(&mut key)?;
                if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN {
                    return Ok(());
                }
                let down = |k: i32| GetKeyState(k) < 0;
                if let Some(name) = super::key(key, down(0x11), down(0x10), down(0x12)) {
                    e.SetHandled(true)?;
                    if name == "address" || name == "new" {
                        // Not from inside this call: moving the keyboard waits for the page that is waiting for us.
                        let a = a.clone();
                        std::thread::spawn(move || to_page(&a));
                    }
                    say(&a, "", "key", json!(name));
                }
                Ok(())
            })),
            &mut t,
        )?;

        let (a, i) = me();
        core.add_SourceChanged(
            &SourceChangedEventHandler::create(Box::new(move |v, _| {
                if let Some(v) = v {
                    say(&a, &i, "url", json!(words(|p| v.Source(p))));
                }
                Ok(())
            })),
            &mut t,
        )?;
        core.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |v, _| {
                if let Some(v) = v {
                    let _ = stay(&v);
                }
                Ok(())
            })),
            &mut t,
        )?;
        let (a, i) = me();
        core.add_HistoryChanged(
            &HistoryChangedEventHandler::create(Box::new(move |v, _| {
                if let Some(v) = v {
                    let (mut b, mut f) = (BOOL(0), BOOL(0));
                    v.CanGoBack(&mut b)?;
                    v.CanGoForward(&mut f)?;
                    say(&a, &i, "history", json!([b.as_bool(), f.as_bool()]));
                }
                Ok(())
            })),
            &mut t,
        )?;
        // A video filling the screen: the dashboard gives its page the whole window.
        let (a, i) = me();
        core.add_ContainsFullScreenElementChanged(
            &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |v, _| {
                if let Some(v) = v {
                    let mut on = BOOL(0);
                    v.ContainsFullScreenElement(&mut on)?;
                    say(&a, &i, "full", json!(on.as_bool()));
                }
                Ok(())
            })),
            &mut t,
        )?;
        let (a, i) = me();
        core.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, _| {
                say(&a, &i, "crash", Value::Null);
                Ok(())
            })),
            &mut t,
        )?;
        if let Ok(c8) = core.cast::<ICoreWebView2_8>() {
            let (a, i) = me();
            c8.add_IsDocumentPlayingAudioChanged(
                &IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |v, _| {
                    if let Some(v) = v.and_then(|v| v.cast::<ICoreWebView2_8>().ok()) {
                        let mut on = BOOL(0);
                        v.IsDocumentPlayingAudio(&mut on)?;
                        say(&a, &i, "sound", json!(on.as_bool()));
                    }
                    Ok(())
                })),
                &mut t,
            )?;
        }
        if let Ok(c15) = core.cast::<ICoreWebView2_15>() {
            let (a, i) = me();
            c15.add_FaviconChanged(
                &FaviconChangedEventHandler::create(Box::new(move |v, _| {
                    if let Some(v) = v.and_then(|v| v.cast::<ICoreWebView2_15>().ok()) {
                        say(&a, &i, "icon", json!(words(|p| v.FaviconUri(p))));
                    }
                    Ok(())
                })),
                &mut t,
            )?;
        }
        Ok(())
    }

    /// Sign-ins that a site only keeps "until the browser closes" are kept for a month, as a browser does that reopens where
    /// you left off. Only for the site just opened; the cookie itself stays as the site made it.
    unsafe fn stay(core: &ICoreWebView2) -> windows_core::Result<()> {
        let jar = core.cast::<ICoreWebView2_2>()?.CookieManager()?;
        let url = words(|p| core.Source(p));
        if !url.starts_with("http") {
            return Ok(());
        }
        let jar2 = jar.clone();
        jar.GetCookies(
            &windows_core::HSTRING::from(url),
            &GetCookiesCompletedHandler::create(Box::new(move |_, l| {
                let Some(l) = l else { return Ok(()) };
                let mut n = 0;
                l.Count(&mut n)?;
                let month = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64()) + 30.0 * 86_400.0;
                for i in 0..n {
                    let c = l.GetValueAtIndex(i)?;
                    let mut on = BOOL(0);
                    c.IsSession(&mut on)?;
                    if on.as_bool() {
                        c.SetExpires(month)?;
                        jar2.AddOrUpdateCookie(&c)?;
                    }
                }
                Ok(())
            })),
        )
    }

    /// Cookies, sign-ins, caches: everything pages kept. Needs an open page to do it, so it makes a blank one if there's none.
    fn forget(app: &AppHandle, only_passwords: bool) -> Result<Value, String> {
        let had = pages(app).into_iter().next();
        let w = match had {
            Some(w) => w,
            None => {
                hidden(app, "forget", |_| {})?
            }
        };
        if only_passwords {
            w.with_webview(|v| unsafe {
                let _ = v.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_13>()).and_then(|c| c.Profile()).and_then(|p| p.cast::<ICoreWebView2Profile2>()).and_then(|p| {
                    p.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_PASSWORD_AUTOSAVE, &ClearBrowsingDataCompletedHandler::create(Box::new(|_| Ok(()))))
                });
            })
            .map_err(|e| e.to_string())?;
        } else {
            w.clear_all_browsing_data().map_err(|e| e.to_string())?;
            // What the ad blocker remembered may have gone with it: set it again next time.
            if let Ok(d) = app.path().app_local_data_dir() {
                let _ = std::fs::remove_file(d.join("browser-shield.json"));
            }
        }
        if w.label() == format!("{PRE}forget") {
            std::thread::sleep(std::time::Duration::from_millis(1500));
            let _ = w.close();
        }
        Ok(Value::Null)
    }

    pub fn read(app: &AppHandle) -> bool {
        let Some(id) = FRONT.lock().unwrap().clone() else { return false };
        let Some(w) = page(app, &id) else { return false };
        let url = w.url().map(|u| u.to_string()).unwrap_or_default();
        let app = app.clone();
        w.eval_with_callback(WORDS, move |r| {
            let v: Value = serde_json::from_str(&r).unwrap_or(Value::Null);
            crate::to_sidecar(&app, &json!({ "type": "web_page", "page": { "url": url, "picked": v["picked"], "text": v["text"] } }));
        })
        .is_ok()
    }

    /// The build's own check on a real Windows (build.yml): opens one page the way a person would and writes down what
    /// happened. Only when the machine is told to, by JARVIS_WEB_TEST and JARVIS_WEB_REPORT.
    pub fn check(app: &AppHandle) {
        let (Ok(url), Ok(file)) = (std::env::var("JARVIS_WEB_TEST"), std::env::var("JARVIS_WEB_REPORT")) else { return };
        let app = app.clone();
        std::thread::spawn(move || {
            let wait = |s| std::thread::sleep(std::time::Duration::from_secs(s));
            wait(8);
            tell(&app, json!({ "kind": "tab", "tab": "browser", "element": url }));
            wait(24); // the ad blocker goes in first, once
            let front = FRONT.lock().unwrap().clone();
            let w = front.as_deref().and_then(|id| page(&app, id));
            let mut out = json!({ "front": front, "url": w.as_ref().and_then(|w| w.url().ok()).map(|u| u.to_string()) });
            if let Some(w) = &w {
                let (tx, rx) = std::sync::mpsc::channel();
                let _ = w.eval_with_callback("({ text: document.body.innerText, w: innerWidth, h: innerHeight, dpr: devicePixelRatio })", move |r| {
                    let _ = tx.send(r);
                });
                out["page"] = rx.recv_timeout(std::time::Duration::from_secs(10)).ok().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or(Value::Null);
            }
            if let Some(w) = &w {
                let (tx, rx) = std::sync::mpsc::channel();
                let _ = w.with_webview(move |v| unsafe {
                    let mut on = BOOL(0);
                    let _ = v.controller().CoreWebView2().and_then(|c| c.Settings()).and_then(|s| s.cast::<ICoreWebView2Settings4>()).and_then(|s| s.IsPasswordAutosaveEnabled(&mut on));
                    let _ = tx.send(on.as_bool());
                });
                out["passwords"] = json!(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap_or(false));
            }
            if let Some(d) = app.get_webview_window(crate::DASH_LABEL) {
                let (tx, rx) = std::sync::mpsc::channel();
                let _ = d.eval_with_callback("({ stage: (() => { const r = document.querySelector('.web-stage')?.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height]; })(), title: document.querySelector('.web-tab[aria-current=true]')?.innerText, dpr: devicePixelRatio })", move |r| {
                    let _ = tx.send(r);
                });
                out["dash"] = rx.recv_timeout(std::time::Duration::from_secs(10)).ok().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or(Value::Null);
                let p = d.inner_position().unwrap_or_default();
                out["at"] = json!([p.x, p.y]);
            }
            // The ad blocker, off for that one site: what it stopped before must come through now.
            if let (Some(w), Some(id)) = (&w, &front) {
                out["shield"] = json!(format!("{:?}", shield(&app, true, vec!["127.0.0.1"])));
                let _ = run(&app, &json!({ "do": "reload", "id": id }));
                wait(12);
                let (tx, rx) = std::sync::mpsc::channel();
                let _ = w.eval_with_callback("document.body.innerText", move |r| {
                    let _ = tx.send(r);
                });
                out["off"] = json!(rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap_or_default());
            }
            let _ = std::fs::write(file, out.to_string());
        });
    }

    pub fn close_all(app: &AppHandle) {
        *FRONT.lock().unwrap() = None;
        for w in pages(app) {
            let _ = w.close();
        }
    }
}

/// The browser's own keys, pressed while a page has the keyboard.
#[cfg_attr(not(windows), allow(dead_code))]
fn key(vk: u32, ctrl: bool, shift: bool, alt: bool) -> Option<&'static str> {
    Some(match (vk, ctrl, shift, alt) {
        (0x54, true, false, false) => "new",      // Ctrl+T
        (0x57, true, false, false) => "close",    // Ctrl+W
        (0x54, true, true, false) => "reopen",    // Ctrl+Shift+T
        (0x4C, true, false, false) => "address",  // Ctrl+L
        (0x44, true, false, false) => "pin",      // Ctrl+D
        (0x09, true, false, false) => "next",     // Ctrl+Tab
        (0x09, true, true, false) => "previous",  // Ctrl+Shift+Tab
        (0x7A, false, false, false) => "full",    // F11
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_web() {
        for good in ["https://example.com/a", "http://192.168.1.1/", "http://localhost:8000", "about:blank", "about:srcdoc", "blob:https://x.com/1"] {
            assert!(allowed(&Url::parse(good).unwrap()), "{good}");
        }
        for bad in ["file:///c:/windows/x", "chrome-extension://abc/dashboard.html", "http://tauri.localhost/dashboard/index.html", "https://ipc.localhost", "http://TAURI.localhost./", "javascript:alert(1)", "ms-settings:about", "tauri://localhost", "about:config", "edge://settings", "ftp://x.com"] {
            assert!(!allowed(&Url::parse(bad).unwrap()), "{bad}");
        }
    }
    #[test]
    fn plain_names() {
        assert!(tab_id(&json!("t12ab")).is_some());
        for bad in [json!(""), json!("../x"), json!("A"), json!("aaaaaaaaaaaaaaaaaaaaa"), json!(3), Value::Null] {
            assert!(tab_id(&bad).is_none());
        }
    }
    #[test]
    fn keys() {
        assert_eq!(key(0x54, true, false, false), Some("new"));
        assert_eq!(key(0x54, true, true, false), Some("reopen"));
        assert_eq!(key(0x54, false, false, false), None);
        assert_eq!(key(0x54, true, false, true), None); // AltGr
    }
}

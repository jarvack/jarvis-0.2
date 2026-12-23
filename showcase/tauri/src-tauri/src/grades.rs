// The gradebook window: a grade site the user picked (Grade Melon by default), in a window of its own where they sign in
// themselves, as in any browser. Jarvis never sees or keeps that password. The site fetches the gradebook into its page;
// a small script notes that answer as it arrives, and only that is passed on. The page can't reach anything of Jarvis'.
use crate::to_sidecar;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "grades";
/// Keeps copies of answers that hold a gradebook, the newest of each reporting period. Requests are never looked at.
const NOTE: &str = r#"(() => {
  if (window.__book) return; window.__book = { n: 0, books: {} };
  const keep = (t) => { try {
    if (typeof t !== 'string' || t.length < 200 || t.length > 6e6 || !/radebook/.test(t) || !/ssignment/.test(t)) return;
    let j = null; try { j = JSON.parse(t); } catch {}
    const find = (o, d) => { if (!o || typeof o !== 'object' || d > 5) return null; if (Array.isArray(o.courses) && o.courses.some((c) => c && Array.isArray(c.marks))) return o; for (const k in o) { const r = find(o[k], d + 1); if (r) return r; } return null; };
    const b = j ? find(j, 0) : null, xml = !b && /Gradebook[\s\S]*Course[\s\S]*Mark/.test(t) ? t : null; if (!b && !xml) return;
    const p = b ? (b.reportingPeriod && b.reportingPeriod.gradePeriod) || '' : (/ReportingPeriod GradePeriod=(?:"|&quot;)([^"&]*)/.exec(t) || [])[1] || '';
    window.__book.books[p || 'now'] = b ? { json: b } : { xml }; window.__book.n++;
  } catch {} };
  const f = window.fetch; window.fetch = async function (...a) { const r = await f.apply(this, a); try { const c = r.clone(); c.text().then(keep, () => {}); } catch {} return r; };
  const send = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (...a) { this.addEventListener('load', () => { try { if (this.responseType === '' || this.responseType === 'text') keep(this.responseText); else if (this.responseType === 'json') keep(JSON.stringify(this.response)); } catch {} }); return send.apply(this, a); };
})();"#;
const READ: &str = "(() => { const b = window.__book; if (!b) return null; if (b.n === window.__bookSent) return { n: b.n, same: true, text: document.body ? document.body.innerText.length : 0 }; window.__bookSent = b.n; return { n: b.n, books: b.books }; })()";

fn allowed(url: &str) -> Option<Url> {
    Url::parse(url).ok().filter(|u| u.scheme() == "https" && u.username().is_empty() && u.host_str().is_some_and(|h| h.contains('.')))
}

/// Opens it (show: false reads quietly in the background, for someone already signed in there).
pub fn open(app: &AppHandle, url: &str, show: bool) {
    let Some(url) = allowed(url) else { return to_sidecar(app, &json!({ "type": "grades_error", "message": "That isn't a web address." })) };
    if let Some(w) = app.get_webview_window(LABEL) {
        if show {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        let _ = w.navigate(url);
        return;
    }
    let b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Your grades: sign in here, then leave the rest to Jarvis")
        .inner_size(1080.0, 780.0)
        .center()
        .visible(show)
        .focused(show)
        .skip_taskbar(!show)
        .on_navigation(|u| u.scheme() == "https" || u.as_str() == "about:blank")
        .initialization_script(NOTE);
    let w = match b.build() {
        Ok(w) => w,
        Err(e) => return to_sidecar(app, &json!({ "type": "grades_error", "message": e.to_string() })),
    };
    let app2 = app.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::Destroyed = e {
            to_sidecar(&app2, &json!({ "type": "grades_closed" }));
        }
    });
    // Looks every two seconds for a gradebook that wasn't there before, until the window goes.
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(2));
        let Some(w) = app.get_webview_window(LABEL) else { return };
        let app2 = app.clone();
        let _ = w.eval_with_callback(READ, move |r| {
            let v: Value = serde_json::from_str(&r).unwrap_or(Value::Null);
            if v.get("books").and_then(Value::as_object).is_some_and(|b| !b.is_empty()) {
                to_sidecar(&app2, &json!({ "type": "grades_book", "books": v["books"] }));
            }
        });
    });
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_https_sites() {
        assert!(super::allowed("https://www.grademelon.org/login").is_some());
        for bad in ["http://x.com", "file:///c:/x", "javascript:1", "https://a:b@x.com", "https://localhost", ""] {
            assert!(super::allowed(bad).is_none(), "{bad}");
        }
    }
}

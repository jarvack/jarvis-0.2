// Minimise, maximise, close, move and switch any app's window: `roamies-hands window <action> [target]`.
// It talks to Windows directly (no clicking on title bars), so it works the same for every app, custom title bars
// (Opera GX, Discord, Spotify) included.
use crate::logic::{app_matches, Win};
use crate::place::{action, carry, place, Box4};
use crate::win::{self, hwnd};
use serde_json::{json, Value};
use std::thread::sleep;
use std::time::Duration;
use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::UI::WindowsAndMessaging::{
    IsIconic, IsWindow, IsZoomed, PostMessageW, SetWindowPos, ShowWindowAsync, HWND_NOTOPMOST, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOSIZE, SWP_NOZORDER, SW_MAXIMIZE, SW_MINIMIZE, SW_RESTORE, WM_CLOSE,
};

const fn b4(r: RECT) -> Box4 {
    Box4 { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
}

/// The work area (screen without the taskbar) of the monitor a window is on.
fn work_area(h: HWND) -> Option<Box4> {
    let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe { GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi) }.as_bool().then(|| b4(mi.rcWork))
}

fn wait(cond: impl Fn() -> bool) -> bool {
    for _ in 0..24 {
        if cond() {
            return true;
        }
        sleep(Duration::from_millis(50));
    }
    false
}

fn iconic(h: HWND) -> bool {
    unsafe { IsIconic(h) }.as_bool()
}

/// Puts the window's visible frame at `to` (Windows' own rect also counts an invisible resize border around it).
fn put(h: HWND, to: Box4) -> bool {
    unsafe {
        if iconic(h) || IsZoomed(h).as_bool() {
            let _ = ShowWindowAsync(h, SW_RESTORE);
            wait(|| !iconic(h) && !IsZoomed(h).as_bool());
        }
        let ok = |f: SET_WINDOW_POS_FLAGS, r: Box4| SetWindowPos(h, None, r.x, r.y, r.w, r.h, f).is_ok();
        let (o, f) = (b4(win::window_rect_px(h)), b4(win::frame_px(h)));
        let (l, t) = (f.x - o.x, f.y - o.y);
        let (dw, dh) = (o.w - f.w, o.h - f.h);
        let r = Box4 { x: to.x - l, y: to.y - t, w: to.w + dw, h: to.h + dh };
        // Twice: a window crossing to a monitor with another scale resizes itself on the way.
        ok(SWP_NOZORDER | SWP_NOACTIVATE, r) && ok(SWP_NOZORDER | SWP_NOACTIVATE, r)
    }
}

fn targets(target: &str) -> Vec<Win> {
    if let Some(name) = target.strip_prefix("app:") {
        // By name first; then by title, for "minimize YouTube" (a browser window showing it).
        let all = win::windows_all();
        let mine: Vec<Win> = all.iter().filter(|w| app_matches(&w.app, &w.exe, name)).cloned().collect();
        if !mine.is_empty() {
            return mine;
        }
        let n = name.trim().to_lowercase();
        return all.into_iter().filter(|w| n.len() > 2 && w.title.to_lowercase().contains(&n)).take(1).collect();
    }
    if let Some(id) = target.strip_prefix("window:").and_then(|s| s.parse::<i64>().ok()) {
        return win::windows_all().into_iter().filter(|w| w.id == id).collect();
    }
    win::resolve("front").into_iter().collect()
}

pub fn run(word: &str, target: &str) -> Result<Value, String> {
    let Some(act) = action(word) else { return Err(format!("I don't know the window action \"{word}\".")) };
    if act == "minimize_all" || act == "minimize_others" {
        let keep = if act == "minimize_others" { targets(target).first().map(|w| w.pid) } else { None };
        let mut n = 0;
        for w in win::windows() {
            if Some(w.pid) != keep {
                unsafe { let _ = ShowWindowAsync(hwnd(w.id), SW_MINIMIZE); }
                n += 1;
            }
        }
        return Ok(json!({ "ok": true, "action": act, "count": n }));
    }
    let list = targets(target);
    // The biggest is the main one for everything that makes sense for one window only. Minimising and closing an app
    // means all its windows.
    let Some(main) = list.iter().find(|w| !iconic(hwnd(w.id))).or(list.first()).cloned() else {
        return Err(win::no_window(target));
    };
    let h = hwnd(main.id);
    if matches!(act, "minimize" | "close") && win::elevated_above_me(main.pid) {
        return Err(format!("{} runs as administrator, so Windows won't let me control its window.", main.app));
    }
    let every: Vec<HWND> = if target.starts_with("app:") { list.iter().map(|w| hwnd(w.id)).collect() } else { vec![h] };
    let done = unsafe {
        match act {
            "minimize" => {
                for &x in &every {
                    let _ = ShowWindowAsync(x, SW_MINIMIZE);
                }
                wait(|| every.iter().all(|&x| iconic(x)))
            }
            "maximize" => {
                win::force_front(h);
                let _ = ShowWindowAsync(h, SW_MAXIMIZE);
                wait(|| IsZoomed(h).as_bool())
            }
            "restore" => {
                let _ = ShowWindowAsync(h, SW_RESTORE);
                win::force_front(h);
                wait(|| !iconic(h))
            }
            // The polite close, the same as the X: an app with unsaved work still asks.
            "close" => {
                for &x in &every {
                    let _ = PostMessageW(Some(x), WM_CLOSE, WPARAM(0), LPARAM(0));
                }
                if !wait(|| every.iter().all(|&x| !IsWindow(Some(x)).as_bool() || !windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(x).as_bool())) {
                    return Ok(json!({ "ok": true, "action": act, "app": main.app, "note": "It's still open: it may be asking about unsaved work." }));
                }
                true
            }
            "focus" => {
                win::force_front(h);
                wait(|| win::front_pid() == Some(main.pid))
            }
            "pin" | "unpin" => SetWindowPos(h, Some(if act == "pin" { HWND_TOPMOST } else { HWND_NOTOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE).is_ok(),
            "other_monitor" => {
                let Some(from) = work_area(h) else { return Err("I couldn't read that screen.".into()) };
                let areas = win::work_areas();
                if areas.len() < 2 {
                    return Err("There's only one monitor.".into());
                }
                let i = areas.iter().position(|a| *a == from).unwrap_or(0);
                let to = areas[(i + 1) % areas.len()];
                let big = IsZoomed(h).as_bool();
                let ok = put(h, carry(b4(win::frame_px(h)), from, to));
                if big {
                    let _ = ShowWindowAsync(h, SW_MAXIMIZE);
                }
                ok
            }
            side => {
                let Some(area) = work_area(h) else { return Err("I couldn't read that screen.".into()) };
                // A minimised window's rect is off screen, so it comes back first.
                if iconic(h) {
                    let _ = ShowWindowAsync(h, SW_RESTORE);
                    wait(|| !iconic(h));
                }
                let Some(to) = place(side, area, b4(win::frame_px(h))) else { return Err("I don't know that spot.".into()) };
                let ok = put(h, to);
                win::force_front(h);
                ok
            }
        }
    };
    if !done {
        return Err(format!("{} didn't respond to that.", main.app));
    }
    Ok(json!({ "ok": true, "action": act, "app": main.app, "title": main.title }))
}

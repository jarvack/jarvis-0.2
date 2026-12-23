// What the mouse is resting on: `roamies-hands under <out.jpg>`. The control there by name, its window, and a picture of
// the area around it with a ring at the pointer. Only when asked ("explain this"); nothing is kept.
use crate::capture::{grab_screen, save};
use crate::uia::uia;
use crate::win::{px_to_pt, win_info, window_at};
use serde_json::{json, Value};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::UI::Accessibility::{IUIAutomationTextPattern, IUIAutomationValuePattern, TextUnit_Paragraph, UIA_TextPatternId, UIA_ValuePatternId};
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

pub fn run(file: &str) -> Result<Value, String> {
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p) }.map_err(|e| format!("I couldn't find the pointer: {e}"))?;
    let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    if !unsafe { GetMonitorInfoW(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST), &mut mi) }.as_bool() {
        return Err("I couldn't read that screen.".into());
    }
    let m = mi.rcMonitor;
    let r = crate::place::around((p.x, p.y), crate::place::Box4 { x: m.left, y: m.top, w: m.right - m.left, h: m.bottom - m.top });
    let r = RECT { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h };
    let Some(mut shot) = grab_screen(r) else { return Err("I couldn't take that picture.".into()) };
    let (cx, cy) = ((p.x - r.left) as f64, (p.y - r.top) as f64);
    for y in 0..shot.h {
        for x in 0..shot.w {
            let d = (x as f64 - cx).hypot(y as f64 - cy);
            if (18.0..23.0).contains(&d) {
                let i = (y * shot.w + x) * 4;
                shot.rgba[i..i + 3].copy_from_slice(if d < 20.5 { &[255, 60, 170] } else { &[255, 255, 255] });
            }
        }
    }
    let px = save(&shot, file, Some(1280), 85)?;
    let pt = px_to_pt(RECT { left: p.x, top: p.y, right: p.x + 1, bottom: p.y + 1 });
    let mut o = json!({ "ok": true, "file": file, "pixels": px });
    if let Some(w) = window_at(pt.x, pt.y) {
        o["window"] = win_info(&w);
    }
    unsafe {
        if let Ok(el) = uia().a.ElementFromPoint(p) {
            if !el.CurrentIsPassword().is_ok_and(|b| b.as_bool()) {
                let cut = |s: String| s.trim().chars().take(400).collect::<String>();
                let kind = el.CurrentLocalizedControlType().map(|s| s.to_string()).unwrap_or_default();
                let name = el.CurrentName().map(|s| cut(s.to_string())).unwrap_or_default();
                let value = el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|v| v.CurrentValue()).map(|s| cut(s.to_string())).unwrap_or_default();
                // In running text: the paragraph the pointer is in.
                let text = el
                    .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
                    .and_then(|t| t.RangeFromPoint(p))
                    .and_then(|r| r.ExpandToEnclosingUnit(TextUnit_Paragraph).and_then(|()| r.GetText(1200)))
                    .map(|s| s.to_string().trim().to_string())
                    .unwrap_or_default();
                o["control"] = json!({ "kind": kind, "name": name, "value": value, "text": text });
            }
        }
    }
    Ok(o)
}

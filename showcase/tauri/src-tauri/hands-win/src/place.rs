// Where a window goes for "left half", "center", "other monitor" and the rest. Plain arithmetic on pixel rects, so it's
// tested without any windows (manage.rs does the Windows calls).

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Box4 {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// The rect for a place in a monitor's work area (the screen without the taskbar). None: not a place.
pub fn place(kind: &str, area: Box4, now: Box4) -> Option<Box4> {
    let (hw, hh) = (area.w / 2, area.h / 2);
    let b = |x: i32, y: i32, w: i32, h: i32| Some(Box4 { x: area.x + x, y: area.y + y, w, h });
    match kind {
        "left" => b(0, 0, hw, area.h),
        "right" => b(area.w - hw, 0, hw, area.h),
        "top" => b(0, 0, area.w, hh),
        "bottom" => b(0, area.h - hh, area.w, hh),
        "top_left" => b(0, 0, hw, hh),
        "top_right" => b(area.w - hw, 0, hw, hh),
        "bottom_left" => b(0, area.h - hh, hw, hh),
        "bottom_right" => b(area.w - hw, area.h - hh, hw, hh),
        "center" => {
            let (w, h) = (now.w.min(area.w), now.h.min(area.h));
            b((area.w - w) / 2, (area.h - h) / 2, w, h)
        }
        _ => None,
    }
}

/// The same spot on another monitor: its share of the old work area, kept inside the new one.
pub fn carry(now: Box4, from: Box4, to: Box4) -> Box4 {
    let part = |v: i32, a: i32, b: i32| ((v as f64) * (b as f64) / (a.max(1) as f64)).round() as i32;
    let (w, h) = (part(now.w, from.w, to.w).clamp(200.min(to.w), to.w), part(now.h, from.h, to.h).clamp(150.min(to.h), to.h));
    let x = to.x + part(now.x - from.x, from.w, to.w);
    let y = to.y + part(now.y - from.y, from.h, to.h);
    Box4 { x: x.clamp(to.x, to.x + to.w - w), y: y.clamp(to.y, to.y + to.h - h), w, h }
}

/// What someone asked for in words → the action's own name. None: not one.
pub fn action(word: &str) -> Option<&'static str> {
    Some(match word.trim().to_lowercase().replace([' ', '-'], "_").as_str() {
        "minimize" | "minimise" | "hide" => "minimize",
        "maximize" | "maximise" | "full" => "maximize",
        "restore" | "unminimize" | "unmaximize" => "restore",
        "close" | "quit" => "close",
        "focus" | "switch" | "show" | "front" => "focus",
        "left" => "left",
        "right" => "right",
        "top" => "top",
        "bottom" => "bottom",
        "top_left" => "top_left",
        "top_right" => "top_right",
        "bottom_left" => "bottom_left",
        "bottom_right" => "bottom_right",
        "center" | "centre" => "center",
        "other_monitor" | "next_monitor" => "other_monitor",
        "pin" | "on_top" => "pin",
        "unpin" => "unpin",
        "minimize_all" | "show_desktop" => "minimize_all",
        "minimize_others" => "minimize_others",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    const A: Box4 = Box4 { x: 0, y: 0, w: 1920, h: 1040 };
    const B: Box4 = Box4 { x: 1920, y: -200, w: 2560, h: 1400 };

    #[test]
    fn halves_and_corners_fill_the_work_area() {
        let l = place("left", A, A).unwrap();
        let r = place("right", A, A).unwrap();
        assert_eq!((l.x, l.w, r.x, r.w), (0, 960, 960, 960));
        assert_eq!(place("bottom_right", B, A).unwrap(), Box4 { x: 3200, y: 500, w: 1280, h: 700 });
        assert_eq!(place("sideways", A, A), None);
    }

    #[test]
    fn center_keeps_the_size_but_never_leaves_the_screen() {
        assert_eq!(place("center", A, Box4 { x: 5, y: 5, w: 800, h: 600 }).unwrap(), Box4 { x: 560, y: 220, w: 800, h: 600 });
        assert_eq!(place("center", A, Box4 { x: 0, y: 0, w: 4000, h: 4000 }).unwrap(), A);
    }

    #[test]
    fn another_monitor_keeps_its_share_and_stays_inside() {
        assert_eq!(carry(A, A, B), B);
        let c = carry(Box4 { x: 1800, y: 1000, w: 800, h: 600 }, A, B);
        assert!(c.x >= B.x && c.x + c.w <= B.x + B.w && c.y >= B.y && c.y + c.h <= B.y + B.h);
    }

    #[test]
    fn words_become_actions() {
        assert_eq!(action("Minimise"), Some("minimize"));
        assert_eq!(action("top left"), Some("top_left"));
        assert_eq!(action("explode"), None);
    }
}

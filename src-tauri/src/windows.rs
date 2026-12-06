//! Island (always alive, tiny capsule) and panel (on-demand, hide = minimize, destroy = close).
//!
//! Lifecycle (PRD FR-01):
//!   minimize  -> panel is only hidden; the WebView and its React state stay alive.
//!   close     -> geometry is saved, then the panel is destroyed to free RAM.
//!   quit      -> handled in commands::quit_app (ends the Workspace session).
use crate::state::{AppState, Pos, Size};
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

static PANEL_GEN: AtomicU64 = AtomicU64::new(0);
/// 0 = none yet, 1 = auth layout, 2 = dock layout (the only one whose geometry is persisted).
static PANEL_MODE: AtomicU8 = AtomicU8::new(0);
/// Last snap hint sent to the panel (bitmask L=1 R=2 T=4 B=8) so we only emit on change.
static SNAP_HINT: AtomicU8 = AtomicU8::new(0);
/// The auth window stays hidden until the frontend reported its content height (no size flash).
static AUTH_PENDING_SHOW: AtomicBool = AtomicBool::new(false);
/// The island stays hidden until its first `island_resize` (no startup clipping or size jump).
static BUBBLE_PENDING_SHOW: AtomicBool = AtomicBool::new(false);

const PANEL_W: f64 = 1040.0;
const PANEL_H: f64 = 720.0;
/// Auth window = 720px landscape card + 20px transparent margin per side (room for the card shadow);
/// the height is refined by `fit_auth` to the card's content (card min-height 440 -> fits 1366x768).
const AUTH_W: f64 = 760.0;
const AUTH_H: f64 = 500.0;
const AUTH_MIN_H: f64 = 480.0;
const AUTH_MAX_H: f64 = 760.0;
const MIN_W: f64 = 480.0;
const MIN_H: f64 = 560.0;
/// Initial island window (logical px); the island frontend resizes it to fit its content.
const ISLAND_W: f64 = 180.0;
const ISLAND_H: f64 = 66.0;
const SNAP_THRESHOLD: f64 = 24.0;

#[derive(Clone, Copy)]
pub(crate) struct Rect {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}
fn mon_rect(m: &Monitor) -> Rect {
    Rect {
        x: m.position().x,
        y: m.position().y,
        w: m.size().width as i32,
        h: m.size().height as i32,
    }
}
fn overlap(a: Rect, b: Rect) -> (i32, i32) {
    let w = (a.x + a.w).min(b.x + b.w) - a.x.max(b.x);
    let h = (a.y + a.h).min(b.y + b.h) - a.y.max(b.y);
    (w.max(0), h.max(0))
}

// ---------------------------------------------------------------- island

pub fn create_bubble(app: &AppHandle) -> tauri::Result<()> {
    let st = app.state::<AppState>();
    let (visible, on_top) = {
        let s = st.settings.lock().unwrap();
        (s.bubble_visible, s.island.always_on_top)
    };
    BUBBLE_PENDING_SHOW.store(visible, Ordering::SeqCst);
    let win = WebviewWindowBuilder::new(app, "bubble", WebviewUrl::App("bubble.html".into()))
        .title("Workspace")
        .inner_size(ISLAND_W, ISLAND_H)
        .decorations(false)
        .transparent(true)
        .always_on_top(on_top)
        .skip_taskbar(true)
        // Must stay resizable: a non-resizable GTK window pins min=max size hints and ignores later set_size,
        // which clipped the expanded island. No decorations, so users cannot drag-resize it anyway.
        .resizable(true)
        .min_inner_size(40.0, 24.0)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()?;

    // The island is pinned: always top-center of the primary monitor (like a hardware Dynamic Island).
    // `island_resize` keeps it centered while it grows or shrinks.
    if let Some(m) = app.primary_monitor().ok().flatten() {
        let msc = m.scale_factor();
        let x = m.position().x + (m.size().width as i32 - (ISLAND_W * msc).round() as i32) / 2;
        let _ = win.set_position(PhysicalPosition::new(x, m.position().y));
    }
    if visible {
        // Safety fallback in case the WebView never calls `island_resize`.
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(1000)).await;
            if BUBBLE_PENDING_SHOW.swap(false, Ordering::SeqCst) {
                if let Some(w) = a.get_webview_window("bubble") {
                    let _ = w.show();
                }
            }
        });
    }
    Ok(())
}

/// Called by the island frontend whenever its content width/height changes (logical px).
/// The island is pinned: the window is always horizontally centered on its monitor, flush with the top edge.
pub fn island_resize(app: &AppHandle, width: f64, height: f64) -> (f64, f64) {
    let Some(w) = app.get_webview_window("bubble") else {
        return (width, height);
    };
    // The expanded task center is up to 900x720 (+ shadow padding); always stay inside the monitor.
    let width = width.clamp(40.0, 940.0);
    let height = height.clamp(24.0, 780.0);
    let mon = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| w.current_monitor().ok().flatten());
    let Some(m) = mon else {
        let _ = w.set_size(LogicalSize::new(width, height));
        if BUBBLE_PENDING_SHOW.swap(false, Ordering::SeqCst) {
            let _ = w.show();
        }
        return (width, height);
    };
    let sc = m.scale_factor().max(0.5);
    let r = mon_rect(&m);
    let (x, y, nw, nh) = compute_island_geometry(width, height, r, sc);
    let (same_pos, same_size) = match (w.outer_position(), w.outer_size()) {
        (Ok(p), Ok(s)) => (
            p.x == x && p.y == y,
            s.width as i32 == nw && s.height as i32 == nh,
        ),
        _ => (false, false),
    };
    if !same_size {
        let _ = w.set_size(PhysicalSize::new(nw as u32, nh as u32));
    }
    if !same_pos {
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    if BUBBLE_PENDING_SHOW.swap(false, Ordering::SeqCst) {
        let _ = w.show();
    }
    (nw as f64 / sc, nh as f64 / sc)
}

pub fn set_bubble_visible(app: &AppHandle, visible: bool) {
    BUBBLE_PENDING_SHOW.store(false, Ordering::SeqCst);
    if !visible {
        let _ = app.emit_to("bubble", "island-shortcut", json!({ "action": "collapse" }));
    }
    if let Some(w) = app.get_webview_window("bubble") {
        let _ = if visible { w.show() } else { w.hide() };
    }
    let st = app.state::<AppState>();
    st.settings.lock().unwrap().bubble_visible = visible;
    st.save_settings();
    crate::state::broadcast(app, &st);
}

// ---------------------------------------------------------------- panel

fn clean(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

pub fn panel_visible(app: &AppHandle) -> bool {
    app.get_webview_window("panel")
        .map(|w| w.is_visible().unwrap_or(false))
        .unwrap_or(false)
}

pub fn open_panel(app: &AppHandle, nav: Option<(String, Option<String>)>) -> tauri::Result<()> {
    // Restore after minimize: the same WebView comes back, so session and page are untouched.
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.show();
        let _ = w.set_focus();
        if let Some((view, id)) = nav {
            let _ = app.emit_to("panel", "navigate", json!({ "view": view, "id": id }));
        }
        return Ok(());
    }
    let phase = app.state::<AppState>().phase();
    let auth = phase != "ready";
    let mut url = String::from("index.html");
    if let Some((v, id)) = &nav {
        url.push_str(&format!("?view={}", clean(v)));
        if let Some(i) = id {
            url.push_str(&format!("&id={}", clean(i)));
        }
    }
    let (w, h) = if auth {
        (AUTH_W, AUTH_H)
    } else {
        (PANEL_W, PANEL_H)
    };
    PANEL_MODE.store(0, Ordering::SeqCst);
    let win = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App(url.into()))
        .title("Workspace")
        .inner_size(w, h)
        .min_inner_size(
            if auth { AUTH_W } else { MIN_W },
            if auth { AUTH_MIN_H } else { MIN_H },
        )
        .resizable(true) // never lock: a non-resizable GTK window can ignore later set_size calls
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .transparent(false) // opaque on purpose: a transparent WebView window re-composites everything on each repaint (flicker on page change/click)
        .visible(false)
        .build()?;

    let a = app.clone();
    win.on_window_event(move |ev| match ev {
        WindowEvent::Moved(_) => {
            emit_snap_hint(&a);
            schedule_settle(&a);
        }
        WindowEvent::Resized(_) => schedule_settle(&a),
        WindowEvent::Destroyed => PANEL_MODE.store(0, Ordering::SeqCst),
        _ => {}
    });

    apply_mode(app, if auth { "auth" } else { "dock" });
    if auth {
        // Shown by `fit_auth` as soon as the card height is known; 700 ms fallback if it never reports.
        AUTH_PENDING_SHOW.store(true, Ordering::SeqCst);
        let a2 = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(700)).await;
            if AUTH_PENDING_SHOW.swap(false, Ordering::SeqCst) {
                if let Some(w) = a2.get_webview_window("panel") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
        });
    } else {
        win.show()?;
        let _ = win.set_focus();
    }
    Ok(())
}

/// Close = destroy (frees RAM). Geometry is persisted first. Does not log out.
pub fn close_panel(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        persist_geometry(app, &w);
        let _ = w.destroy();
    }
    PANEL_MODE.store(0, Ordering::SeqCst);
}

/// Minimize = hide only. The WebView, navigation state and session stay alive.
pub fn minimize_panel(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        persist_geometry(app, &w);
        let _ = w.hide();
    }
}

/// Island click / global shortcut: hide when visible, restore (or create) when not.
pub fn toggle_panel(app: &AppHandle) {
    if panel_visible(app) {
        minimize_panel(app);
    } else {
        let _ = open_panel(app, None);
    }
}

fn ensure_bubble_visible(app: &AppHandle) -> bool {
    let hidden = app
        .get_webview_window("bubble")
        .map(|w| !w.is_visible().unwrap_or(true))
        .unwrap_or(false);
    if hidden {
        set_bubble_visible(app, true);
    }
    hidden
}

/// Global shortcut (Toggle Island): show/expand Dynamic Island or collapse it; never opens main panel.
pub fn shortcut_toggle_island(app: &AppHandle) {
    let was_hidden = ensure_bubble_visible(app);
    let action = if was_hidden { "expand" } else { "toggle" };
    let _ = app.emit_to("bubble", "island-shortcut", json!({ "action": action }));
}

/// Global shortcut (Quick Create): show Dynamic Island and open the Tugas Baru tab; never opens main panel.
pub fn shortcut_quick_create(app: &AppHandle) {
    ensure_bubble_visible(app);
    let _ = app.emit_to(
        "bubble",
        "island-shortcut",
        json!({ "action": "quick_create" }),
    );
    if let Some(w) = app.get_webview_window("bubble") {
        let _ = w.set_focus();
    }
}

pub fn apply_mode(app: &AppHandle, mode: &str) {
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };
    let want: u8 = if mode == "auth" { 1 } else { 2 };
    // Phase/wizard changes call this again; do not undo a position the user chose.
    if PANEL_MODE.swap(want, Ordering::SeqCst) == want {
        return;
    }
    if want == 1 {
        // Fixed-width card: the frontend reports its content height (panel_fit), no manual resize.
        let _ = panel.set_resizable(true);
        let _ = panel.set_min_size(Some(LogicalSize::new(AUTH_W, AUTH_MIN_H)));
        let _ = panel.set_size(LogicalSize::new(AUTH_W, AUTH_H));
        let _ = panel.center();
        return;
    }
    let _ = panel.set_min_size(Some(LogicalSize::new(MIN_W, MIN_H)));
    let _ = panel.set_resizable(true);
    if restore_geometry(app, &panel) {
        return;
    }
    let _ = panel.set_size(LogicalSize::new(PANEL_W, PANEL_H));
    place_near_island(app, &panel);
}

/// First run (no saved geometry): open next to the island, inside the monitor and clear of a
/// top bar / bottom dock. The size adapts to small screens (e.g. 1366x768): at most 90% of the
/// width and 76% of the height, never below the minimum size.
fn place_near_island(app: &AppHandle, panel: &WebviewWindow) {
    let sc = panel.scale_factor().unwrap_or(1.0);
    let island = app.get_webview_window("bubble").and_then(|b| {
        let p = b.outer_position().ok()?;
        let s = b.outer_size().ok()?;
        let m = b.current_monitor().ok()??;
        Some((p, s, m))
    });
    let mon = match &island {
        Some((_, _, m)) => Some(m.clone()),
        None => app.primary_monitor().ok().flatten(),
    };
    let Some(mon) = mon else {
        let _ = panel.center();
        return;
    };
    let r = mon_rect(&mon);
    let pw = ((PANEL_W * sc) as i32)
        .min((r.w as f64 * 0.9) as i32)
        .max((MIN_W * sc) as i32)
        .min(r.w);
    let ph = ((PANEL_H * sc) as i32)
        .min((r.h as f64 * 0.76) as i32)
        .max((MIN_H * sc) as i32)
        .min(r.h);
    let _ = panel.set_size(PhysicalSize::new(pw as u32, ph as u32));
    let (x, y) = match island {
        Some((bp, bs, _)) => {
            let gap = (8.0 * sc) as i32;
            let reserve = (72.0 * sc) as i32; // typical dock / taskbar height
            let x = (bp.x + bs.width as i32 / 2 - pw / 2).clamp(r.x, (r.x + r.w - pw).max(r.x));
            let max_y = (r.y + r.h - ph - reserve).max(r.y);
            let y = (bp.y + bs.height as i32 + gap).min(max_y).max(r.y);
            (x, y)
        }
        None => (r.x + (r.w - pw) / 2, r.y + (r.h - ph) / 2),
    };
    let _ = panel.set_position(PhysicalPosition::new(x, y));
}

// ------------------------------------------------- geometry, snap, persistence

/// Apply saved geometry if it still makes sense on the current monitors (FR-02C).
/// Returns false when nothing usable is saved (caller falls back to defaults).
fn restore_geometry(app: &AppHandle, panel: &WebviewWindow) -> bool {
    let cfg = app
        .state::<AppState>()
        .settings
        .lock()
        .unwrap()
        .window
        .clone();
    let (Some(pos), Some(size)) = (cfg.position, cfg.size) else {
        return false;
    };
    let monitors = app.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        return false;
    }
    let sc = panel.scale_factor().unwrap_or(1.0);
    let min_w = (MIN_W * sc) as i32;
    let min_h = (MIN_H * sc) as i32;
    let mut w = (size.width as i32).max(min_w);
    let mut h = (size.height as i32).max(min_h);
    let want = Rect {
        x: pos.x,
        y: pos.y,
        w,
        h,
    };

    // Monitor with the largest overlap; if the window is (almost) off-screen, use the primary one.
    let mut best: Option<(i64, Rect)> = None;
    for m in &monitors {
        let r = mon_rect(m);
        let (ow, oh) = overlap(want, r);
        if ow >= 120 && oh >= 48 {
            let area = ow as i64 * oh as i64;
            if best.map_or(true, |(a, _)| area > a) {
                best = Some((area, r));
            }
        }
    }
    let (target, centered) = match best {
        Some((_, r)) => (r, false),
        None => match app
            .primary_monitor()
            .ok()
            .flatten()
            .or_else(|| monitors.first().cloned())
        {
            Some(m) => (mon_rect(&m), true),
            None => return false,
        },
    };
    w = w.min(target.w);
    h = h.min(target.h);
    let (x, y) = if centered {
        (target.x + (target.w - w) / 2, target.y + (target.h - h) / 2)
    } else {
        (
            pos.x
                .clamp(target.x, (target.x + target.w - w).max(target.x)),
            pos.y
                .clamp(target.y, (target.y + target.h - h).max(target.y)),
        )
    };
    let _ = panel.set_size(PhysicalSize::new(w as u32, h as u32));
    let _ = panel.set_position(PhysicalPosition::new(x, y));
    true
}

/// Which monitor edges the rect is within snapping distance of: (left, right, top, bottom).
fn snap_edges(r: Rect, mon: Rect, thr: i32) -> (bool, bool, bool, bool) {
    (
        (r.x - mon.x).abs() <= thr,
        ((r.x + r.w) - (mon.x + mon.w)).abs() <= thr,
        (r.y - mon.y).abs() <= thr,
        ((r.y + r.h) - (mon.y + mon.h)).abs() <= thr,
    )
}

fn panel_rect(panel: &WebviewWindow) -> Option<(Rect, Monitor)> {
    let p = panel.outer_position().ok()?;
    let s = panel.outer_size().ok()?;
    let m = panel.current_monitor().ok().flatten()?;
    Some((
        Rect {
            x: p.x,
            y: p.y,
            w: s.width as i32,
            h: s.height as i32,
        },
        m,
    ))
}

/// While dragging: tell the panel which edge it is about to snap to (SnapIndicator).
fn emit_snap_hint(app: &AppHandle) {
    if PANEL_MODE.load(Ordering::SeqCst) != 2 {
        return;
    }
    let st = app.state::<AppState>();
    let enabled = st.settings.lock().unwrap().window.snap_enabled;
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };
    let mut bits = 0u8;
    if enabled {
        if let Some((r, m)) = panel_rect(&panel) {
            let thr = (SNAP_THRESHOLD * m.scale_factor()) as i32;
            let (l, rt, t, b) = snap_edges(r, mon_rect(&m), thr);
            bits = (l as u8) | ((rt as u8) << 1) | ((t as u8) << 2) | ((b as u8) << 3);
        }
    }
    if SNAP_HINT.swap(bits, Ordering::SeqCst) != bits {
        let _ = app.emit_to(
            "panel",
            "snap-hint",
            json!({ "left": bits & 1 != 0, "right": bits & 2 != 0, "top": bits & 4 != 0, "bottom": bits & 8 != 0 }),
        );
    }
}

/// After the user stops moving/resizing for 350 ms: snap (if enabled), then persist.
fn schedule_settle(app: &AppHandle) {
    let generation = PANEL_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        if PANEL_GEN.load(Ordering::SeqCst) != generation || PANEL_MODE.load(Ordering::SeqCst) != 2
        {
            return;
        }
        let Some(panel) = a.get_webview_window("panel") else {
            return;
        };
        if !panel.is_visible().unwrap_or(false) {
            return;
        }
        let enabled = a
            .state::<AppState>()
            .settings
            .lock()
            .unwrap()
            .window
            .snap_enabled;
        if enabled {
            if let Some((r, m)) = panel_rect(&panel) {
                let mon = mon_rect(&m);
                let thr = (SNAP_THRESHOLD * m.scale_factor()) as i32;
                let (l, rt, t, b) = snap_edges(r, mon, thr);
                let mut x = r.x;
                let mut y = r.y;
                if l {
                    x = mon.x;
                } else if rt {
                    x = mon.x + mon.w - r.w;
                }
                if t {
                    y = mon.y;
                } else if b {
                    y = mon.y + mon.h - r.h;
                }
                if x != r.x || y != r.y {
                    let _ = panel.set_position(PhysicalPosition::new(x, y));
                }
            }
        }
        if SNAP_HINT.swap(0, Ordering::SeqCst) != 0 {
            let _ = a.emit_to(
                "panel",
                "snap-hint",
                json!({ "left": false, "right": false, "top": false, "bottom": false }),
            );
        }
        persist_geometry(&a, &panel);
    });
}

fn persist_geometry(app: &AppHandle, panel: &WebviewWindow) {
    if PANEL_MODE.load(Ordering::SeqCst) != 2 {
        return;
    }
    let (Ok(p), Ok(s)) = (panel.outer_position(), panel.outer_size()) else {
        return;
    };
    let mon_name = panel
        .current_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    let st = app.state::<AppState>();
    {
        let mut cfg = st.settings.lock().unwrap();
        cfg.window.position = Some(Pos { x: p.x, y: p.y });
        cfg.window.size = Some(Size {
            width: s.width,
            height: s.height,
        });
        cfg.window.last_monitor = mon_name;
    }
    st.save_settings();
}

/// Auth screens (setup / lock / recovery / login): fit the window to the card's content height.
/// Ignored in dock mode so it can never shrink the workspace panel.
pub fn fit_auth(app: &AppHandle, height: f64) {
    #[cfg(debug_assertions)]
    eprintln!(
        "[fit_auth] requested height={height} mode={}",
        PANEL_MODE.load(Ordering::SeqCst)
    );
    if PANEL_MODE.load(Ordering::SeqCst) != 1 {
        return;
    }
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };
    let mut h = height.clamp(AUTH_MIN_H, AUTH_MAX_H);
    // Never taller than the monitor (small laptop screens).
    if let Ok(Some(m)) = panel.current_monitor() {
        let sc = m.scale_factor().max(0.5);
        h = h.min(m.size().height as f64 / sc - 40.0).max(AUTH_MIN_H);
    }
    let _ = panel.set_size(LogicalSize::new(AUTH_W, h));
    let _ = panel.center();
    if AUTH_PENDING_SHOW.swap(false, Ordering::SeqCst) {
        let _ = panel.show();
        let _ = panel.set_focus();
    }
}

pub(crate) fn compute_island_geometry(
    width: f64,
    height: f64,
    r: Rect,
    sc: f64,
) -> (i32, i32, i32, i32) {
    let sc = sc.max(0.5);
    let cw = width
        .clamp(40.0, 940.0)
        .min((r.w as f64 / sc - 16.0).max(40.0));
    let ch = height
        .clamp(24.0, 780.0)
        .min((r.h as f64 / sc - 48.0).max(24.0));
    let nw = (cw * sc).round().max(40.0) as i32;
    let nh = (ch * sc).round().max(24.0) as i32;
    let x = r.x + (r.w - nw) / 2;
    let y = r.y;
    (x, y, nw, nh)
}

#[cfg(test)]
mod tests {
    use super::{compute_island_geometry, Rect};

    #[test]
    fn island_geometry_single_monitor_and_dpi_scales() {
        // 1366x768 @ 100%
        let (x, y, nw, nh) = compute_island_geometry(
            200.0,
            66.0,
            Rect {
                x: 0,
                y: 0,
                w: 1366,
                h: 768,
            },
            1.0,
        );
        assert_eq!((nw, nh), (200, 66));
        assert_eq!((x, y), ((1366 - 200) / 2, 0));

        // 1920x1080 @ 125%
        let (x, y, nw, nh) = compute_island_geometry(
            600.0,
            500.0,
            Rect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080,
            },
            1.25,
        );
        assert_eq!((nw, nh), (750, 625));
        assert_eq!((x, y), ((1920 - 750) / 2, 0));

        // 3840x2160 @ 150% & 200%
        let (x150, _, nw150, nh150) = compute_island_geometry(
            600.0,
            500.0,
            Rect {
                x: 0,
                y: 0,
                w: 3840,
                h: 2160,
            },
            1.5,
        );
        assert_eq!((nw150, nh150), (900, 750));
        assert_eq!(x150, (3840 - 900) / 2);

        let (x200, _, nw200, nh200) = compute_island_geometry(
            600.0,
            500.0,
            Rect {
                x: 0,
                y: 0,
                w: 3840,
                h: 2160,
            },
            2.0,
        );
        assert_eq!((nw200, nh200), (1200, 1000));
        assert_eq!(x200, (3840 - 1200) / 2);
    }

    #[test]
    fn island_geometry_multi_monitor_and_clamping() {
        // Left monitor (negative X)
        let (x, y, nw, _) = compute_island_geometry(
            200.0,
            66.0,
            Rect {
                x: -1920,
                y: 0,
                w: 1920,
                h: 1080,
            },
            1.0,
        );
        assert_eq!(x, -1920 + (1920 - nw) / 2);
        assert_eq!(y, 0);

        // Top monitor (negative Y)
        let (x, y, nw, _) = compute_island_geometry(
            200.0,
            66.0,
            Rect {
                x: 0,
                y: -1080,
                w: 1920,
                h: 1080,
            },
            1.0,
        );
        assert_eq!(x, (1920 - nw) / 2);
        assert_eq!(y, -1080);

        // Oversized request on small 1024x600 @ 100% must stay inside monitor bounds
        let (x, y, nw, nh) = compute_island_geometry(
            940.0,
            780.0,
            Rect {
                x: 1920,
                y: 0,
                w: 1024,
                h: 600,
            },
            1.0,
        );
        assert!(nw <= 1024 - 16);
        assert!(nh <= 600 - 48);
        assert!(x >= 1920);
        assert_eq!(y, 0);
    }
}

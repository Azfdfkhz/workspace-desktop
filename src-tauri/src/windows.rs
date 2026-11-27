//! Bubble (always alive, tiny) and panel (created on demand, destroyed on close to free RAM).
use crate::state::{AppState, Pos};
use serde_json::json;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

static MOVE_GEN: AtomicU64 = AtomicU64::new(0);
const PANEL_W: f64 = 1040.0;
const PANEL_H: f64 = 720.0;
const AUTH_W: f64 = 480.0;
const AUTH_H: f64 = 680.0;
const BUBBLE_W: f64 = 220.0;
const BUBBLE_H: f64 = 64.0;

pub fn create_bubble(app: &AppHandle) -> tauri::Result<()> {
    let st = app.state::<AppState>();
    let (saved, visible) = {
        let s = st.settings.lock().unwrap();
        (s.bubble_pos.clone(), s.bubble_visible)
    };
    let win = WebviewWindowBuilder::new(app, "bubble", WebviewUrl::App("bubble.html".into()))
        .title("Workspace")
        .inner_size(BUBBLE_W, BUBBLE_H)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()?;

    let monitors = app.available_monitors().unwrap_or_default();
    let on_screen = |p: &Pos| {
        monitors.iter().any(|m| {
            let (mx, my) = (m.position().x, m.position().y);
            let (mw, mh) = (m.size().width as i32, m.size().height as i32);
            let scale = m.scale_factor();
            p.x >= mx
                && p.y >= my
                && p.x + (BUBBLE_W * scale) as i32 <= mx + mw
                && p.y + (BUBBLE_H * scale) as i32 <= my + mh
        })
    };
    let pos = match saved {
        Some(p) if on_screen(&p) => Some(p),
        _ => app.primary_monitor().ok().flatten().map(|m| {
            let sc = m.scale_factor();
            Pos {
                x: m.position().x + m.size().width as i32 - (BUBBLE_W * sc + 24.0 * sc) as i32,
                y: m.position().y + m.size().height as i32 - (180.0 * sc) as i32,
            }
        }),
    };
    if let Some(p) = pos {
        let _ = win.set_position(PhysicalPosition::new(p.x, p.y));
    }

    let a = app.clone();
    win.on_window_event(move |ev| {
        if let WindowEvent::Moved(p) = ev {
            let generation = MOVE_GEN.fetch_add(1, Ordering::SeqCst) + 1;
            let (x, y) = (p.x, p.y);
            let a2 = a.clone();
            // Debounce: persist only after the drag settles.
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(600)).await;
                if MOVE_GEN.load(Ordering::SeqCst) == generation {
                    let st = a2.state::<AppState>();
                    st.settings.lock().unwrap().bubble_pos = Some(Pos { x, y });
                    st.save_settings();
                }
            });
        }
    });
    if visible {
        win.show()?;
    }
    Ok(())
}

pub fn set_bubble_visible(app: &AppHandle, visible: bool) {
    if let Some(w) = app.get_webview_window("bubble") {
        let _ = if visible { w.show() } else { w.hide() };
    }
    let st = app.state::<AppState>();
    st.settings.lock().unwrap().bubble_visible = visible;
    st.save_settings();
}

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
    let win = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App(url.into()))
        .title("Workspace")
        .inner_size(w, h)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .min_inner_size(480.0, 560.0)
        .visible(false)
        .build()?;
    apply_mode(app, if auth { "auth" } else { "dock" });
    win.show()?;
    let _ = win.set_focus();
    Ok(())
}

/// Hide the panel without destroying its webview or session state.
pub fn minimize_panel(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.hide();
    }
}

pub fn close_panel(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.destroy();
    }
}

pub fn toggle_panel(app: &AppHandle) {
    if panel_visible(app) {
        close_panel(app);
    } else {
        let _ = open_panel(app, None);
    }
}

/// Global shortcut: make sure the bubble is visible, then toggle the panel.
pub fn shortcut_toggle(app: &AppHandle) {
    let hidden = app
        .get_webview_window("bubble")
        .map(|w| !w.is_visible().unwrap_or(true))
        .unwrap_or(false);
    if hidden {
        set_bubble_visible(app, true);
    }
    toggle_panel(app);
}

pub fn apply_mode(app: &AppHandle, mode: &str) {
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };
    if mode == "auth" {
        let _ = panel.set_size(LogicalSize::new(AUTH_W, AUTH_H));
        let _ = panel.center();
        return;
    }
    let _ = panel.set_size(LogicalSize::new(PANEL_W, PANEL_H));
    let Some(bubble) = app.get_webview_window("bubble") else {
        let _ = panel.center();
        return;
    };
    let (Ok(bp), Ok(bs)) = (bubble.outer_position(), bubble.outer_size()) else {
        let _ = panel.center();
        return;
    };
    let Ok(Some(mon)) = bubble.current_monitor() else {
        let _ = panel.center();
        return;
    };
    let sc = panel.scale_factor().unwrap_or(1.0);
    let (pw, ph) = ((PANEL_W * sc) as i32, (PANEL_H * sc) as i32);
    let gap = (8.0 * sc) as i32;
    let (mx, my) = (mon.position().x, mon.position().y);
    let (mw, mh) = (mon.size().width as i32, mon.size().height as i32);
    let bubble_on_right = bp.x + bs.width as i32 / 2 > mx + mw / 2;
    let mut x = if bubble_on_right {
        bp.x - pw - gap
    } else {
        bp.x + bs.width as i32 + gap
    };
    let mut y = bp.y + bs.height as i32 - ph;
    x = x.clamp(mx, (mx + mw - pw).max(mx));
    y = y.clamp(my, (my + mh - ph).max(my));
    let _ = panel.set_position(PhysicalPosition::new(x, y));
}

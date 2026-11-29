//! Global shortcuts (toggle / quick create / lock). Wayland support is not assumed.
use crate::state::{AppState, ShortcutsCfg};
use serde_json::{json, Value};
use std::str::FromStr;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const ACTIONS: [&str; 5] = [
    "toggle",
    "quick_create",
    "lock",
    "open_app",
    "close_floating",
];

fn entry<'a>(c: &'a ShortcutsCfg, a: &str) -> &'a crate::state::ShortcutCfg {
    match a {
        "toggle" => &c.toggle,
        "quick_create" => &c.quick_create,
        "lock" => &c.lock,
        "open_app" => &c.open_app,
        _ => &c.close_floating,
    }
}

pub fn run_action(app: &AppHandle, action: &str) {
    match action {
        "toggle" => crate::windows::shortcut_toggle_island(app),
        "quick_create" => crate::windows::shortcut_quick_create(app),
        "lock" => crate::commands::do_lock(app),
        "open_app" => {
            let _ = crate::windows::open_panel(app, None);
        }
        "close_floating" => crate::windows::set_bubble_visible(app, false),
        _ => {}
    }
}

/// Re-registers all shortcuts. Returns [{action, ok, error?}].
pub fn apply(app: &AppHandle, cfg: &ShortcutsCfg) -> Vec<Value> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut out = Vec::new();
    let mut used: Vec<(String, String)> = Vec::new();
    for a in ACTIONS {
        let e = entry(cfg, a);
        if !e.enabled {
            out.push(json!({ "action": a, "ok": true }));
            continue;
        }
        let sc = match Shortcut::from_str(&e.key) {
            Ok(s) => s,
            Err(err) => {
                out.push(json!({ "action": a, "ok": false, "error": format!("Format shortcut tidak valid: {err}") }));
                continue;
            }
        };
        let id = sc.to_string();
        if let Some((other, _)) = used.iter().find(|(_, i)| *i == id) {
            out.push(json!({ "action": a, "ok": false, "error": format!("Bentrok dengan shortcut '{other}'") }));
            continue;
        }
        let action = a.to_string();
        let res = gs.on_shortcut(sc, move |app, _s, ev| {
            if ev.state() == ShortcutState::Pressed {
                run_action(app, &action);
            }
        });
        match res {
            Ok(_) => {
                used.push((a.to_string(), id));
                out.push(json!({ "action": a, "ok": true }));
            }
            Err(err) => out.push(json!({ "action": a, "ok": false, "error": format!("Gagal didaftarkan (mungkin dipakai aplikasi lain): {err}") })),
        }
    }
    let st = app.state::<AppState>();
    *st.shortcut_results.lock().unwrap() = out
        .iter()
        .map(|v| {
            (
                v["action"].as_str().unwrap_or("").to_string(),
                v["ok"].as_bool().unwrap_or(false),
                v["error"].as_str().map(|s| s.to_string()),
            )
        })
        .collect();
    out
}

pub fn test(app: &AppHandle, key: &str) -> Value {
    let sc = match Shortcut::from_str(key) {
        Ok(s) => s,
        Err(e) => return json!({ "ok": false, "error": format!("Format tidak valid: {e}") }),
    };
    let gs = app.global_shortcut();
    if gs.is_registered(sc) {
        return json!({ "ok": true });
    }
    match gs.register(sc) {
        Ok(_) => {
            let _ = gs.unregister(sc);
            json!({ "ok": true })
        }
        Err(e) => json!({ "ok": false, "error": format!("Tidak dapat didaftarkan: {e}") }),
    }
}

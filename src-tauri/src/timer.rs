//! Timer Focus — heartbeat + idle guard. Server side: website migrations 0011 + 0013, routes `/api/desktop/timer*`.
//!
//! The panel WebView is destroyed when it is closed, so the heartbeat cannot live in React: this loop runs in
//! Rust for as long as the app runs. Every 60 s, while a session is running, it POSTs `timer/heartbeat`
//! with `active = true` only when the user touched mouse/keyboard within `rules.active_window_seconds` (OS idle time).
//! The server closes forgotten sessions by itself (30 min without signal, 4 h without confirmation).
//!
//! "Masih mengerjakan?" (website rule `ask_after_minutes`, 90): when the user comes back from an idle spell at least that long,
//! we stop confirming automatically (heartbeats go out with `active = false`) and raise `time-idle-return` until the UI answers
//! ("Masih dikerjakan" -> POST heartbeat active:true, then `time_idle_clear`; "Jeda sejak HH.MM" -> `timer/pause {at}`).
//!
//! Idle detection is Windows-only (GetLastInputInfo). Elsewhere the OS idle time is unknown and we report `active = true`.
use crate::{api, state::{now, AppState}};
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const TICK_SECS: u64 = 60;

/// Rules default to the website's constants and are overwritten by `GET timer` -> `rules` (never hard-code them elsewhere).
static ACTIVE_WITHIN_SECS: AtomicU64 = AtomicU64::new(300);
static ASK_AFTER_SECS: AtomicU64 = AtomicU64::new(90 * 60);

/// A session is running on the server (set by the UI via `time_track`, or by the first probe after login).
static RUNNING: AtomicBool = AtomicBool::new(false);
/// `GET timer` was read once since the last login.
static PROBED: AtomicBool = AtomicBool::new(false);
/// Epoch seconds when the current idle spell began (0 = user is active).
static IDLE_SINCE: AtomicI64 = AtomicI64::new(0);
/// Epoch seconds of the last activity before the user came back from a long idle spell (0 = nothing pending).
static IDLE_RETURN: AtomicI64 = AtomicI64::new(0);

#[cfg(windows)]
fn os_idle_secs() -> Option<u64> {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut li = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    // SAFETY: `li` is a valid, correctly sized LASTINPUTINFO; both calls only read system state.
    unsafe {
        if GetLastInputInfo(&mut li) == 0 {
            return None;
        }
        Some((GetTickCount().wrapping_sub(li.dwTime) / 1000) as u64)
    }
}
#[cfg(not(windows))]
fn os_idle_secs() -> Option<u64> {
    None
}

fn read_rules(v: &serde_json::Value) {
    if let Some(s) = v["rules"]["active_window_seconds"].as_u64() {
        ACTIVE_WITHIN_SECS.store(s.max(30), Ordering::SeqCst);
    }
    if let Some(m) = v["rules"]["ask_after_minutes"].as_u64() {
        ASK_AFTER_SECS.store(m.max(1) * 60, Ordering::SeqCst);
    }
}

fn set_running(app: &AppHandle, running: bool) {
    let prev = RUNNING.swap(running, Ordering::SeqCst);
    if !running {
        IDLE_SINCE.store(0, Ordering::SeqCst);
        IDLE_RETURN.store(0, Ordering::SeqCst);
    }
    if prev != running {
        let _ = app.emit("time-changed", json!({ "running": running }));
    }
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(TICK_SECS)).await;
            tick(&app).await;
        }
    });
}

async fn tick(app: &AppHandle) {
    if app.state::<AppState>().phase() != "ready" {
        PROBED.store(false, Ordering::SeqCst);
        RUNNING.store(false, Ordering::SeqCst);
        IDLE_SINCE.store(0, Ordering::SeqCst);
        IDLE_RETURN.store(0, Ordering::SeqCst);
        return;
    }
    // One read after login, so a session that survived an app restart keeps getting heartbeats (and we learn the rules).
    if !PROBED.load(Ordering::SeqCst) {
        match api::authed(app, "GET", "/api/desktop/timer", None).await {
            Ok(v) => {
                read_rules(&v);
                set_running(app, v["active"].is_object());
                PROBED.store(true, Ordering::SeqCst);
            }
            // Server without the timer route: stop probing until the next login.
            Err(e) if e.code == "not_found" => PROBED.store(true, Ordering::SeqCst),
            Err(_) => return, // offline / transient: retry next tick
        }
    }
    if !RUNNING.load(Ordering::SeqCst) {
        return;
    }

    let idle = os_idle_secs();
    let window = ACTIVE_WITHIN_SECS.load(Ordering::SeqCst);
    let mut active = idle.map_or(true, |s| s < window);
    if let Some(s) = idle {
        if s >= window {
            // Idle spell started at the last input, i.e. `now - idle`.
            let _ = IDLE_SINCE.compare_exchange(0, now() - s as i64, Ordering::SeqCst, Ordering::SeqCst);
        } else {
            let since = IDLE_SINCE.swap(0, Ordering::SeqCst);
            if since > 0 && (now() - since) as u64 >= ASK_AFTER_SECS.load(Ordering::SeqCst) {
                IDLE_RETURN.store(since, Ordering::SeqCst);
                let _ = app.emit("time-idle-return", json!({ "since": since }));
            }
        }
    }
    // Until the user answers "Masih mengerjakan?", do not confirm activity for them.
    if IDLE_RETURN.load(Ordering::SeqCst) > 0 {
        active = false;
    }

    let body = json!({ "active": active });
    if let Ok(v) = api::authed(app, "POST", "/api/desktop/timer/heartbeat", Some(&body)).await {
        // `open:false` = the server closed the session (idle / 4 h limit): tell the UI to re-read.
        if v["open"].as_bool() == Some(false) {
            set_running(app, false);
        }
    }
}

/// The UI tells Rust whether a session is running after every state read / action.
#[tauri::command]
pub fn time_track(running: bool) {
    PROBED.store(true, Ordering::SeqCst);
    RUNNING.store(running, Ordering::SeqCst);
    if !running {
        IDLE_SINCE.store(0, Ordering::SeqCst);
        IDLE_RETURN.store(0, Ordering::SeqCst);
    }
}

/// Epoch seconds of the last activity before the user returned from a long idle spell, while the question is still open.
#[tauri::command]
pub fn time_idle_pending() -> Option<i64> {
    let v = IDLE_RETURN.load(Ordering::SeqCst);
    (v > 0).then_some(v)
}

/// The user answered; heartbeats may confirm activity again.
#[tauri::command]
pub fn time_idle_clear() {
    IDLE_RETURN.store(0, Ordering::SeqCst);
}

/// Broadcast `time-changed` to every window after a start / pause / break / stop, so the island re-reads the state.
#[tauri::command]
pub fn time_notify(app: AppHandle) {
    let _ = app.emit("time-changed", json!({ "running": RUNNING.load(Ordering::SeqCst) }));
}

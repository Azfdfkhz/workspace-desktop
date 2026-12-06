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
//! Idle detection: Windows GetLastInputInfo; macOS `ioreg` (HIDIdleTime); Linux `xprintidle` (X11) or the Mutter/Muffin IdleMonitor over D-Bus
//! (GNOME, Cinnamon/Linux Mint). When none is available the OS idle time is unknown and we report `active = true` (the website's 4-hour limit then never fires).
use crate::{
    api,
    state::{now, AppState},
};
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
/// `GET timer` was read once since the last login (for running state AND server rules).
static PROBED: AtomicBool = AtomicBool::new(false);
static RULES_LOADED: AtomicBool = AtomicBool::new(false);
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
/// Linux / macOS: no extra crate (the build must stay small and offline-friendly), so ask the OS through its own tools.
/// The method that worked once is remembered (`IDLE_METHOD`), so a missing tool is not spawned every minute.
#[cfg(not(windows))]
fn os_idle_secs() -> Option<u64> {
    use std::process::{Command, Stdio};
    const NONE: u8 = 0;
    const UNKNOWN: u8 = 255;
    static IDLE_METHOD: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(UNKNOWN);

    fn run(cmd: &str, args: &[&str]) -> Option<String> {
        let out = Command::new(cmd)
            .args(args)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()?;
        out.status
            .success()
            .then(|| String::from_utf8_lossy(&out.stdout).to_string())
    }
    // 1 = macOS ioreg (nanoseconds), 2 = xprintidle (milliseconds, X11), 3 = Mutter/Muffin IdleMonitor over D-Bus (milliseconds; GNOME, Cinnamon, also Wayland)
    fn try_method(m: u8) -> Option<u64> {
        match m {
            1 => {
                let t = run("ioreg", &["-c", "IOHIDSystem"])?;
                let line = t.lines().find(|l| l.contains("HIDIdleTime"))?;
                let ns: u64 = line.rsplit('=').next()?.trim().parse().ok()?;
                Some(ns / 1_000_000_000)
            }
            2 => {
                let ms: u64 = run("xprintidle", &[])?.trim().parse().ok()?;
                Some(ms / 1000)
            }
            3 => {
                let t = run(
                    "gdbus",
                    &[
                        "call",
                        "--session",
                        "--dest",
                        "org.gnome.Mutter.IdleMonitor",
                        "--object-path",
                        "/org/gnome/Mutter/IdleMonitor/Core",
                        "--method",
                        "org.gnome.Mutter.IdleMonitor.GetIdletime",
                    ],
                )?;
                // "(uint64 123456,)"
                let digits: String = t
                    .split("uint64")
                    .nth(1)?
                    .chars()
                    .skip_while(|c| !c.is_ascii_digit())
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                Some(digits.parse::<u64>().ok()? / 1000)
            }
            _ => None,
        }
    }

    let known = IDLE_METHOD.load(Ordering::Relaxed);
    if known == NONE {
        return None;
    }
    if known != UNKNOWN {
        return try_method(known); // a transient failure just reads as "unknown" for this tick
    }
    let order: &[u8] = if cfg!(target_os = "macos") {
        &[1]
    } else {
        &[2, 3]
    };
    for &m in order {
        if let Some(v) = try_method(m) {
            IDLE_METHOD.store(m, Ordering::Relaxed);
            return Some(v);
        }
    }
    IDLE_METHOD.store(NONE, Ordering::Relaxed); // nothing available: report "unknown" (= active) from now on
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
        RULES_LOADED.store(false, Ordering::SeqCst);
        RUNNING.store(false, Ordering::SeqCst);
        IDLE_SINCE.store(0, Ordering::SeqCst);
        IDLE_RETURN.store(0, Ordering::SeqCst);
        return;
    }
    // One read after login, so a session that survived an app restart keeps getting heartbeats and we learn the server rules.
    if !PROBED.load(Ordering::SeqCst) || !RULES_LOADED.load(Ordering::SeqCst) {
        match api::authed(app, "GET", "/api/desktop/timer", None).await {
            Ok(v) => {
                read_rules(&v);
                RULES_LOADED.store(true, Ordering::SeqCst);
                set_running(app, v["active"].is_object());
                PROBED.store(true, Ordering::SeqCst);
            }
            // Server without the timer route: stop probing until the next login.
            Err(e) if e.code == "not_found" => {
                PROBED.store(true, Ordering::SeqCst);
                RULES_LOADED.store(true, Ordering::SeqCst);
            }
            Err(_) => {
                if !PROBED.load(Ordering::SeqCst) {
                    return; // offline / transient before first probe: retry next tick
                }
            }
        }
    }
    if !RUNNING.load(Ordering::SeqCst) {
        return;
    }

    // Spawning `xprintidle` / `gdbus` / `ioreg` blocks briefly: keep it off the async worker.
    let idle = tauri::async_runtime::spawn_blocking(os_idle_secs)
        .await
        .ok()
        .flatten();
    let window = ACTIVE_WITHIN_SECS.load(Ordering::SeqCst);
    let mut active = idle.map_or(true, |s| s < window);
    if let Some(s) = idle {
        if s >= window {
            // Idle spell started at the last input, i.e. `now - idle`.
            let _ = IDLE_SINCE.compare_exchange(
                0,
                now() - s as i64,
                Ordering::SeqCst,
                Ordering::SeqCst,
            );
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
    let _ = app.emit(
        "time-changed",
        json!({ "running": RUNNING.load(Ordering::SeqCst) }),
    );
}

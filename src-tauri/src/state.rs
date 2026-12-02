//! Shared application state, settings/security persistence, redacted log ring buffer.
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex as AsyncMutex;

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// ---------- errors ----------
#[derive(Debug, Clone, Serialize)]
pub struct CmdError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seconds: Option<u64>,
    /// Wrong-PIN attempts left before the temporary lockout (only set by `security::on_failure`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remaining: Option<u32>,
}
impl CmdError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        CmdError {
            code: code.into(),
            message: message.into(),
            seconds: None,
            remaining: None,
        }
    }
    pub fn internal(e: impl std::fmt::Display) -> Self {
        CmdError::new("internal", e.to_string())
    }
}
pub type CmdResult<T> = Result<T, CmdError>;

// ---------- settings ----------
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ShortcutCfg {
    pub key: String,
    pub enabled: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ShortcutsCfg {
    pub toggle: ShortcutCfg,
    pub quick_create: ShortcutCfg,
    pub lock: ShortcutCfg,
    pub open_app: ShortcutCfg,
    pub close_floating: ShortcutCfg,
}
impl Default for ShortcutCfg {
    fn default() -> Self {
        ShortcutCfg {
            key: String::new(),
            enabled: true,
        }
    }
}
impl Default for ShortcutsCfg {
    fn default() -> Self {
        ShortcutsCfg {
            toggle: ShortcutCfg {
                key: "Ctrl+Home".into(),
                enabled: true,
            },
            quick_create: ShortcutCfg {
                key: "Ctrl+Shift+N".into(),
                enabled: true,
            },
            lock: ShortcutCfg {
                key: "Ctrl+Shift+L".into(),
                enabled: true,
            },
            open_app: ShortcutCfg {
                key: "Ctrl+Shift+O".into(),
                enabled: false,
            },
            close_floating: ShortcutCfg {
                key: "Ctrl+Shift+W".into(),
                enabled: false,
            },
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pos {
    pub x: i32,
    pub y: i32,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

/// Dynamic Island preferences (PRD FR-07). Every field defaults, so an old settings.json stays valid.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct IslandCfg {
    /// "auto" | "compact"
    pub behavior: String,
    pub show_clock: bool,
    pub show_task_indicator: bool,
    pub show_notification_count: bool,
    pub animation_enabled: bool,
    pub expand_on_hover: bool,
    pub clock_24h: bool,
    /// "island" (capsule, top center) | "bubble" (round floating bubble). PRD FR-031.
    pub display_mode: String,
    /// Keep the island above other windows (PRD FR-034).
    pub always_on_top: bool,
    /// Collapse the task center automatically when the pointer is away (PRD FR-035).
    pub auto_collapse: bool,
    /// Seconds without interaction before auto-collapse (clamped 3..=120).
    pub auto_collapse_delay: u32,
    /// 0.4..=1.0 (PRD FR-036).
    pub opacity: f64,
    /// Size of the expanded task center in logical px (PRD FR-033).
    pub expanded_width: u32,
    pub expanded_height: u32,
    /// Hide the idle capsule until the pointer is over it (only the tray/hover reveals it).
    pub stealth: bool,
}
impl IslandCfg {
    /// Keep hand-edited / future values inside sane bounds.
    pub fn sanitize(&mut self) {
        if self.display_mode != "bubble" {
            self.display_mode = "island".into();
        }
        if self.behavior != "compact" {
            self.behavior = "auto".into();
        }
        self.auto_collapse_delay = self.auto_collapse_delay.clamp(3, 120);
        self.opacity = if self.opacity.is_finite() {
            self.opacity.clamp(0.4, 1.0)
        } else {
            1.0
        };
        self.expanded_width = self.expanded_width.clamp(440, 900);
        self.expanded_height = self.expanded_height.clamp(360, 720);
    }
}
impl Default for IslandCfg {
    fn default() -> Self {
        IslandCfg {
            behavior: "auto".into(),
            show_clock: true,
            show_task_indicator: true,
            show_notification_count: true,
            animation_enabled: true,
            expand_on_hover: true,
            clock_24h: true,
            display_mode: "island".into(),
            always_on_top: true,
            auto_collapse: true,
            auto_collapse_delay: 20,
            opacity: 1.0,
            expanded_width: 580,
            expanded_height: 540,
            stealth: false,
        }
    }
}

/// Panel geometry in physical pixels (PRD FR-02C). Written by Rust only.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WindowCfg {
    pub position: Option<Pos>,
    pub size: Option<Size>,
    pub snap_enabled: bool,
    pub last_monitor: Option<String>,
}
impl Default for WindowCfg {
    fn default() -> Self {
        WindowCfg {
            position: None,
            size: None,
            snap_enabled: true,
            last_monitor: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub server_url: Option<String>,
    pub theme: String,
    pub bubble_pos: Option<Pos>,
    pub bubble_visible: bool,
    pub start_expanded: bool,
    pub notif_show_detail: bool,
    pub shortcuts: ShortcutsCfg,
    pub island: IslandCfg,
    pub window: WindowCfg,
}
impl Default for Settings {
    fn default() -> Self {
        Settings {
            server_url: None,
            theme: "system".into(),
            bubble_pos: None,
            bubble_visible: true,
            start_expanded: false,
            notif_show_detail: false,
            shortcuts: ShortcutsCfg::default(),
            island: IslandCfg::default(),
            window: WindowCfg::default(),
        }
    }
}

// ---------- security (hashes only, never plaintext) ----------
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Security {
    pub setup_done: bool,
    pub pw_hash: Option<String>,
    pub recovery_hash: Option<String>,
    pub fail_count: u32,
    pub lockout_until: i64,
}

// ---------- session (memory only) ----------
#[derive(Debug, Clone)]
pub struct Session {
    pub access: String,
    pub refresh: String,
    pub expires_at: i64,
}

pub struct AppState {
    pub dir: PathBuf,
    pub settings: Mutex<Settings>,
    pub security: Mutex<Security>,
    pub session: AsyncMutex<Option<Session>>,
    pub has_session: AtomicBool,
    pub me: Mutex<Option<Value>>,
    pub app_unlocked: AtomicBool,
    pub offline: AtomicBool,
    pub unread: AtomicU32,
    pub last_updated: AtomicI64,
    pub next_due: Mutex<Option<String>>,
    /// Initials (max 3) of people on the user's active tasks + how many more; never full names.
    pub island_people: Mutex<(Vec<String>, u32)>,
    /// Files/link dropped on the island, waiting for the user to pick a task (consumed by SubmitWork).
    pub pending_drop: Mutex<Value>,
    pub seeded: AtomicBool,
    pub notified: Mutex<HashSet<String>>,
    pub shortcut_results: Mutex<Vec<(String, bool, Option<String>)>>,
    pub logs: Mutex<VecDeque<String>>,
    pub http: reqwest::Client,
}

pub fn load_json<T: DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_json<T: Serialize>(path: &Path, v: &T) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(v).unwrap_or_default())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(tmp, path)
}

/// Removes anything that looks like a token / long secret before it reaches the log buffer.
pub fn redact(s: &str) -> String {
    s.split_whitespace()
        .map(|w| {
            let alnum = w
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
                .count();
            if w.starts_with("eyJ") || (w.len() > 40 && alnum * 10 > w.len() * 8) {
                "[redacted]"
            } else {
                w
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

impl AppState {
    pub fn new(dir: PathBuf, http: reqwest::Client) -> Self {
        let settings: Settings = load_json(&dir.join("settings.json"));
        let security: Security = load_json(&dir.join("security.json"));
        AppState {
            dir,
            settings: Mutex::new(settings),
            security: Mutex::new(security),
            session: AsyncMutex::new(None),
            has_session: AtomicBool::new(false),
            me: Mutex::new(None),
            app_unlocked: AtomicBool::new(false),
            offline: AtomicBool::new(false),
            unread: AtomicU32::new(0),
            last_updated: AtomicI64::new(0),
            next_due: Mutex::new(None),
            island_people: Mutex::new((Vec::new(), 0)),
            pending_drop: Mutex::new(Value::Null),
            seeded: AtomicBool::new(false),
            notified: Mutex::new(HashSet::new()),
            shortcut_results: Mutex::new(Vec::new()),
            logs: Mutex::new(VecDeque::with_capacity(256)),
            http,
        }
    }

    pub fn phase(&self) -> &'static str {
        if !self.security.lock().unwrap().setup_done {
            "setup"
        } else if !self.app_unlocked.load(Ordering::SeqCst) {
            "locked"
        } else if !self.has_session.load(Ordering::SeqCst) {
            "login"
        } else {
            "ready"
        }
    }

    pub fn log(&self, level: &str, msg: &str) {
        let line = format!("{} [{}] {}", now(), level, redact(msg));
        let mut l = self.logs.lock().unwrap();
        if l.len() >= 300 {
            l.pop_front();
        }
        l.push_back(line);
    }

    pub fn save_settings(&self) {
        let s = self.settings.lock().unwrap().clone();
        if let Err(e) = save_json(&self.dir.join("settings.json"), &s) {
            self.log("ERROR", &format!("save settings: {e}"));
        }
    }
    pub fn save_security(&self) {
        let s = self.security.lock().unwrap().clone();
        if let Err(e) = save_json(&self.dir.join("security.json"), &s) {
            self.log("ERROR", &format!("save security: {e}"));
        }
    }

    /// Island payload: counts and one timestamp only (PRD 8.5) - never task titles or tokens.
    /// Keys stay camelCase for the counts the existing bubble already consumed.
    pub fn bubble_payload(&self) -> Value {
        let phase = self.phase();
        let stats = if phase == "ready" {
            self.me.lock().unwrap().as_ref().map(|m| m["stats"].clone())
        } else {
            None
        };
        let n = |k: &str| stats.as_ref().and_then(|s| s[k].as_u64()).unwrap_or(0);
        let lu = self.last_updated.load(Ordering::SeqCst);
        json!({
            "locked": phase == "locked" || phase == "setup",
            "offline": self.offline.load(Ordering::SeqCst),
            "unread": self.unread.load(Ordering::SeqCst),
            "activeTasks": n("open"),
            "overdueTasks": n("overdue"),
            "inReview": n("in_review"),
            "revision": n("revision"),
            "nextDue": if phase == "ready" { self.next_due.lock().unwrap().clone() } else { None },
            "people": if phase == "ready" { self.island_people.lock().unwrap().0.clone() } else { Vec::new() },
            "peopleMore": if phase == "ready" { self.island_people.lock().unwrap().1 } else { 0 },
            "lastUpdated": if lu > 0 { Some(lu) } else { None },
            "phase": phase,
            "island": self.settings.lock().unwrap().island.clone(),
        })
    }
}

/// Push current state to every window (bubble badge, panel phase).
pub fn broadcast(app: &AppHandle, st: &AppState) {
    let _ = app.emit("bubble-state", st.bubble_payload());
    let _ = app.emit("phase-changed", json!({ "phase": st.phase() }));
}

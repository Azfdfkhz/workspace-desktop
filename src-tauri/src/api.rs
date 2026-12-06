//! HTTPS client for /api/desktop/*. The live session is in AppState.session (memory); the refresh token is also kept in the OS
//! credential store (vault.rs) and restored after the PIN is verified.
use crate::state::{broadcast, now, AppState, CmdError, CmdResult, Session};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager};

pub fn validate_server_url(raw: &str) -> CmdResult<String> {
    let mut u = url::Url::parse(raw.trim())
        .map_err(|_| CmdError::new("validation", "URL server tidak valid"))?;
    let host = u.host_str().unwrap_or("").to_string();
    let local = host == "localhost" || host == "127.0.0.1";
    match u.scheme() {
        "https" => {}
        "http" if local => {}
        _ => {
            return Err(CmdError::new(
                "validation",
                "Gunakan HTTPS (HTTP hanya diizinkan untuk localhost)",
            ))
        }
    }
    u.set_query(None);
    u.set_fragment(None);
    Ok(u.as_str().trim_end_matches('/').to_string())
}

fn set_offline(app: &AppHandle, st: &AppState, off: bool) {
    if st.offline.swap(off, Ordering::SeqCst) != off {
        broadcast(app, st);
    }
}

fn map_error(status: u16, body: &Value) -> CmdError {
    let code = body["error"]["code"]
        .as_str()
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            match status {
                401 => "unauthorized",
                403 => "forbidden",
                404 => "not_found",
                409 => "conflict",
                422 => "validation",
                _ => "server",
            }
            .to_string()
        });
    let msg = body["error"]["message"]
        .as_str()
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Server mengembalikan status {status}"));
    CmdError {
        code,
        message: msg,
        seconds: None,
        remaining: None,
    }
}

/// One HTTP call. `path` may include a query string. Never logs bodies or tokens.
pub async fn raw(
    app: &AppHandle,
    method: &str,
    path: &str,
    body: Option<&Value>,
    token: Option<&str>,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let base = st
        .settings
        .lock()
        .unwrap()
        .server_url
        .clone()
        .ok_or_else(|| CmdError::new("not_ready", "URL server belum diatur"))?;
    let m = reqwest::Method::from_bytes(method.to_uppercase().as_bytes())
        .map_err(|_| CmdError::new("validation", "Metode tidak valid"))?;
    let mut rb = st.http.request(m, format!("{base}{path}"));
    if let Some(t) = token {
        rb = rb.bearer_auth(t);
    }
    if let Some(b) = body {
        rb = rb.json(b);
    }
    let short = path.split('?').next().unwrap_or(path);
    let resp = match rb.send().await {
        Ok(r) => r,
        Err(e) => {
            set_offline(app, &st, true);
            st.log(
                "WARN",
                &format!(
                    "{method} {short} -> network error ({})",
                    if e.is_timeout() { "timeout" } else { "connect" }
                ),
            );
            return Err(CmdError::new(
                "network",
                "Tidak dapat terhubung ke server Workspace",
            ));
        }
    };
    set_offline(app, &st, false);
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let val: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    st.log("INFO", &format!("{method} {short} -> {}", status.as_u16()));
    if status.is_success() {
        Ok(val)
    } else {
        Err(map_error(status.as_u16(), &val))
    }
}

fn parse_session(v: &Value) -> Option<Session> {
    Some(Session {
        access: v["access_token"].as_str()?.to_string(),
        refresh: v["refresh_token"].as_str()?.to_string(),
        expires_at: v["expires_at"].as_i64().unwrap_or_else(|| now() + 3000),
    })
}

/// Forget the session everywhere: memory AND the remembered refresh token (sign-out, rejected token, local reset).
pub async fn clear_session(app: &AppHandle) {
    crate::vault::clear();
    clear_memory(app).await;
}

/// Forget the in-memory session only; the remembered token stays (used when restoring failed for a transient reason).
async fn clear_memory(app: &AppHandle) {
    let st = app.state::<AppState>();
    *st.session.lock().await = None;
    st.has_session.store(false, Ordering::SeqCst);
    *st.me.lock().unwrap() = None;
    st.unread.store(0, Ordering::SeqCst);
    st.seeded.store(false, Ordering::SeqCst);
    *st.next_due.lock().unwrap() = None;
    *st.island_people.lock().unwrap() = (Vec::new(), 0);
    *st.pending_drop.lock().unwrap() = serde_json::Value::Null;
    st.notified.lock().unwrap().clear();
    broadcast(app, &st);
}

/// Returns a usable access token, refreshing when near expiry or when `stale` was rejected.
async fn ensure_token(app: &AppHandle, stale: Option<&str>) -> CmdResult<String> {
    let st = app.state::<AppState>();
    let mut g = st.session.lock().await;
    let s = g
        .as_mut()
        .ok_or_else(|| CmdError::new("not_ready", "Belum login ke Workspace"))?;
    let rejected = stale.map(|t| t == s.access).unwrap_or(false);
    if !rejected && s.expires_at - now() > 60 {
        return Ok(s.access.clone());
    }
    let body = json!({ "refresh_token": s.refresh });
    match raw(app, "POST", "/api/desktop/auth/refresh", Some(&body), None).await {
        Ok(v) => match parse_session(&v) {
            Some(ns) => {
                crate::vault::save(&ns.refresh); // refresh tokens rotate: keep the stored one current
                *s = ns;
                Ok(s.access.clone())
            }
            None => Err(CmdError::new("server", "Respons refresh tidak valid")),
        },
        Err(e) if e.code == "network" => {
            if !rejected && s.expires_at > now() {
                Ok(s.access.clone())
            } else {
                Err(e)
            }
        }
        Err(_) => {
            drop(g);
            clear_session(app).await;
            let _ = app.emit("session-expired", json!({}));
            st.log("WARN", "sesi kedaluwarsa, login ulang diperlukan");
            Err(CmdError::new(
                "unauthorized",
                "Sesi berakhir. Silakan login kembali.",
            ))
        }
    }
}

/// Authenticated call with automatic refresh + one retry on 401. Refuses while the app is locked.
pub async fn authed(
    app: &AppHandle,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    if !st.app_unlocked.load(Ordering::SeqCst) {
        return Err(CmdError::new("app_locked", "Aplikasi terkunci"));
    }
    let token = ensure_token(app, None).await?;
    match raw(app, method, path, body, Some(&token)).await {
        Err(e) if e.code == "unauthorized" => {
            let t2 = ensure_token(app, Some(&token)).await?;
            raw(app, method, path, body, Some(&t2)).await
        }
        other => other,
    }
}

pub fn store_me(st: &AppState, me: &Value) {
    if let Some(u) = me["stats"]["unread"].as_u64() {
        st.unread.store(u as u32, Ordering::SeqCst);
    }
    *st.me.lock().unwrap() = Some(me.clone());
    st.last_updated.store(crate::state::now(), Ordering::SeqCst);
}

pub async fn fetch_me(app: &AppHandle) -> CmdResult<Value> {
    let me = authed(app, "GET", "/api/desktop/me", None).await?;
    let st = app.state::<AppState>();
    store_me(&st, &me);
    broadcast(app, &st);
    Ok(me)
}

/// Login via auth endpoint (password / otp verify), keep session in memory, return Me.
pub async fn login(app: &AppHandle, path: &str, body: Value) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    if !st.app_unlocked.load(Ordering::SeqCst) {
        return Err(CmdError::new("app_locked", "Aplikasi terkunci"));
    }
    let v = raw(app, "POST", path, Some(&body), None).await?;
    let s =
        parse_session(&v).ok_or_else(|| CmdError::new("server", "Respons login tidak valid"))?;
    crate::vault::save(&s.refresh);
    *st.session.lock().await = Some(s);
    st.has_session.store(true, Ordering::SeqCst);
    match fetch_me(app).await {
        Ok(me) => {
            st.log("INFO", "login Workspace berhasil");
            let a = app.clone();
            tauri::async_runtime::spawn(async move {
                crate::poller::poll_once(&a).await;
            });
            Ok(me)
        }
        Err(e) => {
            clear_session(app).await;
            Err(e)
        }
    }
}

/// After the PIN was verified: bring the remembered session back without asking for e-mail/OTP again.
/// Returns true when a session is active. Network trouble keeps the stored token (try again next unlock);
/// a rejected token deletes it (then the normal login screen follows).
pub async fn restore(app: &AppHandle) -> bool {
    let st = app.state::<AppState>();
    if st.has_session.load(Ordering::SeqCst) {
        return true;
    }
    let Some(refresh) = crate::vault::load() else { return false };
    let body = json!({ "refresh_token": refresh });
    let resp = tokio::time::timeout(
        std::time::Duration::from_secs(8),
        raw(app, "POST", "/api/desktop/auth/refresh", Some(&body), None),
    )
    .await;
    let s = match resp {
        Ok(Ok(v)) => match parse_session(&v) {
            Some(s) => s,
            None => return false,
        },
        Ok(Err(e)) if matches!(e.code.as_str(), "unauthorized" | "forbidden" | "validation") => {
            crate::vault::clear();
            st.log("INFO", "sesi tersimpan ditolak server, login ulang diperlukan");
            return false;
        }
        _ => {
            st.log("WARN", "sesi tersimpan belum bisa dipulihkan (jaringan/server)");
            return false;
        }
    };
    crate::vault::save(&s.refresh);
    *st.session.lock().await = Some(s);
    st.has_session.store(true, Ordering::SeqCst);
    match fetch_me(app).await {
        Ok(_) => {
            st.log("INFO", "sesi Workspace dipulihkan setelah PIN");
            let a = app.clone();
            tauri::async_runtime::spawn(async move {
                crate::poller::poll_once(&a).await;
            });
            true
        }
        Err(e) => {
            if e.code == "unauthorized" {
                crate::vault::clear();
            }
            clear_memory(app).await;
            false
        }
    }
}

/// Best-effort server sign-out, then wipe the in-memory session.
pub async fn logout(app: &AppHandle) {
    let st = app.state::<AppState>();
    let token = st.session.lock().await.as_ref().map(|s| s.access.clone());
    if let Some(t) = token {
        let _ = tokio::time::timeout(
            std::time::Duration::from_secs(4),
            raw(app, "POST", "/api/desktop/auth/logout", None, Some(&t)),
        )
        .await;
    }
    clear_session(app).await;
}

/// One chunk of a Google Drive upload (`PUT /api/desktop/drive-upload`): raw bytes, not JSON. An empty `data` asks the
/// server "how much have you received?" (used to resume after a dropped connection). Refreshes the token once on 401.
pub async fn drive_chunk(
    app: &AppHandle,
    upload_token: &str,
    start: u64,
    data: &[u8],
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    if !st.app_unlocked.load(Ordering::SeqCst) {
        return Err(CmdError::new("app_locked", "Aplikasi terkunci"));
    }
    let token = ensure_token(app, None).await?;
    match send_chunk(app, &token, upload_token, start, data).await {
        Err(e) if e.code == "unauthorized" => {
            let t2 = ensure_token(app, Some(&token)).await?;
            send_chunk(app, &t2, upload_token, start, data).await
        }
        other => other,
    }
}

async fn send_chunk(
    app: &AppHandle,
    token: &str,
    upload_token: &str,
    start: u64,
    data: &[u8],
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let base = st
        .settings
        .lock()
        .unwrap()
        .server_url
        .clone()
        .ok_or_else(|| CmdError::new("not_ready", "URL server belum diatur"))?;
    let resp = st
        .http
        .put(format!("{base}/api/desktop/drive-upload"))
        .bearer_auth(token)
        .header("x-upload-token", upload_token)
        .header("x-start", start.to_string())
        .header(reqwest::header::CONTENT_TYPE, "application/octet-stream")
        .timeout(std::time::Duration::from_secs(180))
        .body(data.to_vec())
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(_) => {
            set_offline(app, &st, true);
            return Err(CmdError::new("network", "Koneksi terputus saat upload"));
        }
    };
    set_offline(app, &st, false);
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let val: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    st.log("INFO", &format!("PUT drive-upload -> {}", status.as_u16()));
    if status.is_success() {
        Ok(val)
    } else {
        Err(map_error(status.as_u16(), &val))
    }
}

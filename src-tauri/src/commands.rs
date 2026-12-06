//! Tauri commands (contract section 2). Locking is enforced here in Rust, not in the UI.
use crate::{
    api, diagnostics, security,
    state::{broadcast, AppState, CmdError, CmdResult, Settings},
    windows,
};
use futures_util::stream;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

type St<'a> = State<'a, AppState>;
/// Supabase Storage bucket limit. Only the FALLBACK (Google Drive not connected) is bound by it; Drive uploads have no size limit.
const MAX_UPLOAD: u64 = 10 * 1024 * 1024;
/// Drive upload chunk: multiple of 256 KiB (Google rule) and under typical 4.5 MB hosting body limits (same as the website).
const DRIVE_CHUNK: u64 = 4 * 1024 * 1024;
const EXTS: &[&str] = &[
    "pdf", "png", "jpg", "jpeg", "webp", "gif", "txt", "md", "docx", "xlsx", "pptx",
];

fn ensure_unlocked(st: &AppState) -> CmdResult<()> {
    if st.app_unlocked.load(Ordering::SeqCst) {
        Ok(())
    } else {
        Err(CmdError::new("app_locked", "Aplikasi terkunci"))
    }
}

// ---------- phase / setup / lock ----------
#[tauri::command(rename_all = "snake_case")]
pub fn get_phase(st: St<'_>) -> Value {
    json!({
        "phase": st.phase(),
        "settings": st.settings.lock().unwrap().clone(),
        "lockout_seconds": security::lockout_remaining(&st),
        "me": if st.phase() == "ready" { st.me.lock().unwrap().clone() } else { None },
        // Last known identity, also while locked (lock screen user chip). Never contains tokens.
        "profile": st.me.lock().unwrap().as_ref().map(|m| json!({
            "display_name": m["user"]["display_name"],
            "email": m["user"]["email"],
            "workspace_name": m["workspace"]["name"],
            "role": m["role"],
        })),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn check_server(app: AppHandle, url: String) -> CmdResult<Value> {
    let clean = api::validate_server_url(&url)?;
    let st = app.state::<AppState>();
    let prev = st.settings.lock().unwrap().server_url.replace(clean);
    let (ok, _, msg) = diagnostics::ping(&app).await;
    if !ok {
        st.settings.lock().unwrap().server_url = prev; // do not keep an unreachable URL
        return Err(CmdError::new(
            "network",
            if msg.is_empty() {
                "Server tidak merespons".to_string()
            } else {
                msg
            },
        ));
    }
    st.settings.lock().unwrap().server_url = prev;
    Ok(json!({ "ok": true }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn setup_create_password(
    app: AppHandle,
    server_url: String,
    password: String,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let url = api::validate_server_url(&server_url)?;
    let code = security::set_credentials(&st, password).await?;
    st.settings.lock().unwrap().server_url = Some(url);
    st.save_settings();
    st.app_unlocked.store(true, Ordering::SeqCst);
    st.log("INFO", "setup selesai");
    broadcast(&app, &st);
    Ok(json!({ "recovery_code": code }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn unlock(app: AppHandle, password: String) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    security::check_password(&st, password).await?;
    st.app_unlocked.store(true, Ordering::SeqCst);
    // PIN is correct: restore the remembered Workspace session so no e-mail/OTP login is needed again.
    let _ = api::restore(&app).await;
    broadcast(&app, &st);
    Ok(json!({ "phase": st.phase() }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn recover_reset(
    app: AppHandle,
    recovery_code: String,
    new_password: String,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    security::validate_new_password(&new_password)?;
    security::check_recovery(&st, recovery_code).await?;
    let code = security::set_credentials(&st, new_password).await?; // one-time: new password + fresh code
    st.app_unlocked.store(true, Ordering::SeqCst);
    crate::vault::clear(); // PIN was lost: the remembered session is not carried over to the new PIN
    st.log("INFO", "PIN diatur ulang via recovery code");
    broadcast(&app, &st);
    Ok(json!({ "recovery_code": code }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn reset_local(app: AppHandle, credential: Option<String>) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let setup_done = st.security.lock().unwrap().setup_done;
    if setup_done && !st.app_unlocked.load(Ordering::SeqCst) {
        let cred = credential
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                CmdError::new(
                    "app_locked",
                    "Aplikasi terkunci — masukkan PIN atau Recovery Code untuk reset lokal",
                )
            })?;
        // Recovery codes contain '-' or exceed PIN length (8); route accordingly so valid recovery doesn't trip PIN lockout.
        let looks_like_recovery = cred.contains('-') || cred.len() > 8;
        if looks_like_recovery {
            if security::check_recovery(&st, cred.clone()).await.is_err() {
                security::check_password(&st, cred).await?;
            }
        } else if security::check_password(&st, cred.clone()).await.is_err() {
            security::check_recovery(&st, cred).await?;
        }
    }
    api::logout(&app).await;
    let _ = std::fs::remove_file(st.dir.join("security.json"));
    let _ = std::fs::remove_file(st.dir.join("settings.json"));
    *st.security.lock().unwrap() = Default::default();
    *st.settings.lock().unwrap() = Settings::default();
    st.app_unlocked.store(false, Ordering::SeqCst);
    st.log("WARN", "reset lokal dijalankan");
    let cfg = st.settings.lock().unwrap().shortcuts.clone();
    crate::shortcuts::apply(&app, &cfg);
    broadcast(&app, &st);
    Ok(json!({}))
}

pub fn do_lock(app: &AppHandle) {
    let st = app.state::<AppState>();
    if st.security.lock().unwrap().setup_done {
        st.app_unlocked.store(false, Ordering::SeqCst);
        st.log("INFO", "aplikasi dikunci");
        broadcast(app, &st);
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn lock_now(app: AppHandle) -> Value {
    do_lock(&app);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub async fn change_password(
    app: AppHandle,
    current: String,
    new_password: String,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    ensure_unlocked(&st)?;
    security::validate_new_password(&new_password)?;
    security::check_password(&st, current).await?;
    security::set_password_only(&st, new_password).await?;
    Ok(json!({}))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn regenerate_recovery(app: AppHandle, password: String) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    ensure_unlocked(&st)?;
    security::check_password(&st, password).await?;
    Ok(json!({ "recovery_code": security::new_recovery(&st).await? }))
}

// ---------- workspace auth ----------
#[tauri::command(rename_all = "snake_case")]
pub async fn ws_login_password(
    app: AppHandle,
    email: String,
    password: String,
) -> CmdResult<Value> {
    api::login(
        &app,
        "/api/desktop/auth/password",
        json!({ "email": email, "password": password }),
    )
    .await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ws_otp_send(app: AppHandle, email: String) -> CmdResult<Value> {
    ensure_unlocked(&app.state::<AppState>())?;
    api::raw(
        &app,
        "POST",
        "/api/desktop/auth/otp",
        Some(&json!({ "email": email })),
        None,
    )
    .await?;
    Ok(json!({}))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ws_otp_verify(app: AppHandle, email: String, token: String) -> CmdResult<Value> {
    api::login(
        &app,
        "/api/desktop/auth/verify",
        json!({ "email": email, "token": token }),
    )
    .await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ws_logout(app: AppHandle) -> CmdResult<Value> {
    api::logout(&app).await;
    Ok(json!({}))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn api_request(
    app: AppHandle,
    method: String,
    path: String,
    body: Option<Value>,
) -> CmdResult<Value> {
    let m = method.to_uppercase();
    if !["GET", "POST", "PATCH", "PUT", "DELETE"].contains(&m.as_str()) {
        return Err(CmdError::new("validation", "Metode tidak diizinkan"));
    }
    if !path.starts_with("/api/desktop/")
        || path.starts_with("/api/desktop/auth")
        || path.contains("..")
        || path.contains("//")
    {
        return Err(CmdError::new("forbidden", "Path tidak diizinkan"));
    }
    api::authed(&app, &m, &path, body.as_ref()).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn refresh_me(app: AppHandle) -> CmdResult<Value> {
    api::fetch_me(&app).await
}

// ---------- files ----------
fn ext_of(name: &str) -> String {
    name.rsplit('.').next().unwrap_or("").to_lowercase()
}

#[tauri::command(rename_all = "snake_case")]
pub async fn pick_file(app: AppHandle) -> CmdResult<Value> {
    ensure_unlocked(&app.state::<AppState>())?;
    let panel = app.get_webview_window("panel");
    let island = app.get_webview_window("bubble");
    if let Some(p) = &panel {
        let _ = p.set_always_on_top(false); // native dialog must not hide behind the panel
    }
    if let Some(b) = &island {
        let _ = b.set_always_on_top(false); // ... nor behind the expanded island
    }
    let a = app.clone();
    let picked =
        tauri::async_runtime::spawn_blocking(move || a.dialog().file().blocking_pick_file())
            .await
            .map_err(CmdError::internal)?;
    if let Some(p) = &panel {
        let _ = p.set_always_on_top(true);
    }
    if let Some(b) = &island {
        let top = app
            .state::<AppState>()
            .settings
            .lock()
            .unwrap()
            .island
            .always_on_top;
        let _ = b.set_always_on_top(top);
    }
    let Some(fp) = picked else {
        return Ok(Value::Null);
    };
    let path = fp.into_path().map_err(CmdError::internal)?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    // Any type and size: files go to Google Drive. Type/size limits only apply to the Storage fallback, checked at upload time.
    let meta = std::fs::metadata(&path).map_err(CmdError::internal)?;
    if !meta.is_file() {
        return Err(CmdError::new("validation", "Pilih file, bukan folder"));
    }
    Ok(json!({ "path": path.to_string_lossy(), "name": name, "size": meta.len() }))
}

/// Validate dropped paths exactly like `pick_file` (type, size, regular file). Max 10 entries.
fn validate_paths(paths: &[String]) -> (Vec<Value>, u32) {
    let mut files: Vec<Value> = Vec::new();
    let mut skipped = 0u32;
    for p in paths.iter().take(10) {
        let path = std::path::PathBuf::from(p);
        let name = path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        match std::fs::metadata(&path) {
            Ok(m) if m.is_file() && m.len() > 0 => {
                files
                    .push(json!({ "path": path.to_string_lossy(), "name": name, "size": m.len() }));
            }
            _ => skipped += 1,
        }
    }
    skipped += paths.len().saturating_sub(10) as u32;
    (files, skipped)
}

/// Dropped files for the expanded island (attachments): validated here, nothing is stored or opened.
#[tauri::command(rename_all = "snake_case")]
pub fn check_files(app: AppHandle, paths: Vec<String>) -> CmdResult<Value> {
    ensure_unlocked(&app.state::<AppState>())?;
    let (files, skipped) = validate_paths(&paths);
    Ok(json!({ "files": files, "skipped": skipped }))
}

/// Files/link dropped on the island: validate like `pick_file`, remember them, open the task list.
/// SubmitWork consumes them (pending_drop) so the user only has to choose the task.
#[tauri::command(rename_all = "snake_case")]
pub fn island_drop(app: AppHandle, paths: Vec<String>, link: Option<String>) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    ensure_unlocked(&st)?;
    let (files, skipped) = validate_paths(&paths);
    let link = link.map(|l| l.trim().to_string()).filter(|l| {
        (l.starts_with("http://") || l.starts_with("https://"))
            && l.len() <= 2048
            && !l.contains(char::is_whitespace)
    });
    if files.is_empty() && link.is_none() {
        return Err(CmdError::new(
            "validation",
            if skipped > 0 {
                "File tidak dapat dibaca (bukan file biasa atau kosong)"
            } else {
                "Tidak ada file atau tautan yang valid"
            },
        ));
    }
    let n = files.len();
    let has_link = link.is_some();
    *st.pending_drop.lock().unwrap() = json!({ "files": files, "link": link });
    windows::open_panel(&app, Some(("tasks".to_string(), None))).map_err(CmdError::internal)?;
    let _ = app.emit_to("panel", "drop-pending", json!({}));
    Ok(json!({ "files": n, "link": has_link, "skipped": skipped }))
}

#[tauri::command(rename_all = "snake_case")]
pub fn pending_drop(st: St<'_>) -> Value {
    st.pending_drop.lock().unwrap().clone()
}

#[tauri::command(rename_all = "snake_case")]
pub fn clear_pending_drop(app: AppHandle) -> Value {
    *app.state::<AppState>().pending_drop.lock().unwrap() = Value::Null;
    let _ = app.emit_to("panel", "drop-pending", json!({}));
    json!({})
}

const ALLOWED_STORAGE_SUFFIXES: &[&str] = &[
    ".amazonaws.com",
    ".r2.cloudflarestorage.com",
    ".storage.googleapis.com",
    ".supabase.co",
    ".supabase.in",
    ".blob.core.windows.net",
    ".digitaloceanspaces.com",
    ".backblazeb2.com",
];

fn is_disallowed_ip(host: &str) -> bool {
    let trimmed = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = trimmed.parse::<std::net::IpAddr>() {
        return match ip {
            std::net::IpAddr::V4(v4) => {
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_multicast()
            }
            std::net::IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_multicast()
                    || ((v6.segments()[0] & 0xfe00) == 0xfc00)
                    || ((v6.segments()[0] & 0xffc0) == 0xfe80)
            }
        };
    }
    false
}

pub(crate) fn validate_upload_url(raw: &str, server_url: Option<&str>) -> CmdResult<url::Url> {
    let u = url::Url::parse(raw.trim())
        .map_err(|_| CmdError::new("server", "upload_url tidak valid"))?;
    if !u.username().is_empty() || u.password().is_some() {
        return Err(CmdError::new(
            "server",
            "upload_url tidak boleh mengandung kredensial",
        ));
    }
    let host = u
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .filter(|h| !h.is_empty())
        .ok_or_else(|| CmdError::new("server", "upload_url tidak memiliki host"))?;

    let server_parsed = server_url.and_then(|s| url::Url::parse(s.trim()).ok());
    let server_host = server_parsed
        .as_ref()
        .and_then(|su| su.host_str().map(|h| h.to_ascii_lowercase()));
    let server_is_local = matches!(
        server_host.as_deref(),
        Some("localhost") | Some("127.0.0.1")
    );
    let upload_is_local = host == "localhost" || host == "127.0.0.1";

    match u.scheme() {
        "https" => {}
        "http" if server_is_local && upload_is_local => {}
        _ => {
            return Err(CmdError::new(
                "server",
                "upload_url ditolak: wajib menggunakan HTTPS",
            ))
        }
    }

    if !(server_is_local && upload_is_local) && is_disallowed_ip(&host) {
        return Err(CmdError::new(
            "server",
            "upload_url ditolak: host IP privat/lokal tidak diizinkan",
        ));
    }

    let same_as_server = server_host
        .as_deref()
        .is_some_and(|sh| host == sh || host.ends_with(&format!(".{sh}")));
    let known_storage = ALLOWED_STORAGE_SUFFIXES
        .iter()
        .any(|suf| host.ends_with(suf));
    if !same_as_server && !known_storage {
        return Err(CmdError::new(
            "server",
            "upload_url ditolak: host storage tidak diizinkan",
        ));
    }
    Ok(u)
}

/// Merge the destination (`task_id` or `folder_id`) with the per-request fields.
fn with_fields(target: &Value, extra: Value) -> Value {
    let mut out = target.clone();
    if let (Some(o), Some(e)) = (out.as_object_mut(), extra.as_object()) {
        for (k, v) in e {
            o.insert(k.clone(), v.clone());
        }
    }
    out
}

/// Resumable upload to Google Drive through the website (`/api/desktop/drive-upload`): no size limit.
/// Memory stays at one chunk (4 MB). A dropped connection is retried with back-off; before each retry the server is asked how much
/// Google already has, so nothing is sent twice. Returns the same `{ version_id, file_name }` as the Storage route.
async fn drive_upload(
    app: &AppHandle,
    task_id: &str,
    file: &mut tokio::fs::File,
    path: &str,
    name: &str,
    size: u64,
) -> CmdResult<Value> {
    let start = api::authed(
        app,
        "POST",
        "/api/desktop/drive-upload",
        Some(&json!({ "task_id": task_id, "file_name": name, "file_size": size })),
    )
    .await?;
    let token = start["token"]
        .as_str()
        .ok_or_else(|| CmdError::new("server", "Tiket upload tidak ada"))?
        .to_string();

    let progress = |sent: u64| {
        let _ = app.emit(
            "upload-progress",
            json!({ "path": path, "sent": sent.min(size), "total": size }),
        );
    };
    progress(0);
    let retryable = |c: &str| matches!(c, "network" | "server" | "drive_error");
    let mut offset: u64 = 0;
    let mut stalled = 0u32;
    let receipt = loop {
        let want = DRIVE_CHUNK.min(size - offset) as usize;
        let mut buf = vec![0u8; want];
        file.seek(std::io::SeekFrom::Start(offset))
            .await
            .map_err(|_| CmdError::new("validation", "File tidak dapat dibaca"))?;
        file.read_exact(&mut buf)
            .await
            .map_err(|_| CmdError::new("validation", "File berubah ukuran saat upload"))?;

        let mut attempt = 0u32;
        let result = loop {
            match api::drive_chunk(app, &token, offset, &buf).await {
                Ok(v) => break v,
                Err(e) if retryable(&e.code) && attempt < 5 => {
                    attempt += 1;
                    tokio::time::sleep(std::time::Duration::from_secs((1u64 << attempt).min(15)))
                        .await;
                    // The connection may have dropped after Google took the bytes: ask what it has.
                    if let Ok(q) = api::drive_chunk(app, &token, 0, &[]).await {
                        if q["done"].as_bool() == Some(true)
                            || q["next"].as_u64().is_some_and(|n| n != offset)
                        {
                            break q;
                        }
                    }
                }
                Err(e) => return Err(e),
            }
        };
        if result["done"].as_bool() == Some(true) {
            progress(size);
            break result["receipt"]
                .as_str()
                .ok_or_else(|| CmdError::new("server", "Server tidak mengirim bukti upload"))?
                .to_string();
        }
        let next = result["next"].as_u64().unwrap_or(offset).min(size);
        // Guard: if Google never advances, stop instead of looping forever.
        if next > offset {
            stalled = 0;
        } else {
            stalled += 1;
            if stalled > 5 {
                return Err(CmdError::new(
                    "server",
                    "Upload tidak maju. Coba lagi nanti.",
                ));
            }
        }
        offset = next;
        progress(offset);
    };

    api::authed(
        app,
        "POST",
        "/api/desktop/drive-upload/complete",
        Some(&json!({ "task_id": task_id, "receipt": receipt })),
    )
    .await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn upload_file(
    app: AppHandle,
    task_id: Option<String>,
    folder_id: Option<String>,
    path: String,
) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    ensure_unlocked(&st)?;
    // Destination: a task (submission / references) or a Google Drive folder (island "Kirim ke Folder Drive").
    let target = match (task_id.as_deref(), folder_id.as_deref()) {
        (Some(t), None) if !t.is_empty() => json!({ "task_id": t }),
        (None, Some(f)) if !f.is_empty() => json!({ "folder_id": f }),
        _ => {
            return Err(CmdError::new(
                "validation",
                "Tujuan upload harus tugas atau folder Drive",
            ))
        }
    };
    let name = std::path::Path::new(&path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    // QA-003: Reject symlinks before opening, then open once and read metadata from the same handle.
    let link_meta = tokio::fs::symlink_metadata(&path)
        .await
        .map_err(|_| CmdError::new("validation", "File tidak dapat dibaca"))?;
    if link_meta.file_type().is_symlink() || !link_meta.is_file() {
        return Err(CmdError::new(
            "validation",
            "Symlink atau non-file tidak diizinkan",
        ));
    }
    let mut file = tokio::fs::File::open(&path)
        .await
        .map_err(|_| CmdError::new("validation", "File tidak dapat dibuka"))?;
    let meta = file
        .metadata()
        .await
        .map_err(|_| CmdError::new("validation", "Metadata file tidak dapat dibaca"))?;
    if !meta.is_file() {
        return Err(CmdError::new("validation", "Target bukan file reguler"));
    }
    let size = meta.len();
    if size == 0 {
        return Err(CmdError::new("validation", "File kosong"));
    }

    // 1) Google Drive, like the website: any size, any type (resumable, 4 MB chunks).
    if let Some(tid) = task_id.as_deref().filter(|t| !t.is_empty()) {
        match drive_upload(&app, tid, &mut file, &path, &name, size).await {
            Ok(v) => return Ok(v),
            Err(e) if e.code == "drive_not_connected" => {
                st.log(
                    "INFO",
                    "Google Drive belum terhubung: upload memakai Supabase Storage (maks 10 MB)",
                );
                file.seek(std::io::SeekFrom::Start(0))
                    .await
                    .map_err(|_| CmdError::new("validation", "File tidak dapat dibaca ulang"))?;
            }
            Err(e) => return Err(e),
        }
    }

    // 2) Fallback only when the workspace has no Google Drive connection: Supabase Storage (type + 10 MB limits).
    if !EXTS.contains(&ext_of(&name).as_str()) {
        return Err(CmdError::new(
            "validation",
            "Google Drive belum terhubung, jadi hanya pdf, gambar, txt, md, docx, xlsx, pptx yang bisa dikirim. Minta Leader menghubungkan Drive di Settings.",
        ));
    }
    if size > MAX_UPLOAD {
        return Err(CmdError::new(
            "validation",
            "Google Drive belum terhubung, jadi file maksimal 10 MB. Minta Leader menghubungkan Drive di Settings untuk file besar.",
        ));
    }

    let slot = api::authed(
        &app,
        "POST",
        "/api/desktop/uploads",
        Some(&with_fields(
            &target,
            json!({ "file_name": name, "file_size": size }),
        )),
    )
    .await?;
    let upload_url_raw = slot["upload_url"]
        .as_str()
        .ok_or_else(|| CmdError::new("server", "upload_url tidak ada"))?;
    let server_url = st.settings.lock().unwrap().server_url.clone();
    let upload_url = validate_upload_url(upload_url_raw, server_url.as_deref())?;
    let spath = slot["path"]
        .as_str()
        .ok_or_else(|| CmdError::new("server", "path tidak ada"))?
        .to_string();
    let mime = slot["mime_type"]
        .as_str()
        .unwrap_or("application/octet-stream")
        .to_string();

    let (a2, p2) = (app.clone(), path.clone());
    // 64KB chunks: constant memory, strictly bounded to the validated `size` (and MAX_UPLOAD).
    let body_stream = stream::unfold((file, 0u64), move |(mut f, sent)| {
        let (a, p) = (a2.clone(), p2.clone());
        async move {
            let mut buf = vec![0u8; 64 * 1024];
            match f.read(&mut buf).await {
                Ok(0) => {
                    if sent != size {
                        Some((
                            Err(std::io::Error::new(
                                std::io::ErrorKind::UnexpectedEof,
                                "File berubah ukuran saat upload",
                            )),
                            (f, sent),
                        ))
                    } else {
                        None
                    }
                }
                Ok(n) => {
                    let next_sent = sent.saturating_add(n as u64);
                    if next_sent > size || next_sent > MAX_UPLOAD {
                        return Some((
                            Err(std::io::Error::new(
                                std::io::ErrorKind::InvalidData,
                                "File melebihi batas ukuran saat upload",
                            )),
                            (f, sent),
                        ));
                    }
                    buf.truncate(n);
                    let _ = a.emit(
                        "upload-progress",
                        json!({ "path": p, "sent": next_sent, "total": size }),
                    );
                    Some((Ok::<Vec<u8>, std::io::Error>(buf), (f, next_sent)))
                }
                Err(e) => Some((Err(e), (f, sent))),
            }
        }
    });
    // QA-002: Disable redirects on direct storage PUT so upload_url cannot redirect to an untrusted host.
    let upload_client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| CmdError::new("internal", "Gagal membuat HTTP client upload"))?;
    let resp = upload_client
        .put(upload_url)
        .header(reqwest::header::CONTENT_TYPE, mime)
        .header(reqwest::header::CONTENT_LENGTH, size)
        .timeout(std::time::Duration::from_secs(900))
        .body(reqwest::Body::wrap_stream(body_stream))
        .send()
        .await
        .map_err(|_| CmdError::new("network", "Upload gagal: koneksi terputus"))?;
    if !resp.status().is_success() {
        st.log("WARN", &format!("upload PUT -> {}", resp.status().as_u16()));
        return Err(CmdError::new(
            "server",
            format!("Upload ditolak storage (status {})", resp.status().as_u16()),
        ));
    }
    api::authed(
        &app,
        "POST",
        "/api/desktop/uploads/complete",
        Some(&with_fields(
            &target,
            json!({ "path": spath, "file_name": name, "file_size": size }),
        )),
    )
    .await
}

pub fn open_url(app: &AppHandle, path: &str) -> CmdResult<()> {
    let st = app.state::<AppState>();
    let base = st
        .settings
        .lock()
        .unwrap()
        .server_url
        .clone()
        .ok_or_else(|| CmdError::new("not_ready", "URL server belum diatur"))?;
    let p = if path.is_empty() || path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    app.opener()
        .open_url(format!("{base}{p}"), None::<&str>)
        .map_err(CmdError::internal)
}

#[tauri::command(rename_all = "snake_case")]
pub fn open_web(app: AppHandle, path: Option<String>) -> CmdResult<Value> {
    open_url(&app, path.as_deref().unwrap_or(""))?;
    Ok(json!({}))
}

// ---------- settings / shortcuts ----------
fn merge(a: &mut Value, b: &Value) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for (k, v) in y {
                merge(x.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (a, b) => *a = b.clone(),
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn get_settings(st: St<'_>) -> Settings {
    st.settings.lock().unwrap().clone()
}

#[tauri::command(rename_all = "snake_case")]
pub fn save_settings(app: AppHandle, patch: Value) -> CmdResult<Settings> {
    let st = app.state::<AppState>();
    let mut v =
        serde_json::to_value(st.settings.lock().unwrap().clone()).map_err(CmdError::internal)?;
    let mut patch = patch;
    if let Some(o) = patch.as_object_mut() {
        o.remove("server_url"); // changed only through setup / check_server
        o.remove("shortcuts"); // changed only through set_shortcuts (validated)
        if let Some(w) = o.get_mut("window").and_then(|w| w.as_object_mut()) {
            w.retain(|k, _| k == "snap_enabled"); // geometry is owned by Rust (windows.rs)
        }
    }
    merge(&mut v, &patch);
    let mut ns: Settings =
        serde_json::from_value(v).map_err(|e| CmdError::new("validation", e.to_string()))?;
    ns.island.sanitize();
    let (vis_changed, top_changed) = {
        let cur = st.settings.lock().unwrap();
        (
            ns.bubble_visible != cur.bubble_visible,
            ns.island.always_on_top != cur.island.always_on_top,
        )
    };
    *st.settings.lock().unwrap() = ns.clone();
    st.save_settings();
    if vis_changed {
        windows::set_bubble_visible(&app, ns.bubble_visible);
    }
    if top_changed {
        if let Some(w) = app.get_webview_window("bubble") {
            let _ = w.set_always_on_top(ns.island.always_on_top);
        }
    }
    let _ = app.emit("settings-changed", &ns);
    broadcast(&app, &st); // the island re-reads its preferences from the payload
    Ok(ns)
}

#[tauri::command(rename_all = "snake_case")]
pub fn set_shortcuts(app: AppHandle, shortcuts: Value) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let cfg: crate::state::ShortcutsCfg = serde_json::from_value(shortcuts)
        .map_err(|e| CmdError::new("validation", e.to_string()))?;
    let results = crate::shortcuts::apply(&app, &cfg);
    {
        // Persist only entries that registered OK; failed ones keep their previous value.
        let mut s = st.settings.lock().unwrap();
        for r in &results {
            if r["ok"].as_bool() == Some(true) {
                match r["action"].as_str().unwrap_or("") {
                    "toggle" => s.shortcuts.toggle = cfg.toggle.clone(),
                    "quick_create" => s.shortcuts.quick_create = cfg.quick_create.clone(),
                    "lock" => s.shortcuts.lock = cfg.lock.clone(),
                    "open_app" => s.shortcuts.open_app = cfg.open_app.clone(),
                    "close_floating" => s.shortcuts.close_floating = cfg.close_floating.clone(),
                    _ => {}
                }
            }
        }
    }
    st.save_settings();
    // Failed entries were unregistered by apply(); restore the saved ones.
    if results.iter().any(|r| r["ok"].as_bool() != Some(true)) {
        let saved = st.settings.lock().unwrap().shortcuts.clone();
        crate::shortcuts::apply(&app, &saved);
    }
    let ns = st.settings.lock().unwrap().clone();
    let _ = app.emit("settings-changed", &ns);
    Ok(json!({ "results": results }))
}

#[tauri::command(rename_all = "snake_case")]
pub fn test_shortcut(app: AppHandle, key: String) -> Value {
    crate::shortcuts::test(&app, &key)
}

// ---------- windows ----------
#[tauri::command(rename_all = "snake_case")]
pub fn panel_open(app: AppHandle, view: Option<String>, id: Option<String>) -> CmdResult<Value> {
    windows::open_panel(&app, view.map(|v| (v, id))).map_err(CmdError::internal)?;
    Ok(json!({}))
}

#[tauri::command(rename_all = "snake_case")]
pub fn panel_minimize(app: AppHandle) -> Value {
    windows::minimize_panel(&app);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn panel_close(app: AppHandle) -> Value {
    windows::close_panel(&app);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn panel_fit(app: AppHandle, height: f64) -> Value {
    windows::fit_auth(&app, height);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn island_resize(app: AppHandle, width: f64, height: f64) -> Value {
    let (w, h) = windows::island_resize(&app, width, height);
    json!({ "width": w, "height": h })
}

#[tauri::command(rename_all = "snake_case")]
pub fn panel_mode(app: AppHandle, mode: String) -> Value {
    windows::apply_mode(&app, &mode);
    json!({})
}

/// Give the expanded island keyboard focus (needed to type in the new-task form).
#[tauri::command(rename_all = "snake_case")]
pub fn island_focus(app: AppHandle) -> Value {
    if let Some(w) = app.get_webview_window("bubble") {
        let _ = w.set_focus();
    }
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn bubble_toggle(app: AppHandle) -> Value {
    windows::toggle_panel(&app);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn bubble_set_visible(app: AppHandle, visible: bool) -> Value {
    windows::set_bubble_visible(&app, visible);
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub fn bubble_state(st: St<'_>) -> Value {
    st.bubble_payload()
}

// ---------- recovery / maintenance ----------
#[tauri::command(rename_all = "snake_case")]
pub fn reload_interface(app: AppHandle) -> Value {
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.eval("window.location.reload()");
    }
    json!({})
}

#[tauri::command(rename_all = "snake_case")]
pub async fn restart_app(app: AppHandle) -> CmdResult<Value> {
    app.restart()
}

#[tauri::command(rename_all = "snake_case")]
pub async fn reconnect_backend(app: AppHandle) -> CmdResult<Value> {
    let (ok, ms, msg) = diagnostics::ping(&app).await;
    if ok {
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            crate::poller::poll_once(&a).await;
        });
    }
    if ok {
        Ok(json!({ "ok": true, "latency_ms": ms as u64 }))
    } else {
        Err(CmdError::new("network", msg))
    }
}

fn dir_size(p: &std::path::Path) -> u64 {
    std::fs::read_dir(p)
        .map(|rd| {
            rd.flatten()
                .map(|e| match e.metadata() {
                    Ok(m) if m.is_dir() => dir_size(&e.path()),
                    Ok(m) => m.len(),
                    Err(_) => 0,
                })
                .sum()
        })
        .unwrap_or(0)
}

#[tauri::command(rename_all = "snake_case")]
pub fn clear_cache(app: AppHandle) -> CmdResult<Value> {
    // Only the OS cache dir; settings.json / security.json live in app_data_dir and are never touched.
    let mut bytes = 0;
    if let Ok(dir) = app.path().app_cache_dir() {
        bytes = dir_size(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);
    }
    app.state::<AppState>().notified.lock().unwrap().clear();
    Ok(json!({ "cleared_bytes": bytes }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn run_diagnostics(app: AppHandle) -> CmdResult<Value> {
    diagnostics::run(&app).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn export_logs(app: AppHandle) -> CmdResult<Value> {
    let diag = diagnostics::run(&app).await?;
    let text = diagnostics::log_text(&app.state::<AppState>(), &diag);
    let panel = app.get_webview_window("panel");
    if let Some(p) = &panel {
        let _ = p.set_always_on_top(false);
    }
    let a = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        a.dialog()
            .file()
            .set_file_name("workspace-logs.txt")
            .blocking_save_file()
    })
    .await
    .map_err(CmdError::internal)?;
    if let Some(p) = &panel {
        let _ = p.set_always_on_top(true);
    }
    let Some(fp) = picked else {
        return Ok(Value::Null);
    };
    let path = fp.into_path().map_err(CmdError::internal)?;
    std::fs::write(&path, text).map_err(CmdError::internal)?;
    Ok(json!({ "path": path.to_string_lossy() }))
}

#[tauri::command(rename_all = "snake_case")]
pub fn app_version() -> Value {
    json!({ "app": env!("CARGO_PKG_VERSION"), "tauri": tauri::VERSION })
}

pub async fn quit(app: &AppHandle) {
    app.exit(0);
}

#[tauri::command(rename_all = "snake_case")]
pub async fn quit_app(app: AppHandle) -> CmdResult<Value> {
    quit(&app).await;
    Ok(json!({}))
}

#[cfg(test)]
mod tests {
    use super::validate_upload_url;

    #[test]
    fn upload_url_rejects_http_foreign_and_malformed() {
        let srv = Some("https://app.workspace.test");
        assert!(validate_upload_url("not a url", srv).is_err());
        assert!(validate_upload_url("http://bucket.s3.amazonaws.com/k", srv).is_err());
        assert!(validate_upload_url("https://evil.example.com/upload", srv).is_err());
        assert!(validate_upload_url("https://169.254.169.254/latest/meta-data", srv).is_err());
        assert!(validate_upload_url("https://user:pass@bucket.s3.amazonaws.com/k", srv).is_err());
    }

    #[test]
    fn upload_url_accepts_https_known_storage_and_same_host() {
        let srv = Some("https://app.workspace.test");
        assert!(validate_upload_url("https://my-bucket.s3.amazonaws.com/file.pdf", srv).is_ok());
        assert!(validate_upload_url("https://proj.supabase.co/storage/v1/upload", srv).is_ok());
        assert!(validate_upload_url("https://cdn.app.workspace.test/up/1", srv).is_ok());
        assert!(validate_upload_url(
            "http://localhost:8787/upload",
            Some("http://localhost:3000")
        )
        .is_ok());
        assert!(validate_upload_url("http://localhost:8787/upload", srv).is_err());
    }
}

use crate::{
    api,
    state::{AppState, CmdResult},
};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use std::time::Instant;
use tauri::{AppHandle, Manager};

fn item(name: &str, status: &str, detail: impl Into<String>) -> Value {
    json!({ "name": name, "status": status, "detail": detail.into() })
}

pub async fn ping(app: &AppHandle) -> (bool, u128, String) {
    let t = Instant::now();
    match api::raw(app, "GET", "/api/desktop/health", None, None).await {
        Ok(_) => (true, t.elapsed().as_millis(), String::new()),
        Err(e) => (false, t.elapsed().as_millis(), e.message),
    }
}

pub async fn run(app: &AppHandle) -> CmdResult<Value> {
    let st = app.state::<AppState>();
    let mut items = vec![
        item("Versi aplikasi", "ok", env!("CARGO_PKG_VERSION")),
        item("Versi Tauri", "ok", tauri::VERSION),
    ];
    items.push(match tauri::webview_version() {
        Ok(v) => item("WebView", "ok", v),
        Err(e) => item("WebView", "fail", e.to_string()),
    });
    let has_url = st.settings.lock().unwrap().server_url.is_some();
    if has_url {
        let (ok, ms, err) = ping(app).await;
        items.push(if ok {
            item("Backend", "ok", format!("Terhubung ({ms} ms)"))
        } else {
            item("Backend", "fail", err)
        });
    } else {
        items.push(item("Backend", "warn", "URL server belum diatur"));
    }
    let phase = st.phase();
    items.push(item(
        "Autentikasi",
        if phase == "ready" { "ok" } else { "warn" },
        format!("Fase: {phase}"),
    ));
    let sc = st.shortcut_results.lock().unwrap().clone();
    let bad: Vec<String> = sc
        .iter()
        .filter(|(_, ok, _)| !ok)
        .map(|(a, _, e)| format!("{a}: {}", e.clone().unwrap_or_default()))
        .collect();
    items.push(if bad.is_empty() {
        item("Shortcut", "ok", "Semua shortcut aktif terdaftar")
    } else {
        item("Shortcut", "warn", bad.join("; "))
    });
    items.push(item(
        "OS keyring",
        "ok",
        "Refresh token sesi Workspace disimpan di credential manager OS (dibaca setelah PIN benar); access token & PIN hanya di memori",
    ));
    let cfg_ok = st.dir.join("security.json").exists() && st.dir.join("settings.json").exists();
    items.push(item(
        "Konfigurasi lokal",
        if cfg_ok { "ok" } else { "warn" },
        st.dir.display().to_string(),
    ));
    let last = st
        .logs
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find(|l| l.contains("[ERROR]") || l.contains("[WARN]"))
        .cloned();
    items.push(match last {
        Some(l) => item("Error terbaru", "warn", l),
        None => item("Error terbaru", "ok", "Tidak ada"),
    });
    items.push(item(
        "Koneksi",
        if st.offline.load(Ordering::SeqCst) {
            "warn"
        } else {
            "ok"
        },
        if st.offline.load(Ordering::SeqCst) {
            "Offline"
        } else {
            "Online"
        },
    ));
    Ok(json!({ "items": items }))
}

pub fn log_text(st: &AppState, diag: &Value) -> String {
    let mut s = format!(
        "Workspace Desktop {} (Tauri {})\n\n== Diagnostics ==\n",
        env!("CARGO_PKG_VERSION"),
        tauri::VERSION
    );
    if let Some(a) = diag["items"].as_array() {
        for i in a {
            s.push_str(&format!(
                "[{}] {}: {}\n",
                i["status"].as_str().unwrap_or(""),
                i["name"].as_str().unwrap_or(""),
                crate::state::redact(i["detail"].as_str().unwrap_or(""))
            ));
        }
    }
    s.push_str("\n== Log ==\n");
    for l in st.logs.lock().unwrap().iter() {
        s.push_str(l);
        s.push('\n');
    }
    s
}

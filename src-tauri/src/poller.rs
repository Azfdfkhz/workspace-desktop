//! Notification polling: 60s when online and ready, exponential backoff when offline.
use crate::{
    api,
    state::{broadcast, AppState},
};
use serde_json::json;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut backoff: u32 = 0;
        loop {
            let secs = if backoff == 0 {
                60
            } else {
                (60u64 << backoff.min(4)).min(600)
            };
            tokio::time::sleep(Duration::from_secs(secs)).await;
            let ready = app.state::<AppState>().phase() == "ready";
            if !ready {
                backoff = 0;
                continue;
            }
            backoff = if poll_once(&app).await {
                0
            } else {
                backoff + 1
            };
        }
    });
}

/// Returns false on network failure (drives backoff).
pub async fn poll_once(app: &AppHandle) -> bool {
    let st = app.state::<AppState>();
    if st.phase() != "ready" {
        return true;
    }
    let v = match api::authed(
        app,
        "GET",
        "/api/desktop/notifications?unread=1&limit=20",
        None,
    )
    .await
    {
        Ok(v) => v,
        Err(e) => return e.code != "network",
    };
    let unread = v["unread_count"].as_u64().unwrap_or(0) as u32;
    st.unread.store(unread, Ordering::SeqCst);

    let mut fresh: Vec<String> = Vec::new();
    if let Some(items) = v["items"].as_array() {
        let mut seen = st.notified.lock().unwrap();
        for it in items {
            if let Some(id) = it["id"].as_str() {
                if seen.insert(id.to_string()) {
                    fresh.push(it["title"].as_str().unwrap_or("").to_string());
                }
            }
        }
    }
    // First poll after login only seeds the set (no burst of old notifications).
    let first = !st.seeded.swap(true, Ordering::SeqCst);
    if !first && !fresh.is_empty() {
        let detail = st.settings.lock().unwrap().notif_show_detail;
        let body = if detail && fresh.len() == 1 {
            fresh[0].clone()
        } else {
            format!("Ada {} notifikasi baru", fresh.len())
        };
        let _ = app
            .notification()
            .builder()
            .title("Workspace")
            .body(body)
            .show();
    }
    let _ = app.emit("notifications-updated", json!({ "unread": unread }));
    broadcast(app, &st);
    true
}

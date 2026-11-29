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
    // Refresh task stats for the Dynamic Island (also stores `me`, updates unread, broadcasts).
    let ok = match api::fetch_me(app).await {
        Ok(me) => {
            refresh_next_due(app, &me).await;
            true
        }
        Err(e) => e.code != "network",
    };
    broadcast(app, &st);
    ok
}

fn initials(name: &str) -> String {
    let i: String = name
        .split_whitespace()
        .filter_map(|w| w.chars().next())
        .take(2)
        .flat_map(|c| c.to_uppercase())
        .collect();
    if i.is_empty() {
        "?".into()
    } else {
        i
    }
}

/// Island extras from the user's own unfinished tasks: nearest upcoming deadline (timestamp only)
/// and initials of the people on them. No titles or full names ever reach the island.
/// Skipped when there are no active tasks, so an idle workspace costs no extra request.
async fn refresh_next_due(app: &AppHandle, me: &serde_json::Value) {
    let st = app.state::<AppState>();
    if me["stats"]["open"].as_u64().unwrap_or(0) == 0 {
        *st.next_due.lock().unwrap() = None;
        *st.island_people.lock().unwrap() = (Vec::new(), 0);
        return;
    }
    let Ok(v) = api::authed(app, "GET", "/api/desktop/tasks?scope=mine&limit=50", None).await
    else {
        return; // keep last-known values (PRD FR-05 rule 5)
    };
    let mut best: Option<String> = None;
    let mut people: Vec<(String, String)> = Vec::new();
    if let Some(items) = v["items"].as_array() {
        for it in items {
            let status = it["status"].as_str().unwrap_or("");
            if status == "completed" || status == "cancelled" {
                continue;
            }
            if let Some(list) = it["assignees"].as_array() {
                for a in list {
                    let id = a["user_id"].as_str().unwrap_or("");
                    if !id.is_empty() && !people.iter().any(|(i, _)| i == id) {
                        people.push((
                            id.to_string(),
                            a["display_name"].as_str().unwrap_or("").to_string(),
                        ));
                    }
                }
            }
            if it["overdue"].as_bool() == Some(true) {
                continue;
            }
            if let Some(d) = it["due_at"].as_str() {
                // Backend returns uniformly formatted ISO-8601, so string order is time order.
                if best.as_deref().map_or(true, |b| d < b) {
                    best = Some(d.to_string());
                }
            }
        }
    }
    *st.next_due.lock().unwrap() = best;
    let more = people.len().saturating_sub(3) as u32;
    *st.island_people.lock().unwrap() = (
        people.iter().take(3).map(|(_, n)| initials(n)).collect(),
        more,
    );
}

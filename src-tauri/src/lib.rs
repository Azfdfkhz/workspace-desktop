mod api;
mod commands;
mod diagnostics;
mod poller;
mod security;
mod shortcuts;
mod state;
mod timer;
mod tray;
mod windows;

use state::AppState;
use std::time::Duration;
use tauri::{Manager, RunEvent};

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = windows::open_panel(app, None);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let http = reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .connect_timeout(Duration::from_secs(10))
                .user_agent(concat!("WorkspaceDesktop/", env!("CARGO_PKG_VERSION")))
                .build()?;
            app.manage(AppState::new(dir.clone(), http));

            // Crash log: redacted message only, never state/tokens.
            let crash = dir.join("crash.log");
            std::panic::set_hook(Box::new(move |info| {
                let _ = std::fs::write(&crash, state::redact(&info.to_string()));
            }));

            let handle = app.handle().clone();
            windows::create_bubble(&handle)?;
            if let Err(e) = tray::build(&handle) {
                app.state::<AppState>()
                    .log("WARN", &format!("tray tidak tersedia: {e}"));
            }
            let cfg = app
                .state::<AppState>()
                .settings
                .lock()
                .unwrap()
                .shortcuts
                .clone();
            shortcuts::apply(&handle, &cfg);
            poller::start(handle.clone());
            timer::start(handle.clone());
            // Every launch starts at the lock / setup screen (PRD 5.2).
            windows::open_panel(&handle, None)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_phase,
            commands::check_server,
            commands::setup_create_password,
            commands::unlock,
            commands::recover_reset,
            commands::reset_local,
            commands::lock_now,
            commands::change_password,
            commands::regenerate_recovery,
            commands::ws_login_password,
            commands::ws_otp_send,
            commands::ws_otp_verify,
            commands::ws_logout,
            commands::api_request,
            commands::refresh_me,
            commands::pick_file,
            commands::upload_file,
            commands::open_web,
            commands::get_settings,
            commands::save_settings,
            commands::set_shortcuts,
            commands::test_shortcut,
            commands::panel_open,
            commands::panel_close,
            commands::panel_minimize,
            commands::island_resize,
            commands::island_focus,
            commands::check_files,
            commands::panel_fit,
            commands::island_drop,
            commands::pending_drop,
            commands::clear_pending_drop,
            commands::panel_mode,
            commands::bubble_toggle,
            commands::bubble_set_visible,
            commands::bubble_state,
            commands::reload_interface,
            commands::restart_app,
            commands::reconnect_backend,
            commands::clear_cache,
            commands::run_diagnostics,
            commands::export_logs,
            commands::app_version,
            commands::quit_app,
            timer::time_track,
            timer::time_idle_pending,
            timer::time_idle_clear,
            timer::time_notify,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Workspace Desktop");

    app.run(|handle, event| match event {
        // Closing the panel must not end the app; only explicit exit (code Some) does.
        RunEvent::ExitRequested { code, api, .. } => {
            if code.is_none() {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            // Safety net for exits that bypassed quit_app: end the Workspace session.
            let h = handle.clone();
            let _ = tauri::async_runtime::block_on(async move {
                tokio::time::timeout(Duration::from_secs(3), api::logout(&h)).await
            });
        }
        _ => {}
    });
}

use crate::state::AppState;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(
        app,
        "toggle_bubble",
        "Tampilkan/Sembunyikan bubble",
        true,
        None::<&str>,
    )?;
    let panel = MenuItem::with_id(app, "open_panel", "Buka panel", true, None::<&str>)?;
    let lock = MenuItem::with_id(app, "lock", "Kunci Workspace", true, None::<&str>)?;
    let web = MenuItem::with_id(app, "open_web", "Buka Workspace Web", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&panel, &toggle, &web, &lock, &sep, &quit])?;
    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    TrayIconBuilder::with_id("main")
        .icon(icon)
        .tooltip("Workspace")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "toggle_bubble" => {
                let vis = app
                    .get_webview_window("bubble")
                    .map(|w| w.is_visible().unwrap_or(true))
                    .unwrap_or(true);
                crate::windows::set_bubble_visible(app, !vis);
            }
            "open_panel" => {
                let _ = crate::windows::open_panel(app, None);
            }
            "lock" => crate::commands::do_lock(app),
            "open_web" => {
                let _ = crate::commands::open_url(app, "");
            }
            "quit" => {
                let a = app.clone();
                tauri::async_runtime::spawn(async move { crate::commands::quit(&a).await });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = ev
            {
                crate::windows::toggle_panel(tray.app_handle());
            }
        })
        .build(app)?;
    let _ = app.state::<AppState>(); // state must exist before tray events fire
    Ok(())
}

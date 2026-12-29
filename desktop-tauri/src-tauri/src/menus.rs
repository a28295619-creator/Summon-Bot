use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder, Submenu, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
#[cfg(not(target_os = "macos"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::language::LanguageStore;
use crate::quit::spawn_confirmed_quit;
use crate::state::{AppState, ReleaseMeta};
use crate::updates::{
    launch_downloaded_installer_and_quit, open_manual_update_download, perform_check_update,
};
use crate::windows::show_main_window;

pub(super) struct TrayHandles {
    show_item: MenuItem<Wry>,
    check_item: MenuItem<Wry>,
    quit_item: MenuItem<Wry>,
}

pub(super) struct AppMenuHandles {
    check_item: MenuItem<Wry>,
    install_item: MenuItem<Wry>,
    quit_item: MenuItem<Wry>,
    edit_submenu: Submenu<Wry>,
    window_submenu: Submenu<Wry>,
}

fn install_label_key(release: &ReleaseMeta) -> &'static str {
    if release.update_mode == "manual" {
        "update.download"
    } else {
        "update.restart_to_update"
    }
}

pub(super) fn setup_tray(app: &AppHandle, language: &LanguageStore) -> tauri::Result<TrayHandles> {
    let show_item =
        MenuItemBuilder::with_id("tray-show", language.t("desktop.menu.show_main")).build(app)?;
    let check_item =
        MenuItemBuilder::with_id("check-update", language.t("update.check")).build(app)?;
    let quit_item =
        MenuItemBuilder::with_id("tray-quit", language.t("desktop.menu.quit_app")).build(app)?;

    let tray_menu = MenuBuilder::new(app)
        .item(&show_item)
        .item(&check_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let mut builder = TrayIconBuilder::with_id("summon-tray")
        .tooltip("Summon Bot")
        .menu(&tray_menu);

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder.show_menu_on_left_click(true);
    }

    #[cfg(not(target_os = "macos"))]
    {
        builder = builder
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    show_main_window(tray.app_handle());
                }
            });
    }

    let _tray = builder.build(app)?;
    Ok(TrayHandles {
        show_item,
        check_item,
        quit_item,
    })
}

pub(super) fn setup_menu(
    app: &AppHandle,
    release: &ReleaseMeta,
    language: &LanguageStore,
) -> tauri::Result<AppMenuHandles> {
    let check_item =
        MenuItemBuilder::with_id("check-update", language.t("update.check")).build(app)?;
    let install_item =
        MenuItemBuilder::with_id("install-update", language.t(install_label_key(release)))
            .build(app)?;
    let quit_item = MenuItemBuilder::with_id("tray-quit", language.t("desktop.menu.quit_app"))
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "Summon Bot")
        .item(&check_item)
        .item(&install_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, language.t("desktop.menu.edit"))
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, language.t("desktop.menu.window"))
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    let menu = MenuBuilder::new(app)
        .item(&app_submenu)
        .item(&edit_submenu)
        .item(&window_submenu)
        .build()?;

    #[cfg(target_os = "macos")]
    {
        app.set_menu(menu)?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = menu;
    }
    app.on_menu_event(|app, event| handle_menu_event(app, event.id().as_ref()));
    Ok(AppMenuHandles {
        check_item,
        install_item,
        quit_item,
        edit_submenu,
        window_submenu,
    })
}

pub(super) fn refresh_menus(state: &AppState) {
    let show_text = state.language.t("desktop.menu.show_main");
    let check_text = state.language.t("update.check");
    let install_text = state.language.t(install_label_key(&state.release));
    let quit_text = state.language.t("desktop.menu.quit_app");
    let edit_text = state.language.t("desktop.menu.edit");
    let window_text = state.language.t("desktop.menu.window");

    if let Some(ref tray) = *state.tray_handles.lock().unwrap() {
        let _ = tray.show_item.set_text(&show_text);
        let _ = tray.check_item.set_text(&check_text);
        let _ = tray.quit_item.set_text(&quit_text);
    }
    if let Some(ref app_menu) = *state.menu_handles.lock().unwrap() {
        let _ = app_menu.check_item.set_text(&check_text);
        let _ = app_menu.install_item.set_text(&install_text);
        let _ = app_menu.quit_item.set_text(&quit_text);
        let _ = app_menu.edit_submenu.set_text(&edit_text);
        let _ = app_menu.window_submenu.set_text(&window_text);
    }
}

fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        "tray-show" => {
            show_main_window(app);
        }
        "tray-quit" => {
            spawn_confirmed_quit(app.clone());
        }
        "check-update" => {
            if let Some(main) = app.get_webview_window("main") {
                show_main_window(app);
                let _ = main.emit("summon:open-updates", ());
            } else {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = perform_check_update(&app_clone, true).await;
                });
            }
        }
        "install-update" => {
            let st = app.state::<AppState>();
            let status = st.update_state.lock().unwrap().status.clone();
            if status == "manual" {
                let _ = open_manual_update_download(app, &st);
            } else if status == "downloaded" {
                if let Some(main) = app.get_webview_window("main") {
                    show_main_window(app);
                    let _ = main.emit("summon:request-install", ());
                } else {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let st = app_clone.state::<AppState>();
                        let _ = launch_downloaded_installer_and_quit(&app_clone, &st).await;
                    });
                }
            }
        }
        _ => {}
    }
}

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, WebviewWindow,
};
use tokio::sync::oneshot;
use url::Url;

use crate::runtime::{is_fresh_install_sync, profile_root, run_boot_helper};
use crate::session::inject_session_cookie;
#[cfg(test)]
use crate::state::stage_progress;
use crate::state::{stage_progress_for, AppState, BootState, LocalConnection, RectPx};
use crate::windows::{
    compute_stage_bounds_logical, create_main_window, create_or_show_intro_window,
    monitor_work_area, target_monitor_for_main,
};

fn signal_installer_handoff(state: &AppState) {
    if !state.from_installer {
        return;
    }
    if state.installer_handed_off.swap(true, Ordering::SeqCst) {
        return;
    }
    let path = std::env::temp_dir().join("summon-installer-handoff.ready");
    let _ = std::fs::write(path, "ready");
}

fn broadcast_boot_state(app: &AppHandle, state: &AppState, next: BootState) {
    {
        let mut guard = state.boot_state.lock().unwrap();
        *guard = next.clone();
    }
    if let Some(win) = app.get_webview_window("intro") {
        let _ = win.emit("summon:boot-state", next);
    }
}

pub(super) fn reveal_intro_and_handoff(app: &AppHandle) {
    let state = app.state::<AppState>();
    if let Some(win) = app.get_webview_window("intro") {
        let _ = win.show();
        let _ = win.set_focus();
    }
    if state.from_installer && !state.installer_handed_off.load(Ordering::SeqCst) {
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(120)).await;
            let st = app_clone.state::<AppState>();
            signal_installer_handoff(&st);
        });
    }
}

#[derive(Clone)]
struct ArcFlag(std::sync::Arc<AtomicBool>);
impl ArcFlag {
    fn new() -> Self {
        Self(std::sync::Arc::new(AtomicBool::new(false)))
    }
    fn set(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    fn is_set(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

fn start_splash(
    app: &AppHandle,
    state: &AppState,
    show_splash_now: bool,
    from_installer_param: bool,
) -> ArcFlag {
    let init_percent = if from_installer_param { 54 } else { 14 };
    let init_stage = if state.from_installer {
        stage_progress_for(&state.language, "extract").1
    } else {
        stage_progress_for(&state.language, "prepare").1
    };
    broadcast_boot_state(
        app,
        state,
        BootState {
            status: "booting".into(),
            percent: init_percent,
            stage: init_stage,
            error: String::new(),
        },
    );

    let cancel_delayed = ArcFlag::new();
    if show_splash_now {
        let _ = create_or_show_intro_window(app, from_installer_param);
        if state.from_installer && !state.installer_handed_off.load(Ordering::SeqCst) {
            let app_fb = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(900)).await;
                reveal_intro_and_handoff(&app_fb);
            });
        }
    } else {
        let app_delay = app.clone();
        let flag_delay = cancel_delayed.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(450)).await;
            if !flag_delay.is_set() {
                let _ = create_or_show_intro_window(&app_delay, false);
            }
        });
    }
    cancel_delayed
}

fn report_stage(app: &AppHandle, stage: &str) {
    if app.get_webview_window("intro").is_some() {
        let st = app.state::<AppState>();
        let (pct, text) = stage_progress_for(&st.language, stage);
        broadcast_boot_state(
            app,
            &st,
            BootState {
                status: "booting".into(),
                percent: pct,
                stage: text,
                error: String::new(),
            },
        );
    }
}

// The same native, monitor-sized surface is used on first launch and when
// reopening the guide. A replay must never restart the runtime or resize main.
pub(super) async fn play_unboxing(
    app: &AppHandle,
    state: &AppState,
    from_installer_param: bool,
) -> Result<WebviewWindow, String> {
    let (tx, rx) = oneshot::channel::<()>();
    {
        let mut pending = state.intro_done_tx.lock().unwrap();
        if pending.is_some() {
            return Err(state.language.t("desktop.boot.unboxing_busy"));
        }
        *pending = Some(tx);
    }
    // Publish before creating a new intro WebView so boot_info can recover
    // the state even if its event listener isn't registered yet.
    broadcast_boot_state(
        app,
        state,
        BootState {
            status: "ready_to_unbox".into(),
            percent: 100,
            stage: state.language.t("desktop.boot.ready_unbox"),
            error: String::new(),
        },
    );

    let intro = match create_or_show_intro_window(app, from_installer_param) {
        Ok(win) => win,
        Err(error) => {
            state.intro_done_tx.lock().unwrap().take();
            return Err(error);
        }
    };
    reveal_intro_and_handoff(app);
    let _ = tokio::time::timeout(Duration::from_secs(6), rx).await;
    state.intro_done_tx.lock().unwrap().take();
    Ok(intro)
}

async fn finish_unboxing(
    app: &AppHandle,
    state: &AppState,
    main_win: &WebviewWindow,
    initial_bounds: (f64, f64, f64, f64),
    from_installer_param: bool,
) {
    let intro = play_unboxing(app, state, from_installer_param).await;
    let (x, y, w, h) = initial_bounds;
    let _ = main_win.set_position(Position::Logical(LogicalPosition::new(x, y)));
    let _ = main_win.set_size(Size::Logical(LogicalSize::new(w, h)));
    let _ = main_win.show();
    let _ = main_win.set_focus();

    if let Ok(intro) = intro {
        tokio::time::sleep(Duration::from_millis(430)).await;
        let _ = intro.close();
    }
}

fn initial_workspace(conn: &LocalConnection, work_area: RectPx) -> ((f64, f64, f64, f64), String) {
    let initial_stage = if conn.needs_intro {
        conn.onboarding_stage.as_str()
    } else {
        "main"
    };
    let initial_bounds = compute_stage_bounds_logical(initial_stage, work_area);
    let initial_url_str = if conn.needs_intro {
        format!("{}/?onboarding_window={}", conn.origin, initial_stage)
    } else {
        format!("{}/", conn.origin)
    };
    (initial_bounds, initial_url_str)
}

async fn open_workspace(
    app: &AppHandle,
    state: &AppState,
    conn: LocalConnection,
    from_installer_param: bool,
    fresh: bool,
) -> Result<(), String> {
    *state.connection.lock().unwrap() = Some(conn.clone());

    let work_area = target_monitor_for_main(app)
        .as_ref()
        .map(monitor_work_area)
        .unwrap_or(RectPx {
            x: 0,
            y: 0,
            width: 1440,
            height: 900,
            scale: 1.0,
        });
    let (initial_bounds, initial_url_str) = initial_workspace(&conn, work_area);
    let has_intro_open = app.get_webview_window("intro").is_some();
    let should_unbox = conn.needs_intro || fresh || (state.from_installer && has_intro_open);
    let main_win = create_main_window(app, !should_unbox, initial_bounds)?;
    inject_session_cookie(&main_win, &conn);
    if let Ok(url) = Url::parse(&initial_url_str) {
        let _ = main_win.navigate(url);
    }

    if should_unbox {
        finish_unboxing(app, state, &main_win, initial_bounds, from_installer_param).await;
    } else {
        signal_installer_handoff(state);
        tokio::time::sleep(Duration::from_millis(180)).await;
        let _ = main_win.show();
        let _ = main_win.set_focus();
        if let Some(intro) = app.get_webview_window("intro") {
            let _ = intro.close();
        }
    }
    Ok(())
}

fn report_window_error(app: &AppHandle, state: &AppState, win_err: String) {
    eprintln!("[summon-tauri] failed to create main window: {win_err}");
    signal_installer_handoff(state);
    let _ = create_or_show_intro_window(app, false);
    broadcast_boot_state(
        app,
        state,
        BootState {
            status: "error".into(),
            percent: 90,
            stage: state
                .language
                .t_args("desktop.boot.window_error", &[("detail", &win_err)]),
            error: String::new(),
        },
    );
}

fn report_helper_error(
    app: &AppHandle,
    state: &AppState,
    err_msg: String,
    retry_count: u8,
) -> bool {
    eprintln!("[summon-tauri] boot helper error: {err_msg}");
    signal_installer_handoff(state);
    let _ = create_or_show_intro_window(app, false);
    if retry_count < 2 {
        let cur_pct = state.boot_state.lock().unwrap().percent.max(70);
        broadcast_boot_state(
            app,
            state,
            BootState {
                status: "booting".into(),
                percent: cur_pct,
                stage: state.language.t("desktop.boot.retrying"),
                error: String::new(),
            },
        );
        true
    } else {
        broadcast_boot_state(
            app,
            state,
            BootState {
                status: "error".into(),
                percent: 70,
                stage: state
                    .language
                    .t_args("desktop.boot.service_error", &[("detail", &err_msg)]),
                error: err_msg,
            },
        );
        false
    }
}

pub(super) fn spawn_boot_local_instance(app: AppHandle, retry_count: u8) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        if state.booting.swap(true, Ordering::SeqCst) {
            return;
        }

        let profile = profile_root();
        let fresh = is_fresh_install_sync(&profile);
        let show_splash_now = state.from_installer || fresh || retry_count > 0;
        let from_installer_param = state.from_installer && retry_count == 0;
        let cancel_delayed = start_splash(&app, &state, show_splash_now, from_installer_param);

        let app_prog = app.clone();
        let result =
            run_boot_helper(&app, &profile, move |stage| report_stage(&app_prog, stage)).await;
        cancel_delayed.set();

        let should_retry = match result {
            Ok(conn) => {
                if let Err(err) = open_workspace(&app, &state, conn, from_installer_param, fresh).await {
                    report_window_error(&app, &state, err);
                }
                false
            }
            Err(err) => report_helper_error(&app, &state, err, retry_count),
        };

        *state.intro_done_tx.lock().unwrap() = None;
        state.booting.store(false, Ordering::SeqCst);

        if should_retry {
            tokio::time::sleep(Duration::from_millis(1800)).await;
            spawn_boot_local_instance(app, retry_count + 1);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn helper_stages_map_to_stable_progress_and_prepare_is_the_fallback() {
        for (stage, percent, text) in [
            ("extract", 64, "正在准备核心运行组件…"),
            ("prepare", 74, "正在准备本机环境…"),
            ("upgrade", 78, "正在平滑升级本机运行时…"),
            ("gateway", 84, "正在启动核心服务…"),
            ("web", 92, "正在启动本机工作台…"),
            ("connect", 97, "正在唤醒 Summon Bot…"),
        ] {
            assert_eq!(stage_progress(stage), (percent, text));
        }
        assert_eq!(stage_progress("unknown"), stage_progress("prepare"));
        let ready = BootState {
            status: "ready_to_unbox".into(),
            percent: 100,
            stage: "准备就绪，开箱！".into(),
            error: String::new(),
        };
        assert_eq!(
            serde_json::to_value(ready).unwrap(),
            serde_json::json!({
                "status":"ready_to_unbox", "percent":100, "stage":"准备就绪，开箱！", "error":""
            })
        );
    }

    #[test]
    fn cancelling_delayed_splash_is_visible_to_all_clones() {
        let control = ArcFlag::new();
        let task = control.clone();
        assert!(!task.is_set());
        control.set();
        assert!(task.is_set());
    }

    #[test]
    fn onboarding_sets_url_and_stage_but_normal_boot_uses_main_dimensions() {
        let mut conn = LocalConnection {
            origin: "https://node.invalid".into(),
            needs_intro: true,
            onboarding_stage: "bot".into(),
            data_root: String::new(),
            access_token: String::new(),
            cookie_name: String::new(),
            cookie_value: String::new(),
            secure: false,
        };
        let screen = RectPx {
            x: 0,
            y: 0,
            width: 1280,
            height: 960,
            scale: 1.0,
        };
        let (bounds, url) = initial_workspace(&conn, screen);
        assert_eq!(bounds, (250.0, 110.0, 780.0, 740.0));
        assert_eq!(url, "https://node.invalid/?onboarding_window=bot");
        conn.needs_intro = false;
        let (bounds, url) = initial_workspace(&conn, screen);
        assert_eq!(bounds, (32.0, 32.0, 1216.0, 896.0));
        assert_eq!(url, "https://node.invalid/");
    }
}

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::sync::oneshot;

use crate::language::LanguageStore;
use crate::runtime::stop_bundled_runtime_before_update;
use crate::state::AppState;

#[derive(Debug, Default, Deserialize)]
struct RuntimeActivityRoom {
    #[serde(default)]
    name: String,
    #[serde(default)]
    detail: String,
}

#[derive(Debug, Default, Deserialize)]
struct RuntimeActivityResponse {
    #[serde(default)]
    running: bool,
    #[serde(default)]
    active_executions: usize,
    #[serde(default)]
    active_conversations: usize,
    #[serde(default)]
    active_rooms: Vec<RuntimeActivityRoom>,
}

impl RuntimeActivityResponse {
    fn has_running_work(&self) -> bool {
        self.running
            || self.active_executions > 0
            || self.active_conversations > 0
            || !self.active_rooms.is_empty()
    }

    fn quit_prompt_for(
        &self,
        language: &LanguageStore,
    ) -> (MessageDialogKind, String, String, String, String) {
        let title = language.t("desktop.quit.title");
        let cancel_label = language.t("desktop.quit.cancel");
        if self.has_running_work() {
            let mut lines: Vec<String> = self
                .active_rooms
                .iter()
                .take(4)
                .map(|r| {
                    let detail = r.detail.trim();
                    if detail.is_empty() {
                        language.t_args("desktop.quit.room_item", &[("name", &r.name)])
                    } else {
                        language.t_args(
                            "desktop.quit.room_with_detail",
                            &[("name", &r.name), ("detail", detail)],
                        )
                    }
                })
                .collect();
            if self.active_rooms.len() > 4 {
                let extra = (self.active_rooms.len() - 4).to_string();
                lines.push(language.t_args("desktop.quit.more_sessions", &[("count", &extra)]));
            }
            if lines.is_empty() {
                let count = self
                    .active_executions
                    .max(self.active_conversations)
                    .max(1)
                    .to_string();
                lines.push(language.t_args("desktop.quit.active_tasks", &[("count", &count)]));
            }
            let joined = lines.join("\n");
            (
                MessageDialogKind::Warning,
                title,
                language.t_args("desktop.quit.running_body", &[("items", &joined)]),
                language.t("desktop.quit.force_confirm"),
                cancel_label,
            )
        } else {
            (
                MessageDialogKind::Info,
                title,
                language.t("desktop.quit.idle_body"),
                language.t("desktop.quit.idle_confirm"),
                cancel_label,
            )
        }
    }

    #[cfg(test)]
    fn quit_prompt(&self) -> (MessageDialogKind, String, String) {
        let lang = LanguageStore::in_memory_builtin("zh-Hans");
        let (kind, _, body, ok_label, _) = self.quit_prompt_for(&lang);
        (kind, body, ok_label)
    }
}

async fn fetch_runtime_activity(app: &AppHandle) -> RuntimeActivityResponse {
    let conn = {
        let st = app.state::<AppState>();
        let guard = st.connection.lock().unwrap();
        guard.clone()
    };
    let Some(conn) = conn else {
        return RuntimeActivityResponse::default();
    };
    let url = format!("{}/api/runtime/activity", conn.origin.trim_end_matches('/'));
    let cookie = format!("{}={}", conn.cookie_name, conn.cookie_value);
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_millis(2500))
        .build()
    {
        Ok(c) => c,
        Err(_) => return RuntimeActivityResponse::default(),
    };
    let resp = match client
        .get(&url)
        .header("Cookie", &cookie)
        .header("X-Summon-Protocol", "3")
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return RuntimeActivityResponse::default(),
    };
    resp.json::<RuntimeActivityResponse>()
        .await
        .unwrap_or_default()
}

async fn stop_all_runtime_work(app: &AppHandle) {
    let conn = {
        let st = app.state::<AppState>();
        let guard = st.connection.lock().unwrap();
        guard.clone()
    };
    let Some(conn) = conn else {
        return;
    };
    let url = format!("{}/api/runtime/stop-all", conn.origin.trim_end_matches('/'));
    let cookie = format!("{}={}", conn.cookie_name, conn.cookie_value);
    if let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
    {
        let _ = client
            .post(&url)
            .header("Cookie", &cookie)
            .header("X-Summon-Protocol", "3")
            .json(&serde_json::json!({}))
            .send()
            .await;
    }
}

pub(super) fn spawn_confirmed_quit(app: AppHandle) {
    let st = app.state::<AppState>();
    if st.quitting.load(Ordering::SeqCst) {
        return;
    }
    if st.quit_dialog_open.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let activity = fetch_runtime_activity(&app).await;
        let (kind, title, body, ok_label, cancel_label) = {
            let st = app.state::<AppState>();
            activity.quit_prompt_for(&st.language)
        };

        let (tx, rx) = oneshot::channel();
        app.dialog()
            .message(body)
            .title(title)
            .kind(kind)
            .buttons(MessageDialogButtons::OkCancelCustom(
                ok_label,
                cancel_label,
            ))
            .show(move |confirmed| {
                let _ = tx.send(confirmed);
            });

        let confirmed = rx.await.unwrap_or(false);
        if !confirmed {
            app.state::<AppState>()
                .quit_dialog_open
                .store(false, Ordering::SeqCst);
            return;
        }

        if activity.has_running_work() {
            stop_all_runtime_work(&app).await;
        }
        stop_bundled_runtime_before_update(&app).await;
        let st = app.state::<AppState>();
        st.quitting.store(true, Ordering::SeqCst);
        st.quit_dialog_open.store(false, Ordering::SeqCst);
        app.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_uses_snake_case_and_defaults_missing_room_details() {
        let empty: RuntimeActivityResponse = serde_json::from_str("{}").unwrap();
        assert!(!empty.running);
        assert!(empty.active_rooms.is_empty());
        let activity: RuntimeActivityResponse = serde_json::from_value(serde_json::json!({
            "running": true, "active_executions": 2, "active_conversations": 3,
            "active_rooms": [{"name":"A"},{"detail":"in progress"}]
        }))
        .unwrap();
        assert!(activity.running);
        assert_eq!(activity.active_executions, 2);
        assert_eq!(activity.active_conversations, 3);
        assert_eq!(activity.active_rooms[0].name, "A");
        assert!(activity.active_rooms[0].detail.is_empty());
        assert_eq!(activity.active_rooms[1].detail, "in progress");
        assert!(activity.active_rooms[1].name.is_empty());
    }

    #[test]
    fn running_rooms_show_up_to_four_details_before_summary() {
        let mut activity = RuntimeActivityResponse::default();
        assert!(!activity.has_running_work());
        assert_eq!(activity.quit_prompt().2, "确定退出");
        activity.active_rooms = (1..=6)
            .map(|i| RuntimeActivityRoom {
                name: format!("room-{i}"),
                detail: if i == 1 { "busy".into() } else { " ".into() },
            })
            .collect();
        let (_, body, action) = activity.quit_prompt();
        assert_eq!(action, "强制停止并退出");
        assert!(body
            .contains("• room-1（busy）\n• room-2\n• room-3\n• room-4\n• 以及其余 2 个活跃会话"));
        assert!(!body.contains("room-5"));
        activity.active_rooms.clear();
        activity.active_executions = 2;
        activity.active_conversations = 3;
        assert!(activity.quit_prompt().1.contains("3 项后台 Bot"));
    }
}

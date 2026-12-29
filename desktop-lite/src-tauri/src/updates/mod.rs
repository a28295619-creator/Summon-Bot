mod handoff;
mod release;
#[cfg(windows)]
#[path = "windows.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;

use std::sync::{Arc, Mutex};

use hyper::{header, Response, StatusCode};
use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Manager};
use tempfile::TempDir;

use crate::{
    bridge::{error, full, Reply},
    language::LanguageStore,
};
use release::Release;
pub use handoff::handoff_mode;

type Result<T> = std::result::Result<T, &'static str>;
const STORAGE: &str = "desktop.lite_update.err_storage";
const FAILED: &str = "desktop.lite_update.err_failed";
const VERSION: &str = "desktop.lite_update.err_version";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Build {
    version: String,
    build_number: u32,
}

impl Build {
    fn valid_version(version: &str) -> bool {
        semver::Version::parse(version).is_ok_and(|v| {
            v.pre.is_empty() && v.build.is_empty() && v.to_string() == version
                && [v.major, v.minor, v.patch].iter().all(|&part| part <= 65535)
        })
    }

    fn valid(&self) -> bool {
        Self::valid_version(&self.version) && (1..=65535).contains(&self.build_number)
    }

    fn newer_than(&self, current: &Self) -> bool {
        self.valid() && current.valid() && self.build_number > current.build_number
            && semver::Version::parse(&self.version).unwrap() > semver::Version::parse(&current.version).unwrap()
    }

    fn label(&self, language: &LanguageStore) -> String {
        let build = self.build_number.to_string();
        language.t_args(
            "desktop.lite_update.build_label",
            &[("version", &self.version), ("build", &build)],
        )
    }
}

struct Task {
    phase: &'static str,
    message: Option<&'static str>,
    target: Option<Release>,
    received: u64,
    package: Option<TempDir>,
}

pub struct Updater {
    app: AppHandle,
    language: Arc<LanguageStore>,
    current: Option<Build>,
    task: Mutex<Task>,
}

impl Updater {
    pub fn new(app: AppHandle, language: Arc<LanguageStore>) -> Arc<Self> {
        let current = platform::current(&app).ok().filter(Build::valid);
        let message = current.is_none().then_some(VERSION);
        Arc::new(Self {
            app,
            language,
            current,
            task: Mutex::new(Task {
                phase: if message.is_some() { "failed" } else { "idle" },
                message, target: None, received: 0, package: None,
            }),
        })
    }

    pub fn on_started(&self) {
        // The new process has acquired the single-instance slot, bound the bridge
        // and created its own window. Launching an installer alone is not success.
        if let Some(result) = handoff::outcome(self.current.as_ref()) {
            let (phase, message, level, text) = match result {
                Ok(build) => {
                    let ver = build.label(&self.language);
                    (
                        "installed",
                        None,
                        MessageLevel::Info,
                        self.language
                            .t_args("desktop.lite_update.installed", &[("version", &ver)]),
                    )
                }
                Err(reason) => (
                    "failed",
                    Some(reason),
                    MessageLevel::Error,
                    self.language.t(reason),
                ),
            };
            let mut task = self.task.lock().unwrap();
            task.phase = phase;
            task.message = message;
            drop(task);
            let app = self.app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if let Some(window) = app.get_webview_window("main") {
                    MessageDialog::new().set_parent(&window).set_title(crate::TITLE)
                        .set_level(level).set_description(text).show();
                }
            });
        }
    }

    pub fn installing(&self) -> bool {
        matches!(self.task.lock().unwrap().phase, "confirming" | "installing")
    }

    pub fn closing(&self) -> bool {
        let mut task = self.task.lock().unwrap();
        if matches!(task.phase, "confirming" | "installing") { return false; }
        task.package = None;
        true
    }

    fn progress(&self, received: u64) {
        self.task.lock().unwrap().received = received;
    }

    pub fn handle(self: &Arc<Self>, path: &str) -> Reply {
        let mut task = self.task.lock().unwrap();
        let operation = match path {
            "/lite/update/state" => None,
            "/lite/update/check" => Some("checking"),
            "/lite/update/download" => Some("downloading"),
            "/lite/update/install" => Some("confirming"),
            _ => {
                return error(
                    StatusCode::NOT_FOUND,
                    "not_found",
                    &self.language.t("desktop.lite_update.err_unknown_op"),
                )
            }
        };
        if let Some(op) = operation {
            let allowed = match op {
                "checking" => matches!(task.phase, "idle" | "latest" | "failed" | "installed"),
                "downloading" => task.phase == "available",
                "confirming" => task.phase == "ready" && task.package.is_some(),
                _ => false,
            };
            if allowed && self.current.is_some() {
                task.phase = op;
                task.message = None;
                if op == "checking" {
                    task.target = None;
                    task.received = 0;
                }
                // Detach from the HTTP connection. Panel changes, page reloads and
                // cancelled fetches can neither restart nor cancel this job.
                let updater = self.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(message) = updater.run(op).await {
                        let mut task = updater.task.lock().unwrap();
                        task.phase = "failed";
                        task.message = Some(message);
                        task.package = None;
                    }
                });
            }
        }
        let localized_message = task
            .message
            .map(|reason| self.language.t(reason));
        let state = json!({
            "current": self.current, "phase": task.phase, "message": localized_message,
            "target": task.target.as_ref().map(|t| &t.build),
            "size": task.target.as_ref().map_or(0, |t| t.size), "received": task.received,
        });
        Response::builder().header(header::CONTENT_TYPE, "application/json; charset=utf-8")
            .body(full(state.to_string())).unwrap()
    }

    async fn run(&self, op: &str) -> Result<()> {
        let current = self.current.as_ref().ok_or(VERSION)?;
        if op == "checking" {
            let release = release::check().await?;
            let mut task = self.task.lock().unwrap();
            if release.build == *current {
                task.phase = "latest";
            } else if release.build.newer_than(current) {
                task.phase = "available";
                task.target = Some(release);
            } else {
                return Err("desktop.lite_update.err_downgrade");
            }
            return Ok(());
        }
        let release = self.task.lock().unwrap().target.clone().ok_or(FAILED)?;
        if !release.build.newer_than(current) { return Err(VERSION); }
        if op == "downloading" {
            let dir = tokio::task::spawn_blocking(handoff::workspace).await.map_err(|_| FAILED)??;
            release::download(&release, &dir.path().join(platform::PACKAGE), self).await?;
            self.task.lock().unwrap().phase = "verifying";
            let package = tokio::task::spawn_blocking(move || {
                platform::inspect(dir.path(), &release)?;
                Ok::<_, &'static str>(dir)
            }).await.map_err(|_| FAILED)??;
            let mut task = self.task.lock().unwrap();
            task.package = Some(package);
            task.phase = "ready";
            return Ok(());
        }

        let window = self.app.get_webview_window("main").ok_or(FAILED)?;
        let current_label = current.label(&self.language);
        let target_label = release.build.label(&self.language);
        let title = self.language.t("desktop.lite_update.confirm_title");
        let prompt = self.language.t_args(
            "desktop.lite_update.confirm_body",
            &[("current", &current_label), ("target", &target_label)],
        );
        let choice = tokio::task::spawn_blocking(move || {
            MessageDialog::new()
                .set_parent(&window)
                .set_title(title)
                .set_buttons(MessageButtons::OkCancel)
                .set_description(prompt)
                .show()
        })
        .await
        .map_err(|_| FAILED)?;
        if choice != MessageDialogResult::Ok {
            self.task.lock().unwrap().phase = "ready";
            return Ok(());
        }
        // A release may have been superseded, withdrawn or re-uploaded while ready.
        self.task.lock().unwrap().phase = "installing";
        if release::check().await? != release {
            return Err("desktop.lite_update.err_release_changed");
        }
        let dir = self.task.lock().unwrap().package.take().ok_or(FAILED)?;
        let current = current.clone();
        tokio::task::spawn_blocking(move || handoff::start(dir, current, release)).await.map_err(|_| FAILED)??;
        self.app.exit(0);
        Ok(())
    }
}

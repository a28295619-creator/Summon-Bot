use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::Value;

const RAW_META_JSON: &str = include_str!("../../../web/frontend/i18n/meta.json");
const RAW_COMMON_JSON: &str = include_str!("../../../web/frontend/i18n/common.json");
const RAW_MOBILE_JSON: &str = include_str!("../../../web/frontend/i18n/mobile.json");
const RAW_WEB_JSON: &str = include_str!("../../../web/frontend/i18n/web.json");
const RAW_DESKTOP_JSON: &str = include_str!("../../../web/frontend/i18n/desktop.json");

const MAX_SCOPE_LEN: usize = 200;
const MAX_PACK_JSON_BYTES: usize = 4 * 1024 * 1024;
const STORE_FILENAME: &str = "ui-language.json";

static TEMP_FILE_SEQ: AtomicU64 = AtomicU64::new(1);
static CATALOG: OnceLock<LanguageCatalog> = OnceLock::new();

#[derive(Debug, Clone)]
pub struct CatalogEntry {
    pub rev: u64,
    pub arg_counts: BTreeMap<String, usize>,
    pub protected_group: Option<String>,
    pub texts: HashMap<String, String>,
}

pub struct LanguageCatalog {
    locales: Vec<RawLocale>,
    matching: MatchingRules,
    pub entries: HashMap<String, CatalogEntry>,
    pub protected_groups: HashMap<String, Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMeta {
    locales: Vec<RawLocale>,
    matching: MatchingRules,
    #[serde(default)]
    protected_groups: HashMap<String, RawProtectedGroup>,
}

#[derive(Deserialize)]
struct RawLocale {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MatchingRules {
    language_matches: HashMap<String, String>,
    chinese: ChineseRules,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChineseRules {
    language: String,
    script_matches: HashMap<String, String>,
    region_matches_without_script: HashMap<String, String>,
}

#[derive(Deserialize)]
struct RawProtectedGroup {
    #[serde(default)]
    keys: Vec<String>,
}

impl LanguageCatalog {
    pub fn global() -> &'static Self {
        CATALOG.get_or_init(Self::load_embedded)
    }

    fn load_embedded() -> Self {
        let meta: RawMeta =
            serde_json::from_str(RAW_META_JSON).expect("valid embedded i18n/meta.json");
        let mut group_by_key: HashMap<String, String> = HashMap::new();
        let mut protected_groups: HashMap<String, Vec<String>> = HashMap::new();
        for (group_id, group_def) in meta.protected_groups {
            for key in &group_def.keys {
                group_by_key.insert(key.clone(), group_id.clone());
            }
            protected_groups.insert(group_id, group_def.keys);
        }

        let mut entries = HashMap::new();
        for raw_table in [RAW_COMMON_JSON, RAW_MOBILE_JSON, RAW_WEB_JSON, RAW_DESKTOP_JSON] {
            let parsed: HashMap<String, Value> =
                serde_json::from_str(raw_table).expect("valid embedded desktop i18n table");
            for (key, val) in parsed {
                let Some(obj) = val.as_object() else {
                    continue;
                };
                let rev = obj.get("rev").and_then(Value::as_u64).unwrap_or(1);
                let args: Vec<String> = obj
                    .get("args")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(ToOwned::to_owned)
                            .collect()
                    })
                    .unwrap_or_default();
                let explicit_group = obj
                    .get("protected")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                let protected_group = explicit_group.or_else(|| group_by_key.get(&key).cloned());
                if let Some(ref gid) = protected_group {
                    let list = protected_groups.entry(gid.clone()).or_default();
                    if !list.contains(&key) {
                        list.push(key.clone());
                    }
                }
                let mut texts = HashMap::new();
                for loc in meta.locales.iter().map(|item| item.id.as_str()) {
                    if let Some(text) = obj.get(loc).and_then(Value::as_str) {
                        if !text.is_empty() {
                            texts.insert(loc.to_string(), text.to_string());
                        }
                    }
                }
                let en_template = texts.get("en").map(String::as_str).unwrap_or("");
                let arg_counts = extract_placeholder_counts(en_template)
                    .unwrap_or_else(|| args.iter().map(|a| (a.clone(), 1usize)).collect());
                entries.insert(
                    key,
                    CatalogEntry {
                        rev,
                        arg_counts,
                        protected_group,
                        texts,
                    },
                );
            }
        }

        Self {
            locales: meta.locales,
            matching: meta.matching,
            entries,
            protected_groups,
        }
    }

    fn is_group_complete_for_locale(&self, group_id: &str, builtin_locale: &str) -> bool {
        let Some(keys) = self.protected_groups.get(group_id) else {
            return false;
        };
        keys.iter().all(|k| {
            self.entries.get(k).map_or(true, |entry| {
                entry
                    .texts
                    .get(builtin_locale)
                    .is_some_and(|s| !s.is_empty())
            })
        })
    }

    pub fn format_for_snapshot(
        &self,
        snapshot: &LanguageSnapshot,
        key: &str,
        args: &[(&str, &str)],
    ) -> String {
        let Some(entry) = self.entries.get(key) else {
            return key.to_string();
        };

        if let Some(ref group_id) = entry.protected_group {
            let target_builtin = match_single_bcp47_to_builtin(&snapshot.locale)
                .filter(|loc| self.is_group_complete_for_locale(group_id, loc))
                .unwrap_or("en");
            let template = entry
                .texts
                .get(target_builtin)
                .or_else(|| entry.texts.get("en"))
                .map(String::as_str)
                .unwrap_or(key);
            return format_single_pass(template, args);
        }

        if snapshot.mode == "personal" {
            if let Some(ref pack) = snapshot.pack {
                if let Some(personal_text) = valid_personal_entry(&pack.data, key, entry) {
                    return format_single_pass(personal_text, args);
                }
            }
            let template = entry.texts.get("en").map(String::as_str).unwrap_or(key);
            return format_single_pass(template, args);
        }

        let builtin = match_single_bcp47_to_builtin(&snapshot.locale).unwrap_or("en");
        let template = entry
            .texts
            .get(builtin)
            .or_else(|| entry.texts.get("en"))
            .map(String::as_str)
            .unwrap_or(key);
        format_single_pass(template, args)
    }
}

fn valid_personal_entry<'a>(
    pack_data: &'a Value,
    key: &str,
    catalog_entry: &CatalogEntry,
) -> Option<&'a str> {
    let item = pack_data.get("entries")?.get(key)?.as_object()?;
    let rev = item.get("rev")?.as_u64()?;
    if rev != catalog_entry.rev {
        return None;
    }
    let text = item.get("text")?.as_str()?;
    let counts = extract_placeholder_counts(text)?;
    if counts != catalog_entry.arg_counts {
        return None;
    }
    Some(text)
}

pub fn extract_placeholder_counts(template: &str) -> Option<BTreeMap<String, usize>> {
    let mut counts = BTreeMap::new();
    let bytes = template.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'{' => {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end] != b'}' {
                    let c = bytes[end];
                    if !(c.is_ascii_alphanumeric() || c == b'_') {
                        return None;
                    }
                    end += 1;
                }
                if end == start || end >= bytes.len() || bytes[end] != b'}' {
                    return None;
                }
                let name = &template[start..end];
                *counts.entry(name.to_string()).or_insert(0) += 1;
                i = end + 1;
            }
            b'}' => return None,
            _ => i += 1,
        }
    }
    Some(counts)
}

pub fn format_single_pass(template: &str, args: &[(&str, &str)]) -> String {
    if !template.contains('{') {
        return template.to_string();
    }
    let mut out = String::with_capacity(template.len() + 16);
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after_open = &rest[open + 1..];
        if let Some(close) = after_open.find('}') {
            let token = &after_open[..close];
            if !token.is_empty()
                && token
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                if let Some((_, val)) = args.iter().find(|(k, _)| *k == token) {
                    out.push_str(val);
                } else {
                    out.push('{');
                    out.push_str(token);
                    out.push('}');
                }
                rest = &after_open[close + 1..];
                continue;
            }
        }
        out.push('{');
        rest = after_open;
    }
    out.push_str(rest);
    out
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePackSource {
    pub account_id: String,
    pub node_id: String,
    pub room_id: String,
    pub message_id: String,
    pub file_id: String,
    pub revision: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePack {
    pub source: LanguagePackSource,
    pub data: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageSnapshot {
    pub epoch: u64,
    pub mode: String,
    pub locale: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pack: Option<LanguagePack>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum SaveLanguageRequest {
    Prepare(LanguagePreparation),
    Commit(LanguageTicket),
    Cancel(LanguageTicket),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LanguagePreparation {
    scope: String,
    node_id: String,
    expected_epoch: u64,
    mode: String,
    locale: Option<String>,
    pack: Option<LanguagePack>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LanguageTicket {
    ticket: String,
    scope: String,
    node_id: String,
    expected_epoch: u64,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum SaveLanguageReply {
    Prepared { ticket: String },
    Cancelled { cancelled: bool },
    Committed(LanguageSnapshot),
}

struct PendingLanguage {
    scope: String,
    node_id: String,
    epoch: u64,
    owner: String,
    choice: ValidatedChoice,
}

impl PendingLanguage {
    fn matches(&self, ticket: &LanguageTicket) -> bool {
        self.scope == ticket.scope && self.node_id == ticket.node_id
            && self.epoch == ticket.expected_epoch
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LanguageError {
    InvalidScope,
    EpochConflict,
    UnauthenticatedPersonalPack,
    InvalidMode,
    InvalidLocale,
    InvalidPack,
    Storage,
}

impl LanguageError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidScope => "invalid_scope",
            Self::EpochConflict => "epoch_conflict",
            Self::UnauthenticatedPersonalPack => "unauthenticated_scope",
            Self::InvalidMode => "invalid_mode",
            Self::InvalidLocale => "invalid_locale",
            Self::InvalidPack => "invalid_pack",
            Self::Storage => "language_store_error",
        }
    }

    pub fn message_key(&self) -> &'static str {
        match self {
            Self::InvalidScope
            | Self::InvalidMode
            | Self::InvalidLocale
            | Self::InvalidPack => "desktop.lang_invalid",
            Self::EpochConflict => "desktop.lite.lang_epoch_conflict",
            Self::UnauthenticatedPersonalPack => "desktop.lite.lang_unauthenticated",
            Self::Storage => "desktop.lite.lang_storage_error",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
enum BaseSelection {
    System,
    Builtin { locale: String },
}

impl Default for BaseSelection {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersonalRecord {
    locale: String,
    pack: LanguagePack,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedStore {
    #[serde(default)]
    epoch: u64,
    #[serde(default)]
    base: BaseSelection,
    #[serde(default)]
    last_scope: String,
    #[serde(default)]
    session_id: String,
    #[serde(default)]
    personal_packs: BTreeMap<String, PersonalRecord>,
}

enum ValidatedChoice {
    System,
    Builtin(String),
    Personal(PersonalRecord),
}

struct RuntimeStore {
    pending: HashMap<String, PendingLanguage>,
    persisted: PersistedStore,
    active_scope: String,
    authenticated_scope: String,
    session_id: String,
    last_system_locale: String,
}

pub struct LanguageStore {
    file_path: PathBuf,
    inner: Mutex<RuntimeStore>,
}

impl LanguageStore {
    pub fn open(storage_dir: PathBuf) -> Self {
        let _ = LanguageCatalog::global();
        let file_path = storage_dir.join(STORE_FILENAME);
        let persisted = load_persisted_file(&file_path);
        // A page-supplied account hint is never evidence of a login.
        let active_scope = String::new();
        let last_system_locale = resolve_system_locale();
        Self {
            file_path,
            inner: Mutex::new(RuntimeStore {
                pending: HashMap::new(),
                persisted,
                active_scope,
                authenticated_scope: String::new(),
                session_id: String::new(),
                last_system_locale,
            }),
        }
    }

    pub fn open_default_lite_dir() -> Option<Self> {
        let dir = dirs::data_local_dir()?.join("org.lin0.summon.lite");
        Some(Self::open(dir))
    }

    pub fn bind_session(&self, id: Option<&str>, confirmed: Option<&str>) {
        let mut guard = self.inner.lock().unwrap();
        let id = id.unwrap_or_default();
        let account = if id.is_empty() {
            String::new()
        } else if let Some(user) = confirmed {
            normalize_scope(Some(user)).unwrap_or_default()
        } else if id == guard.persisted.session_id {
            guard.persisted.last_scope.clone()
        } else {
            String::new()
        };
        if !account.is_empty() && guard.persisted.personal_packs.contains_key(&account)
            && (guard.persisted.session_id != id || guard.persisted.last_scope != account)
        {
            let mut candidate = guard.persisted.clone();
            candidate.session_id = id.to_owned();
            candidate.last_scope = account.clone();
            if atomic_write_store(&self.file_path, &candidate).is_ok() {
                guard.persisted = candidate;
            }
        }
        if guard.session_id != id || guard.authenticated_scope != account || guard.active_scope != account {
            guard.pending.clear();
        }
        guard.session_id = id.to_owned();
        guard.authenticated_scope = account.clone();
        guard.active_scope = account;
    }

    pub fn current_snapshot(&self) -> LanguageSnapshot {
        let guard = self.inner.lock().unwrap();
        snapshot_for(&guard.persisted, &guard.active_scope, &guard.last_system_locale)
    }

    pub fn t(&self, key: &str) -> String {
        self.t_args(key, &[])
    }

    pub fn t_args(&self, key: &str, args: &[(&str, &str)]) -> String {
        let snap = self.current_snapshot();
        LanguageCatalog::global().format_for_snapshot(&snap, key, args)
    }

    pub fn refresh_system_locale(&self) {
        let system_locale = resolve_system_locale();
        self.inner.lock().unwrap().last_system_locale = system_locale;
    }

    pub fn read_language(
        &self,
        raw_scope: Option<&str>,
        track_active_scope: bool,
    ) -> Result<LanguageSnapshot, LanguageError> {
        let scope = normalize_scope(raw_scope)?;
        let system_locale = resolve_system_locale();
        let mut guard = self.inner.lock().unwrap();
        let scope = if scope == guard.authenticated_scope { scope } else { String::new() };
        guard.last_system_locale = system_locale.clone();
        if track_active_scope && guard.active_scope != scope {
            guard.pending.clear();
            guard.active_scope = scope.clone();
        }
        Ok(snapshot_for(&guard.persisted, &scope, &system_locale))
    }

    pub fn save_language(
        &self,
        request: SaveLanguageRequest,
    ) -> Result<SaveLanguageReply, LanguageError> {
        let mut guard = self.inner.lock().unwrap();
        let (raw_scope, node, epoch) = match &request {
            SaveLanguageRequest::Cancel(t) => {
                if guard.pending.get(&t.ticket).is_some_and(|p| p.matches(t)) {
                    guard.pending.remove(&t.ticket);
                }
                return Ok(SaveLanguageReply::Cancelled { cancelled: true });
            }
            SaveLanguageRequest::Prepare(p) => (&p.scope, &p.node_id, p.expected_epoch),
            SaveLanguageRequest::Commit(t) => (&t.scope, &t.node_id, t.expected_epoch),
        };
        let scope = normalize_scope(Some(raw_scope))?;
        let owner = guard.authenticated_scope.clone();
        if scope != *raw_scope || scope != guard.active_scope || (!scope.is_empty() && scope != owner)
            || (!node.is_empty() && !validate_clean_id(node, 160))
        {
            return Err(LanguageError::InvalidScope);
        }
        if epoch != guard.persisted.epoch {
            return Err(LanguageError::EpochConflict);
        }

        // Each preparation owns its own frozen candidate, even if responses arrive out of order.
        let choice = match request {
            SaveLanguageRequest::Prepare(p) => {
                if p.pack.as_ref().is_some_and(|pack| pack.source.node_id != p.node_id) {
                    return Err(LanguageError::InvalidScope);
                }
                let choice = validate_save_choice(&scope, &p)?;
                static NEXT_TICKET: AtomicU64 = AtomicU64::new(1);
                let issued = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default().as_nanos();
                let ticket = format!("{issued}-{}", NEXT_TICKET.fetch_add(1, Ordering::Relaxed));
                guard.pending.insert(ticket.clone(), PendingLanguage {
                    scope, node_id: p.node_id, epoch, owner, choice,
                });
                return Ok(SaveLanguageReply::Prepared { ticket });
            }
            SaveLanguageRequest::Commit(t) => {
                if !guard.pending.get(&t.ticket).is_some_and(|p| p.matches(&t) && p.owner == owner) {
                    return Err(LanguageError::InvalidScope);
                }
                guard.pending.remove(&t.ticket).unwrap().choice
            }
            SaveLanguageRequest::Cancel(_) => unreachable!(),
        };
        let system_locale = resolve_system_locale();
        let mut candidate = guard.persisted.clone();
        candidate.epoch = candidate
            .epoch
            .checked_add(1)
            .ok_or(LanguageError::Storage)?;
        candidate.last_scope = scope.clone();
        candidate.session_id = guard.session_id.clone();

        match choice {
            ValidatedChoice::System => {
                candidate.base = BaseSelection::System;
                if !scope.is_empty() {
                    candidate.personal_packs.remove(&scope);
                }
            }
            ValidatedChoice::Builtin(locale) => {
                candidate.base = BaseSelection::Builtin { locale };
                if !scope.is_empty() {
                    candidate.personal_packs.remove(&scope);
                }
            }
            ValidatedChoice::Personal(record) => {
                candidate.personal_packs.insert(scope.clone(), record);
            }
        }

        atomic_write_store(&self.file_path, &candidate)?;

        guard.pending.clear();
        guard.persisted = candidate;
        guard.active_scope = scope.clone();
        guard.last_system_locale = system_locale.clone();
        Ok(SaveLanguageReply::Committed(snapshot_for(&guard.persisted, &scope, &system_locale)))
    }
}

pub fn translate_system_fallback(key: &str) -> String {
    let snap = LanguageSnapshot {
        epoch: 0,
        mode: "system".to_string(),
        locale: resolve_system_locale(),
        pack: None,
    };
    LanguageCatalog::global().format_for_snapshot(&snap, key, &[])
}

fn snapshot_for(persisted: &PersistedStore, scope: &str, system_locale: &str) -> LanguageSnapshot {
    if !scope.is_empty() {
        if let Some(personal) = persisted.personal_packs.get(scope) {
            return LanguageSnapshot {
                epoch: persisted.epoch,
                mode: "personal".to_string(),
                locale: personal.locale.clone(),
                pack: Some(personal.pack.clone()),
            };
        }
    }
    match &persisted.base {
        BaseSelection::System => LanguageSnapshot {
            epoch: persisted.epoch,
            mode: "system".to_string(),
            locale: system_locale.to_string(),
            pack: None,
        },
        BaseSelection::Builtin { locale } => LanguageSnapshot {
            epoch: persisted.epoch,
            mode: "builtin".to_string(),
            locale: locale.clone(),
            pack: None,
        },
    }
}

fn normalize_scope(raw: Option<&str>) -> Result<String, LanguageError> {
    let Some(raw) = raw else {
        return Ok(String::new());
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > MAX_SCOPE_LEN || trimmed.chars().any(char::is_control) {
        return Err(LanguageError::InvalidScope);
    }
    Ok(trimmed.to_string())
}

pub fn normalize_builtin_locale(raw: &str) -> Option<&'static str> {
    let trimmed = raw.trim();
    for candidate in LanguageCatalog::global().locales.iter().map(|item| item.id.as_str()) {
        if trimmed.eq_ignore_ascii_case(candidate) {
            return Some(candidate);
        }
    }
    None
}

pub fn normalize_bcp47_tag(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() < 2 || trimmed.len() > 64 || trimmed.contains('_') {
        return None;
    }
    let parts: Vec<&str> = trimmed.split('-').collect();
    if parts.is_empty() {
        return None;
    }
    let mut normalized = Vec::with_capacity(parts.len());
    let mut in_extension = false;
    for (idx, part) in parts.iter().enumerate() {
        if part.is_empty() || part.len() > 8 || !part.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return None;
        }
        if idx == 0 {
            let valid_primary = (2..=3).contains(&part.len()) || (4..=8).contains(&part.len());
            if !valid_primary || !part.bytes().all(|b| b.is_ascii_alphabetic()) {
                return None;
            }
            normalized.push(part.to_ascii_lowercase());
            continue;
        }
        if part.len() == 1 {
            in_extension = true;
            normalized.push(part.to_ascii_lowercase());
            continue;
        }
        if in_extension {
            normalized.push(part.to_ascii_lowercase());
        } else if part.len() == 4 && part.bytes().all(|b| b.is_ascii_alphabetic()) {
            let mut chars = part.chars();
            let first = chars.next()?.to_ascii_uppercase();
            let rest: String = chars.map(|c| c.to_ascii_lowercase()).collect();
            normalized.push(format!("{first}{rest}"));
        } else if (part.len() == 2 && part.bytes().all(|b| b.is_ascii_alphabetic()))
            || (part.len() == 3 && part.bytes().all(|b| b.is_ascii_digit()))
        {
            normalized.push(part.to_ascii_uppercase());
        } else {
            normalized.push(part.to_ascii_lowercase());
        }
    }
    if parts.last().is_some_and(|last| last.len() == 1) {
        return None;
    }
    Some(normalized.join("-"))
}

fn validate_clean_id(value: &str, max_len: usize) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty()
        && trimmed == value
        && value.len() <= max_len
        && !value.chars().any(char::is_control)
}

fn validate_pack(
    scope: &str,
    requested_locale: Option<&str>,
    pack: &LanguagePack,
) -> Result<String, LanguageError> {
    if scope.is_empty() {
        return Err(LanguageError::UnauthenticatedPersonalPack);
    }
    let src = &pack.source;
    if src.account_id != scope {
        return Err(LanguageError::InvalidPack);
    }
    if !validate_clean_id(&src.node_id, 160) {
        return Err(LanguageError::InvalidPack);
    }
    if !validate_clean_id(&src.room_id, 160)
        || !validate_clean_id(&src.message_id, 160)
        || !validate_clean_id(&src.file_id, 160)
    {
        return Err(LanguageError::InvalidPack);
    }
    if src.revision < 1 {
        return Err(LanguageError::InvalidPack);
    }

    let encoded_len = serde_json::to_vec(&pack.data)
        .map_err(|_| LanguageError::InvalidPack)?
        .len();
    if encoded_len > MAX_PACK_JSON_BYTES {
        return Err(LanguageError::InvalidPack);
    }

    let Some(obj) = pack.data.as_object() else {
        return Err(LanguageError::InvalidPack);
    };
    if obj.get("format").and_then(Value::as_u64) != Some(1) {
        return Err(LanguageError::InvalidPack);
    }
    let Some(version) = obj.get("version").and_then(Value::as_str) else {
        return Err(LanguageError::InvalidPack);
    };
    if version.len() != 36 || !version.bytes().enumerate().all(|(i, c)| {
        if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }
    }) {
        return Err(LanguageError::InvalidPack);
    }
    if !obj
        .get("catalog")
        .and_then(Value::as_u64)
        .is_some_and(|n| n >= 1)
    {
        return Err(LanguageError::InvalidPack);
    }
    let Some(raw_data_locale) = obj.get("locale").and_then(Value::as_str) else {
        return Err(LanguageError::InvalidPack);
    };
    let Some(data_locale) = normalize_bcp47_tag(raw_data_locale) else {
        return Err(LanguageError::InvalidLocale);
    };
    if let Some(req_loc) = requested_locale {
        let Some(norm_req) = normalize_bcp47_tag(req_loc) else {
            return Err(LanguageError::InvalidLocale);
        };
        if norm_req != data_locale {
            return Err(LanguageError::InvalidPack);
        }
    }
    let Some(entries) = obj.get("entries").and_then(Value::as_object) else {
        return Err(LanguageError::InvalidPack);
    };
    if entries.is_empty() {
        return Err(LanguageError::InvalidPack);
    }
    let catalog = LanguageCatalog::global();
    let mut usable = false;
    for (key, item) in entries {
        let Some(def) = catalog.entries.get(key) else { continue };
        if def.protected_group.is_some() || item.get("rev").and_then(Value::as_u64) != Some(def.rev) {
            continue;
        }
        let Some(text) = valid_personal_entry(&pack.data, key, def) else {
            return Err(LanguageError::InvalidPack);
        };
        if text.trim().is_empty() {
            return Err(LanguageError::InvalidPack);
        }
        usable = true;
    }
    if !usable {
        return Err(LanguageError::InvalidPack);
    }
    Ok(data_locale)
}

fn validate_save_choice(
    scope: &str,
    request: &LanguagePreparation,
) -> Result<ValidatedChoice, LanguageError> {
    match request.mode.as_str() {
        "system" => {
            if request.pack.is_some() {
                return Err(LanguageError::InvalidPack);
            }
            Ok(ValidatedChoice::System)
        }
        "builtin" => {
            if request.pack.is_some() {
                return Err(LanguageError::InvalidPack);
            }
            let raw = request.locale.as_deref().ok_or(LanguageError::InvalidLocale)?;
            let canonical = normalize_builtin_locale(raw).ok_or(LanguageError::InvalidLocale)?;
            Ok(ValidatedChoice::Builtin(canonical.to_string()))
        }
        "personal" => {
            if scope.is_empty() {
                return Err(LanguageError::UnauthenticatedPersonalPack);
            }
            let pack = request.pack.clone().ok_or(LanguageError::InvalidPack)?;
            let locale = validate_pack(scope, request.locale.as_deref(), &pack)?;
            Ok(ValidatedChoice::Personal(PersonalRecord { locale, pack }))
        }
        _ => Err(LanguageError::InvalidMode),
    }
}

/// Strict RFC 8259 duplicate-key check across all JSON object nesting levels.
pub fn ensure_no_duplicate_json_keys(raw: &str) -> Result<(), ()> {
    struct Scanner<'a> {
        bytes: &'a [u8],
        pos: usize,
    }

    impl<'a> Scanner<'a> {
        fn skip_ws(&mut self) {
            while self.pos < self.bytes.len()
                && matches!(self.bytes[self.pos], b' ' | b'\t' | b'\r' | b'\n')
            {
                self.pos += 1;
            }
        }

        fn parse_value(&mut self, depth: usize) -> Result<(), ()> {
            if depth > 64 {
                return Err(());
            }
            self.skip_ws();
            let Some(&b) = self.bytes.get(self.pos) else {
                return Err(());
            };
            match b {
                b'{' => self.parse_object(depth + 1),
                b'[' => self.parse_array(depth + 1),
                b'"' => {
                    self.parse_string()?;
                    Ok(())
                }
                b't' => self.expect_literal(b"true"),
                b'f' => self.expect_literal(b"false"),
                b'n' => self.expect_literal(b"null"),
                b'-' | b'0'..=b'9' => self.skip_number(),
                _ => Err(()),
            }
        }

        fn expect_literal(&mut self, lit: &[u8]) -> Result<(), ()> {
            if self.bytes.get(self.pos..self.pos + lit.len()) == Some(lit) {
                self.pos += lit.len();
                Ok(())
            } else {
                Err(())
            }
        }

        fn skip_number(&mut self) -> Result<(), ()> {
            let start = self.pos;
            if self.bytes.get(self.pos) == Some(&b'-') {
                self.pos += 1;
            }
            let digits_start = self.pos;
            while self
                .bytes
                .get(self.pos)
                .is_some_and(|c| c.is_ascii_digit())
            {
                self.pos += 1;
            }
            if self.pos == digits_start {
                return Err(());
            }
            if self.bytes.get(self.pos) == Some(&b'.') {
                self.pos += 1;
                let frac_start = self.pos;
                while self
                    .bytes
                    .get(self.pos)
                    .is_some_and(|c| c.is_ascii_digit())
                {
                    self.pos += 1;
                }
                if self.pos == frac_start {
                    return Err(());
                }
            }
            if matches!(self.bytes.get(self.pos), Some(b'e' | b'E')) {
                self.pos += 1;
                if matches!(self.bytes.get(self.pos), Some(b'+' | b'-')) {
                    self.pos += 1;
                }
                let exp_start = self.pos;
                while self
                    .bytes
                    .get(self.pos)
                    .is_some_and(|c| c.is_ascii_digit())
                {
                    self.pos += 1;
                }
                if self.pos == exp_start {
                    return Err(());
                }
            }
            if self.pos == start {
                Err(())
            } else {
                Ok(())
            }
        }

        fn parse_string(&mut self) -> Result<String, ()> {
            if self.bytes.get(self.pos) != Some(&b'"') {
                return Err(());
            }
            let start = self.pos;
            self.pos += 1;
            while self.pos < self.bytes.len() {
                match self.bytes[self.pos] {
                    b'"' => {
                        self.pos += 1;
                        let raw_slice =
                            std::str::from_utf8(&self.bytes[start..self.pos]).map_err(|_| ())?;
                        return serde_json::from_str::<String>(raw_slice).map_err(|_| ());
                    }
                    b'\\' => {
                        self.pos += 2;
                    }
                    c if c < 0x20 => return Err(()),
                    _ => {
                        self.pos += 1;
                    }
                }
            }
            Err(())
        }

        fn parse_array(&mut self, depth: usize) -> Result<(), ()> {
            self.pos += 1;
            self.skip_ws();
            if self.bytes.get(self.pos) == Some(&b']') {
                self.pos += 1;
                return Ok(());
            }
            loop {
                self.parse_value(depth)?;
                self.skip_ws();
                match self.bytes.get(self.pos) {
                    Some(b',') => self.pos += 1,
                    Some(b']') => {
                        self.pos += 1;
                        return Ok(());
                    }
                    _ => return Err(()),
                }
            }
        }

        fn parse_object(&mut self, depth: usize) -> Result<(), ()> {
            self.pos += 1;
            self.skip_ws();
            if self.bytes.get(self.pos) == Some(&b'}') {
                self.pos += 1;
                return Ok(());
            }
            let mut keys = HashSet::new();
            loop {
                self.skip_ws();
                let key = self.parse_string()?;
                if !keys.insert(key) {
                    return Err(());
                }
                self.skip_ws();
                if self.bytes.get(self.pos) != Some(&b':') {
                    return Err(());
                }
                self.pos += 1;
                self.parse_value(depth)?;
                self.skip_ws();
                match self.bytes.get(self.pos) {
                    Some(b',') => self.pos += 1,
                    Some(b'}') => {
                        self.pos += 1;
                        return Ok(());
                    }
                    _ => return Err(()),
                }
            }
        }
    }

    let mut scanner = Scanner {
        bytes: raw.as_bytes(),
        pos: 0,
    };
    scanner.parse_value(0)?;
    scanner.skip_ws();
    if scanner.pos != raw.len() {
        return Err(());
    }
    Ok(())
}

fn sanitize_loaded_store(mut store: PersistedStore) -> PersistedStore {
    store.base = match store.base {
        BaseSelection::System => BaseSelection::System,
        BaseSelection::Builtin { locale } => match normalize_builtin_locale(&locale) {
            Some(valid) => BaseSelection::Builtin {
                locale: valid.to_string(),
            },
            None => BaseSelection::System,
        },
    };
    if normalize_scope(Some(&store.last_scope)).is_err() {
        store.last_scope.clear();
    } else {
        store.last_scope = store.last_scope.trim().to_string();
    }

    let mut clean_packs = BTreeMap::new();
    let mut active_pack_corrupted = false;
    for (raw_scope, record) in store.personal_packs {
        let Ok(scope) = normalize_scope(Some(&raw_scope)) else {
            continue;
        };
        if scope.is_empty() {
            continue;
        }
        match validate_pack(&scope, Some(&record.locale), &record.pack) {
            Ok(valid_locale) => {
                clean_packs.insert(
                    scope,
                    PersonalRecord {
                        locale: valid_locale,
                        pack: record.pack,
                    },
                );
            }
            Err(_) => {
                if scope == store.last_scope {
                    active_pack_corrupted = true;
                }
            }
        }
    }
    if active_pack_corrupted {
        store.base = BaseSelection::System;
    }
    store.personal_packs = clean_packs;
    store
}

fn load_persisted_file(path: &Path) -> PersistedStore {
    let Ok(bytes) = fs::read(path) else {
        return PersistedStore::default();
    };
    if std::str::from_utf8(&bytes).ok().and_then(|s| ensure_no_duplicate_json_keys(s).ok()).is_none() {
        return PersistedStore::default();
    }
    let Ok(parsed) = serde_json::from_slice::<PersistedStore>(&bytes) else {
        return PersistedStore::default();
    };
    sanitize_loaded_store(parsed)
}

fn atomic_write_store(path: &Path, store: &PersistedStore) -> Result<(), LanguageError> {
    let Some(parent) = path.parent() else {
        return Err(LanguageError::Storage);
    };
    fs::create_dir_all(parent).map_err(|_| LanguageError::Storage)?;
    let payload = serde_json::to_vec(store).map_err(|_| LanguageError::Storage)?;
    let seq = TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!("{STORE_FILENAME}.tmp.{}.{seq}", std::process::id());
    let tmp_path = parent.join(tmp_name);

    let write_res = (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(&payload)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp_path, path)?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err(LanguageError::Storage);
    }
    Ok(())
}

pub fn match_system_locale<S: AsRef<str>>(preferred: &[S]) -> &'static str {
    for item in preferred {
        if let Some(matched) = match_single_bcp47_to_builtin(item.as_ref()) {
            return matched;
        }
    }
    "en"
}

pub fn match_single_bcp47_to_builtin(raw: &str) -> Option<&'static str> {
    let base = raw
        .trim()
        .split(['.', '@'])
        .next()
        .unwrap_or("")
        .trim();
    if base.is_empty() {
        return None;
    }
    let normalized = base.replace('_', "-");
    let mut subtags = normalized.split('-').filter(|s| !s.is_empty());
    let primary = subtags.next()?.to_ascii_lowercase();
    let rules = &LanguageCatalog::global().matching;
    let chinese = &rules.chinese;
    if primary != chinese.language {
        return normalize_builtin_locale(rules.language_matches.get(&primary)?);
    }
    let mut region = None;
    for sub in subtags {
        if sub.len() == 1 {
            break;
        }
        if sub.len() == 4 && sub.bytes().all(|b| b.is_ascii_alphabetic()) {
            let mut script = sub.to_ascii_lowercase();
            script[..1].make_ascii_uppercase();
            return normalize_builtin_locale(chinese.script_matches.get(&script)?);
        }
        if region.is_none()
            && ((sub.len() == 2 && sub.bytes().all(|b| b.is_ascii_alphabetic()))
                || (sub.len() == 3 && sub.bytes().all(|b| b.is_ascii_digit())))
        {
            region = Some(sub.to_ascii_uppercase());
        }
    }
    normalize_builtin_locale(chinese.region_matches_without_script.get(&region?)?)
}

pub fn resolve_system_locale() -> String {
    let preferred = os_preferred_languages();
    match_system_locale(&preferred).to_string()
}

fn os_preferred_languages() -> Vec<String> {
    let raw = os_locales::preferred_languages();
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(raw.len());
    for item in raw {
        let key = item.to_ascii_lowercase();
        if seen.insert(key) {
            out.push(item);
        }
    }
    out
}

#[cfg(target_os = "windows")]
mod os_locales {
    use std::ffi::c_void;

    const MUI_LANGUAGE_NAME: u32 = 0x0000_0008;
    const RRF_RT_REG_MULTI_SZ: u32 = 0x0000_0020;
    const ERROR_SUCCESS: u32 = 0;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserPreferredUILanguages(
            dwFlags: u32,
            pulNumLanguages: *mut u32,
            pwszLanguagesBuffer: *mut u16,
            pcchLanguagesBuffer: *mut u32,
        ) -> i32;

        fn GetUserDefaultLocaleName(lpLocaleName: *mut u16, cchLocaleName: i32) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(
            hkey: *mut c_void,
            lpSubKey: *const u16,
            lpValue: *const u16,
            dwFlags: u32,
            pdwType: *mut u32,
            pvData: *mut c_void,
            pcbData: *mut u32,
        ) -> u32;
    }

    fn wide_nul(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn parse_multi_sz(words: &[u16]) -> Vec<String> {
        let mut out = Vec::new();
        for chunk in words.split(|&ch| ch == 0) {
            if chunk.is_empty() {
                continue;
            }
            let text = String::from_utf16_lossy(chunk).trim().to_string();
            if !text.is_empty() {
                out.push(text);
            }
        }
        out
    }

    fn read_user_profile_languages() -> Vec<String> {
        let hkcu = (0x8000_0001u32 as i32 as isize) as *mut c_void;
        let subkey = wide_nul(r"Control Panel\International\User Profile");
        let value = wide_nul("Languages");
        let mut byte_len: u32 = 0;
        let status = unsafe {
            RegGetValueW(
                hkcu,
                subkey.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_MULTI_SZ,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &mut byte_len,
            )
        };
        if status != ERROR_SUCCESS || byte_len < 4 || byte_len > 65536 {
            return Vec::new();
        }
        let word_cap = (byte_len as usize + 1) / 2;
        let mut buf = vec![0u16; word_cap];
        let mut actual_bytes = (word_cap * 2) as u32;
        let status = unsafe {
            RegGetValueW(
                hkcu,
                subkey.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_MULTI_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr().cast::<c_void>(),
                &mut actual_bytes,
            )
        };
        if status != ERROR_SUCCESS {
            return Vec::new();
        }
        parse_multi_sz(&buf[..(actual_bytes as usize) / 2])
    }

    fn read_mui_ui_languages() -> Vec<String> {
        let mut count: u32 = 0;
        let mut cch: u32 = 0;
        let ok = unsafe {
            GetUserPreferredUILanguages(
                MUI_LANGUAGE_NAME,
                &mut count,
                std::ptr::null_mut(),
                &mut cch,
            )
        };
        if ok == 0 || cch == 0 || cch > 32768 {
            return Vec::new();
        }
        let mut buf = vec![0u16; cch as usize];
        let ok = unsafe {
            GetUserPreferredUILanguages(
                MUI_LANGUAGE_NAME,
                &mut count,
                buf.as_mut_ptr(),
                &mut cch,
            )
        };
        if ok == 0 {
            return Vec::new();
        }
        parse_multi_sz(&buf[..cch as usize])
    }

    fn read_default_locale() -> Option<String> {
        let mut buf = [0u16; 85];
        let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 1 {
            return None;
        }
        let slice = &buf[..(len as usize - 1)];
        let text = String::from_utf16_lossy(slice).trim().to_string();
        (!text.is_empty()).then_some(text)
    }

    pub(super) fn preferred_languages() -> Vec<String> {
        let profile = read_user_profile_languages();
        if !profile.is_empty() {
            return profile;
        }
        let mui = read_mui_ui_languages();
        if !mui.is_empty() {
            return mui;
        }
        read_default_locale().into_iter().collect()
    }
}

#[cfg(target_os = "macos")]
mod os_locales {
    use std::ffi::{c_char, c_void, CStr};

    type CFArrayRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFTypeRef = *const c_void;
    type CFIndex = isize;
    type CFStringEncoding = u32;

    const K_CF_STRING_ENCODING_UTF8: CFStringEncoding = 0x0800_0100;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFLocaleCopyPreferredLanguages() -> CFArrayRef;
        fn CFArrayGetCount(theArray: CFArrayRef) -> CFIndex;
        fn CFArrayGetValueAtIndex(theArray: CFArrayRef, idx: CFIndex) -> *const c_void;
        fn CFStringGetLength(theString: CFStringRef) -> CFIndex;
        fn CFStringGetMaximumSizeForEncoding(
            length: CFIndex,
            encoding: CFStringEncoding,
        ) -> CFIndex;
        fn CFStringGetCString(
            theString: CFStringRef,
            buffer: *mut c_char,
            bufferSize: CFIndex,
            encoding: CFStringEncoding,
        ) -> u8;
        fn CFRelease(cf: CFTypeRef);
    }

    pub(super) fn preferred_languages() -> Vec<String> {
        let mut out = Vec::new();
        unsafe {
            let array = CFLocaleCopyPreferredLanguages();
            if array.is_null() {
                return out;
            }
            let count = CFArrayGetCount(array);
            for idx in 0..count {
                let item = CFArrayGetValueAtIndex(array, idx);
                if item.is_null() {
                    continue;
                }
                let len = CFStringGetLength(item);
                if len <= 0 {
                    continue;
                }
                let cap = CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8)
                    .saturating_add(1);
                if cap <= 1 || cap > 512 {
                    continue;
                }
                let mut buf = vec![0 as c_char; cap as usize];
                if CFStringGetCString(item, buf.as_mut_ptr(), cap, K_CF_STRING_ENCODING_UTF8) != 0 {
                    if let Ok(text) = CStr::from_ptr(buf.as_ptr()).to_str() {
                        let trimmed = text.trim();
                        if !trimmed.is_empty() {
                            out.push(trimmed.to_string());
                        }
                    }
                }
            }
            CFRelease(array);
        }
        out
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod os_locales {
    pub(super) fn preferred_languages() -> Vec<String> {
        let mut out = Vec::new();
        if let Ok(list) = std::env::var("LANGUAGE") {
            for item in list.split(':') {
                let trimmed = item.trim();
                if !trimmed.is_empty() && trimmed != "C" && trimmed != "POSIX" {
                    out.push(trimmed.to_string());
                }
            }
        }
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(key) {
                let trimmed = val.trim();
                if !trimmed.is_empty() && trimmed != "C" && trimmed != "POSIX" {
                    out.push(trimmed.to_string());
                }
            }
        }
        out
    }
}

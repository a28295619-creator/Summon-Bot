import Foundation

// Keep projected text separate from the original question, options and submitted answers.
struct SummonReinviteLabels {
    let name: String
    let i18n: SummonI18n
    var body: String { i18n.t("protect.auth.grant.reinvite_body", ["name": name]) }
    var title: String { i18n.t("protect.auth.grant.reinvite_title") }
    var question: String { i18n.t("protect.auth.grant.reinvite_question", ["name": name]) }

    func option(_ id: String) -> String? {
        switch id {
        case "invite": return i18n.t("protect.auth.grant.reinvite_invite")
        case "decline": return i18n.t("protect.auth.grant.reinvite_decline")
        default: return nil
        }
    }
}

extension SummonJSONValue {
    func reinviteLabels(_ i18n: SummonI18n) -> SummonReinviteLabels? {
        let hint = self["ui_hint"]
        guard self["kind"].string == "confirm", hint["kind"].string == "reinvite",
              let name = hint["name"].string, !name.isEmpty,
              let questions = self["questions"].array, questions.count == 1,
              questions[0]["id"].string == "reinvite",
              let options = questions[0]["options"].array, options.count == 2,
              Set(options.compactMap { $0["id"].string }) == Set(["invite", "decline"]) else { return nil }
        return SummonReinviteLabels(name: name, i18n: i18n)
    }

    func approvalText(_ i18n: SummonI18n) -> String? {
        let hint = self["ui_hint"]
        guard self["kind"].string == "approval", let detail = hint["detail"].string else { return nil }
        switch hint["kind"].string {
        case "codex_command": return i18n.t("protect.auth.exec.codex_command") + "\n" + detail
        case "codex_files": return i18n.t("protect.auth.exec.codex_files") + "\n" + detail
        default: return nil
        }
    }

    func pendingApprovalText(_ i18n: SummonI18n) -> String? {
        self["pending_requests"].array?.first?.approvalText(i18n)
    }

    func staminaLabel(_ i18n: SummonI18n) -> String {
        let raw = self["stamina"]["text"].string ?? ""
        let original = raw.isEmpty ? i18n.t("models.stamina.ready") : raw
        let hint = self["stamina_ui"]
        let value: String
        switch hint["kind"].string {
        case "ready": value = i18n.t("models.stamina.ready")
        case "unavailable": value = i18n.t("models.stamina.unavailable")
        case "balance":
            guard let amount = hint["balanceLabel"].string, !amount.isEmpty else { return original }
            value = i18n.t("models.stamina.balance", ["amount": amount])
        case "windows":
            guard let windows = hint["windows"].array, !windows.isEmpty else { return original }
            let now = Date()
            var parts: [String] = []
            for window in windows.prefix(2) {
                guard let raw = window["remainingPercent"].double else { return original }
                let percent = Int(max(0, min(100, raw)).rounded())
                let key: String
                switch window["durationMinutes"].double {
                case 300: key = "models.stamina.five_hours"
                case 10080: key = "models.stamina.weekly"
                case 43200: key = "models.stamina.monthly"
                default: key = "models.stamina.remaining"
                }
                var text = i18n.t(key, ["percent": percent])
                if percent <= 20, let reset = SummonDate.parse(window["resetsAt"].string), reset > now {
                    let minutes = ceil(reset.timeIntervalSince(now) / 60)
                    let hours = (minutes / 60).rounded()
                    let number = minutes < 60 ? minutes : (hours < 48 ? hours : (hours / 24).rounded())
                    let unit = minutes < 60 ? "m" : (hours < 48 ? "h" : "d")
                    let time = number.formatted(.number.locale(i18n.foundationLocale)) + unit
                    text += " · " + i18n.t("models.stamina.reset", ["time": time])
                }
                parts.append(text)
            }
            value = parts.joined(separator: " / ")
        default: return original
        }
        return hint["stale"].bool == true ? value + " · " + i18n.t("models.stamina.cached") : value
    }

    func packProgress(_ i18n: SummonI18n) -> String? {
        guard self["kind"].string == "ui_pack", let locale = self["locale"].string, !locale.isEmpty,
              let done = self["done"].double, let total = self["total"].double,
              done >= 0, total >= done, total <= 9_007_199_254_740_991,
              done.rounded() == done, total.rounded() == total else { return nil }
        return i18n.t("activity.ui_pack_progress", ["locale": locale, "done": Int64(done), "total": Int64(total)])
    }
}

extension SummonSpeedTarget {
    func displayReason(_ i18n: SummonI18n) -> String? {
        guard let hint = reason_ui else { return reason }
        switch hint["kind"].string {
        case "unconfigured": return i18n.t("protect.billing.speed.reason_unconfigured")
        case "unsupported", "connection_changed":
            guard let target = hint["target"].string, !target.isEmpty else { return reason }
            let key = hint["kind"].string == "unsupported" ? "protect.billing.speed.reason_unsupported"
                : "protect.billing.speed.reason_connection_changed"
            return i18n.t(key, ["target": target])
        case "billing_changed": return i18n.t("protect.billing.speed.reason_billing_changed")
        case "paused": return i18n.t("protect.billing.speed.reason_paused")
        default: return reason
        }
    }
}

extension SummonMessage {
    func platformBody(_ i18n: SummonI18n) -> String? {
        guard !isOwn else { return nil }
        return prompt?.reinviteLabels(i18n)?.body ?? ui_hint?.packProgress(i18n)
    }
}

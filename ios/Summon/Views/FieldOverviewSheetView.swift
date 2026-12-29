import SwiftUI

struct FieldOverviewSheetView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    var embedded = false
    var onOpenRoom: ((String) -> Void)? = nil
    @State private var loading = false
    @State private var busyID: String?
    @State private var error: String?

    private var overview: SummonJSONValue { store.fieldOverview }
    private var tensions: [SummonJSONValue] { overview["tensions"].array ?? [] }
    private var mandates: [SummonJSONValue] { overview["mandates"].array ?? [] }
    private var ideas: [SummonJSONValue] { overview["ideas"].array ?? [] }
    private var followUpActions: [SummonJSONValue] { overview["follow_up_actions"].array ?? [] }
    private var activeExperiments: [SummonJSONValue] { overview["active_experiments"].array ?? [] }
    private var subscriptions: [SummonJSONValue] { overview["subscriptions"].array ?? [] }
    private var recentDecisions: [SummonJSONValue] { overview["recent_decisions"].array ?? [] }
    private var cognitionSummary: SummonJSONValue { overview["cognition_summary"] }
    private var budgetLedger: SummonJSONValue { overview["budget_ledger"] }
    private var pulse: [SummonJSONValue] { overview["recent_pulse"].array ?? [] }
    private var wakeStats: SummonJSONValue { overview["wake_stats"] }
    private var proactive: SummonJSONValue {
        overview["proactive_settings"].object != nil ? overview["proactive_settings"] : store.proactiveSettings
    }
    private var implicitEnabled: Bool { proactive["implicit_proactive_enabled"].bool != false }
    private var l4ShadowEnabled: Bool { proactive["l4_shadow_enabled"].bool == true }
    private var quietEnabled: Bool { proactive["quiet_hours"]["enabled"].bool != false }
    private var quietStart: String { proactive["quiet_hours"]["start"].string ?? "23:00" }
    private var quietEnd: String { proactive["quiet_hours"]["end"].string ?? "08:00" }

    private func tensionTypeTitle(_ value: String) -> String {
        switch value {
        case "cognitive": return i18n.t("mobile.field.kind_cognitive")
        case "action": return i18n.t("mobile.field.kind_action")
        case "interaction": return i18n.t("mobile.field.kind_interaction")
        default: return ""
        }
    }

    private func mandateStatusTitle(_ value: String) -> String {
        switch value {
        case "draft": return i18n.t("mobile.field.status_draft")
        case "active": return i18n.t("mobile.field.status_active")
        case "paused": return i18n.t("mobile.field.status_paused")
        case "revoked": return i18n.t("mobile.field.status_revoked")
        case "expired": return i18n.t("mobile.field.status_expired")
        case "superseded": return i18n.t("mobile.field.status_superseded")
        default: return value.isEmpty ? i18n.t("mobile.field.status_unknown") : value
        }
    }

    private func domainTitle(_ domain: String) -> String {
        switch domain {
        case "external.watch": return i18n.t("mobile.field.domain_watch")
        case "capability": return i18n.t("mobile.field.domain_capability")
        case "team.reflect": return i18n.t("mobile.field.domain_reflect")
        case "personal.rhythm": return i18n.t("mobile.field.domain_rhythm")
        case "host.onboarding": return i18n.t("mobile.field.domain_onboarding")
        case "room.work": return i18n.t("mobile.field.domain_room_work")
        default: return domain.isEmpty ? i18n.t("mobile.field.domain_fallback") : domain
        }
    }

    var body: some View {
        Group {
            if embedded {
                contentList
            } else {
                NavigationStack { contentList }
            }
        }
    }

    private var contentList: some View {
        List {
            if let error {
                Section { InlineError(message: error) }
            }
            proactiveControls
            experimentsSection
            followUpActionsSection
            mandatesSection
            tensionsSection
            ideasSection
            subscriptionsSection
            decisionsSection
            if !pulse.isEmpty {
                Section(i18n.t("mobile.field.cross_room_signals")) {
                    ForEach(Array(pulse.enumerated()), id: \.offset) { _, item in
                        Text(item["summary"].string ?? item["tag"].string ?? "")
                            .summonFont(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle(i18n.t("mobile.settings.diagnostics_entry"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !embedded {
                ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.close")) { dismiss() } }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Task { await reload() }
                } label: { Image(systemName: "arrow.clockwise") }
                .accessibilityLabel(i18n.t("common.refresh"))
                .disabled(loading)
            }
        }
        .task { await reload() }
    }

    @ViewBuilder
    private var proactiveControls: some View {
        Section(i18n.t("mobile.field.autonomy_section")) {
            HStack {
                Text(i18n.t("mobile.field.glances_1h"))
                Spacer()
                Text(i18n.t("mobile.field.count_times", ["count": wakeStats["glances_last_hour"].int ?? 0])).foregroundStyle(.secondary)
            }
            HStack {
                Text(i18n.t("mobile.field.private_mains_1h"))
                Spacer()
                Text(i18n.t("mobile.field.count_times", ["count": wakeStats["private_mains_last_hour"].int ?? 0])).foregroundStyle(.secondary)
            }
            HStack {
                Text(i18n.t("mobile.field.circuit_breaker"))
                Spacer()
                Text(i18n.t(wakeStats["tripped"].bool == true ? "mobile.field.breaker_cooling" : "mobile.field.breaker_normal"))
                    .foregroundStyle(wakeStats["tripped"].bool == true ? .orange : .secondary)
            }
            HStack {
                Text(i18n.t("mobile.field.category_stats"))
                Spacer()
                Text(i18n.t("mobile.field.category_line", [
                    "ext": cognitionSummary["external_event_tensions"].int ?? 0,
                    "followup": cognitionSummary["followup_tensions"].int ?? 0,
                    "disc": cognitionSummary["autonomous_discoveries"].int ?? 0,
                    "shadow": cognitionSummary["shadow_decisions"].int ?? 0,
                ]))
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
            }
            let todayCalls = budgetLedger["today"]["calls"].int ?? 0
            let todayTokens = (budgetLedger["today"]["measured_tokens"].int ?? 0) + (budgetLedger["today"]["estimated_tokens"].int ?? 0)
            let activeRes = budgetLedger["active_autonomous_reservations"].int ?? 0
            HStack {
                Text(i18n.t("mobile.field.today_budget_label"))
                Spacer()
                Text(i18n.t("mobile.field.today_budget_line", [
                    "calls": todayCalls,
                    "tokens": todayTokens,
                    "reserved": activeRes,
                ]))
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
            }
            Toggle(i18n.t("mobile.field.allow_discovery_full"), isOn: Binding(
                get: { implicitEnabled },
                set: { value in
                    Task {
                        do { try await store.updateProactiveSettings(["implicit_proactive_enabled": .bool(value)]) }
                        catch { self.error = error.localizedDescription }
                    }
                }
            ))
            Toggle(i18n.t("mobile.field.l4_shadow_toggle"), isOn: Binding(
                get: { l4ShadowEnabled },
                set: { value in
                    Task {
                        do { try await store.updateProactiveSettings(["l4_shadow_enabled": .bool(value)]) }
                        catch { self.error = error.localizedDescription }
                    }
                }
            ))
            Toggle(i18n.t("mobile.settings.quiet_hours", ["start": quietStart, "end": quietEnd]), isOn: Binding(
                get: { quietEnabled },
                set: { value in
                    Task {
                        do {
                            try await store.updateProactiveSettings([
                                "quiet_hours": .object([
                                    "enabled": .bool(value),
                                    "start": .string(quietStart),
                                    "end": .string(quietEnd),
                                ])
                            ])
                        } catch { self.error = error.localizedDescription }
                    }
                }
            ))
        }
    }

    @ViewBuilder
    private var tensionsSection: some View {
        Section(i18n.t("mobile.field.tensions_section", ["count": tensions.count])) {
            if tensions.isEmpty {
                Text(i18n.t(loading ? "common.loading" : "mobile.field.tensions_empty"))
                    .foregroundStyle(.secondary)
                    .summonFont(.footnote)
            } else {
                ForEach(Array(tensions.enumerated()), id: \.offset) { _, item in
                    let id = item["id"].string ?? ""
                    let rev = item["revision"].int
                    let domain = item["domain"].string ?? ""
                    let typeTag = tensionTypeTitle(item["tension_type"].string ?? "")
                    let subject = item["subject"].string ?? ""
                    let summary = item["summary"].string ?? ""
                    let roomID = item["room_id"].string
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(typeTag.isEmpty ? domainTitle(domain) : "\(domainTitle(domain)) · \(typeTag)")
                                .summonFont(.caption, weight: .semibold)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Color.accentColor.opacity(0.12), in: Capsule())
                            if !subject.isEmpty {
                                Text(subject).summonFont(.caption2).foregroundStyle(.secondary).lineLimit(1)
                            }
                            Spacer()
                            Button(i18n.t("mobile.field.stop_watching")) {
                                busyID = id
                                Task {
                                    defer { busyID = nil }
                                    do { try await store.dismissFieldTension(id: id, revision: rev) }
                                    catch { self.error = error.localizedDescription }
                                }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .disabled(busyID == id)
                        }
                        Text(summary).summonFont(.subheadline)
                        if let waitReason = item["wait_reason"].string, !waitReason.isEmpty {
                            Text(i18n.t("mobile.field.wait_condition", ["reason": waitReason]))
                                .summonFont(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if let roomID, let room = store.room(id: roomID), let onOpenRoom {
                            Button(i18n.t("mobile.field.room_button", ["name": room.name])) {
                                dismiss()
                                onOpenRoom(roomID)
                            }
                            .summonFont(.caption)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }

    @ViewBuilder
    private var mandatesSection: some View {
        Section(i18n.t("mobile.field.mandates_section", ["count": mandates.count])) {
            if mandates.isEmpty {
                Text(i18n.t("mobile.field.mandates_empty"))
                    .foregroundStyle(.secondary)
                    .summonFont(.footnote)
            } else {
                ForEach(Array(mandates.enumerated()), id: \.offset) { _, item in
                    let id = item["id"].string ?? ""
                    let version = item["version"].int
                    let status = item["status"].string ?? ""
                    let title = item["title"].string ?? id
                    let summary = item["summary"].string ?? item["goal_summary"].string ?? item["scope_summary"].string ?? ""
                    let runs = item["usage_ledger"]["total_runs"].int ?? 0
                    let minutes = Int(item["usage_ledger"]["total_minutes"].double ?? 0)
                    let maxCost = item["resources"]["max_cost_usd"].double ?? 0
                    let freqMax = item["frequency_limit"]["max_per_period"].int
                    let freqHrs = item["frequency_limit"]["period_hours"].int
                    let freqLabel = (freqMax != nil && freqHrs != nil)
                        ? i18n.t("mobile.field.freq_limit", ["hours": freqHrs!, "max": freqMax!])
                        : i18n.t("mobile.field.freq_unlimited")
                    let durLimit = item["duration_limit_minutes"].int
                    let durLabel = durLimit.map { i18n.t("mobile.field.dur_limit", ["minutes": $0]) } ?? i18n.t("mobile.field.dur_unlimited")
                    let validUntil = item["valid_until"].string ?? item["expires_at"].string ?? ""
                    let expiryLabel = validUntil.isEmpty
                        ? i18n.t("mobile.field.valid_long_term")
                        : i18n.t("mobile.field.valid_until", ["date": SummonFormat.calendarDay(validUntil, i18n: i18n)])
                    let allowedList = (item["allowed_actions"].array ?? []).compactMap { $0.string }
                    let forbiddenList = (item["forbidden_actions"].array ?? []).compactMap { $0.string }
                    let deliveryTarget = item["delivery_target"].string ?? ""
                    let termsSummary = [
                        allowedList.isEmpty ? "" : i18n.t("mobile.field.allowed_list", ["items": allowedList.joined(separator: ", ")]),
                        forbiddenList.isEmpty ? "" : i18n.t("mobile.field.forbidden_list", ["items": forbiddenList.joined(separator: ", ")]),
                        deliveryTarget.isEmpty ? "" : i18n.t("mobile.field.deliver_to", ["target": deliveryTarget]),
                    ].filter { !$0.isEmpty }.joined(separator: " · ")
                    let costLabel = maxCost > 0
                        ? i18n.t("mobile.field.budget_cap", ["amount": String(format: "%.2f", locale: i18n.foundationLocale, maxCost)])
                        : i18n.t("mobile.field.no_extra_paid")
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(title).summonFont(.subheadline, weight: .semibold)
                            Spacer()
                            Text("\(mandateStatusTitle(status)) · v\(version ?? 1)")
                                .summonFont(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        if !summary.isEmpty {
                            Text(summary).summonFont(.footnote).foregroundStyle(.secondary)
                        }
                        if !termsSummary.isEmpty {
                            Text(termsSummary).summonFont(.caption2).foregroundStyle(.secondary)
                        }
                        Text(i18n.t("mobile.field.mandate_stats_line", [
                            "runs": runs,
                            "minutes": minutes,
                            "freq": freqLabel,
                            "dur": durLabel,
                            "expiry": expiryLabel,
                            "cost": costLabel,
                        ]))
                            .summonFont(.caption2)
                            .foregroundStyle(.secondary)
                        mandateActions(id: id, status: status, version: version)
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }

    @ViewBuilder
    private func mandateActions(id: String, status: String, version: Int?) -> some View {
        HStack(spacing: 8) {
            if status == "draft" {
                Button(i18n.t("mobile.protect.mandate.confirm")) {
                    busyID = id
                    Task {
                        defer { busyID = nil }
                        do {
                            try await store.actOnMandate(id, action: "confirm", version: version)
                            _ = try await store.loadFieldOverview()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
                .disabled(busyID == id)
            }
            if status == "active" {
                Button(i18n.t("mobile.protect.mandate.pause")) {
                    busyID = id
                    Task {
                        defer { busyID = nil }
                        do {
                            try await store.actOnMandate(id, action: "pause", version: version)
                            _ = try await store.loadFieldOverview()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busyID == id)
            }
            if status == "paused" {
                Button(i18n.t("mobile.protect.mandate.resume")) {
                    busyID = id
                    Task {
                        defer { busyID = nil }
                        do {
                            try await store.actOnMandate(id, action: "resume", version: version)
                            _ = try await store.loadFieldOverview()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
                .disabled(busyID == id)
            }
            if status == "draft" || status == "active" || status == "paused" {
                Button(i18n.t("mobile.protect.mandate.revoke"), role: .destructive) {
                    busyID = id
                    Task {
                        defer { busyID = nil }
                        do {
                            try await store.actOnMandate(id, action: "revoke", version: version)
                            _ = try await store.loadFieldOverview()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busyID == id)
            }
        }
    }

    @ViewBuilder
    private var ideasSection: some View {
        Section(i18n.t("mobile.field.ideas_section", ["count": ideas.count])) {
            if ideas.isEmpty {
                Text(i18n.t("mobile.field.ideas_empty"))
                    .foregroundStyle(.secondary)
                    .summonFont(.footnote)
            } else {
                ForEach(Array(ideas.enumerated()), id: \.offset) { _, item in
                    let id = item["id"].string ?? ""
                    let title = item["title"].string ?? i18n.t("mobile.field.idea_fallback")
                    let summary = item["summary"].string ?? ""
                    let suggested = item["suggested_action"].string ?? ""
                    VStack(alignment: .leading, spacing: 6) {
                        Text(title).summonFont(.subheadline, weight: .semibold)
                        if !summary.isEmpty { Text(summary).summonFont(.footnote).foregroundStyle(.secondary) }
                        if !suggested.isEmpty { Text(i18n.t("mobile.field.suggested_action", ["action": suggested])).summonFont(.caption).foregroundStyle(.secondary) }
                        HStack(spacing: 8) {
                            Button(i18n.t("mobile.field.adopt_and_run")) {
                                busyID = id
                                Task {
                                    defer { busyID = nil }
                                    do {
                                        let roomID = try await store.actOnFieldIdea(id: id, action: "adopt")
                                        if let roomID, let onOpenRoom {
                                            dismiss()
                                            onOpenRoom(roomID)
                                        }
                                    } catch { self.error = error.localizedDescription }
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busyID == id)

                            Button(i18n.t("mobile.hub.later")) {
                                busyID = id
                                Task {
                                    defer { busyID = nil }
                                    do { _ = try await store.actOnFieldIdea(id: id, action: "snooze") }
                                    catch { self.error = error.localizedDescription }
                                }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .disabled(busyID == id)

                            Button(i18n.t("mobile.failure.ignore")) {
                                busyID = id
                                Task {
                                    defer { busyID = nil }
                                    do { _ = try await store.actOnFieldIdea(id: id, action: "dismiss") }
                                    catch { self.error = error.localizedDescription }
                                }
                            }
                            .controlSize(.small)
                            .foregroundStyle(.secondary)
                            .disabled(busyID == id)
                        }
                        .padding(.top, 2)
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }

    @ViewBuilder
    private var experimentsSection: some View {
        if !activeExperiments.isEmpty {
            Section(i18n.t("mobile.field.experiments_section", ["count": activeExperiments.count])) {
                ForEach(Array(activeExperiments.enumerated()), id: \.offset) { _, item in
                    let title = item["title"].string ?? item["experiment_id"].string ?? i18n.t("mobile.field.experiment_fallback")
                    let status = item["status"].string ?? ""
                    let verdict = item["evaluation_verdict"].string ?? ""
                    let objective = item["objective"].string ?? ""
                    let observed = item["observed_result"].string ?? ""
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(title).summonFont(.subheadline, weight: .semibold)
                            Spacer()
                            Text(verdict.isEmpty ? status : "\(status) · \(verdict)")
                                .summonFont(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        if !objective.isEmpty { Text(objective).summonFont(.footnote).foregroundStyle(.secondary) }
                        if !observed.isEmpty { Text(i18n.t("mobile.field.observed_line", ["text": observed])).summonFont(.caption).foregroundStyle(.secondary) }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    @ViewBuilder
    private var followUpActionsSection: some View {
        if !followUpActions.isEmpty {
            Section(i18n.t("mobile.field.followups_section", ["count": followUpActions.count])) {
                ForEach(Array(followUpActions.enumerated()), id: \.offset) { _, item in
                    let id = item["id"].string ?? ""
                    let kind = item["action_kind"].string ?? "action"
                    let status = item["status"].string ?? ""
                    let summary = item["summary"].string ?? item["target_id"].string ?? ""
                    let retryReason = item["retry_reason"].string ?? ""
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(kind).summonFont(.caption, weight: .semibold)
                            Text(status).summonFont(.caption2).foregroundStyle(.secondary)
                            Spacer()
                            if !id.isEmpty {
                                Button(i18n.t("common.cancel")) {
                                    busyID = id
                                    Task {
                                        defer { busyID = nil }
                                        do { try await store.cancelFieldAction(id: id) }
                                        catch { self.error = error.localizedDescription }
                                    }
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                                .disabled(busyID == id)
                            }
                        }
                        if !summary.isEmpty { Text(summary).summonFont(.footnote).foregroundStyle(.secondary) }
                        if !retryReason.isEmpty { Text(i18n.t("mobile.field.note_line", ["text": retryReason])).summonFont(.caption2).foregroundStyle(.secondary) }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    @ViewBuilder
    private var subscriptionsSection: some View {
        if !subscriptions.isEmpty {
            Section(i18n.t("mobile.field.subscriptions_section", ["count": subscriptions.count])) {
                ForEach(Array(subscriptions.enumerated()), id: \.offset) { _, item in
                    let sourceId = item["source_id"].string ?? ""
                    let sourceType = item["source_type"].string ?? ""
                    let desc = item["description"].string ?? ""
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(sourceId).summonFont(.subheadline, weight: .medium)
                            Spacer()
                            Text(item["enabled"].bool == false ? i18n.t("common.disabled") : sourceType)
                                .summonFont(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        if !desc.isEmpty { Text(desc).summonFont(.caption).foregroundStyle(.secondary) }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    @ViewBuilder
    private var decisionsSection: some View {
        if !recentDecisions.isEmpty {
            Section(i18n.t("mobile.field.decisions_section", ["count": min(recentDecisions.count, 10)])) {
                ForEach(Array(recentDecisions.prefix(10).enumerated()), id: \.offset) { _, item in
                    let isShadow = item["shadow"].bool == true
                    let dType = item["decision_type"].string ?? "reflection"
                    let rationale = item["rationale"].string ?? item["abandon_reason"].string ?? item["ai_introduced_choice"].string ?? ""
                    let outcomes = item["outcomes"].array?.count ?? 0
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("\(i18n.t(isShadow ? "mobile.field.mode_shadow" : "mobile.field.mode_live")) · \(dType)").summonFont(.caption, weight: .semibold)
                            Spacer()
                            if outcomes > 0 {
                                Text(i18n.t("mobile.field.calibrated_count", ["count": outcomes])).summonFont(.caption2).foregroundStyle(.secondary)
                            }
                        }
                        if !rationale.isEmpty {
                            Text(rationale).summonFont(.footnote).foregroundStyle(.secondary).lineLimit(3)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    private func reload() async {
        loading = true
        defer { loading = false }
        do {
            _ = try await store.loadFieldOverview()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

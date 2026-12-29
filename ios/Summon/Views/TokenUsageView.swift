import SwiftUI
import Foundation

private extension SummonJSONValue {
    var usageNumberValue: Double? { if case .number(let value) = self { return value }; return nil }
}
private func usageInteger(_ value: SummonJSONValue, locale: Locale = SummonI18n.active.foundationLocale) -> String {
    value.usageNumberValue?.formatted(.number.precision(.fractionLength(0)).locale(locale)) ?? "—"
}
private func usagePercent(_ value: SummonJSONValue) -> String { value.usageNumberValue.map { String(format: "%.1f%%", locale: SummonI18n.active.foundationLocale, $0 * 100) } ?? "—" }
private func usageCost(_ value: SummonJSONValue) -> String {
    guard (value["pricedCalls"].int ?? 0) > 0 else { return "—" }
    return String(format: "%.4f–%.4f", locale: SummonI18n.active.foundationLocale, value["costMin"].usageNumberValue ?? 0, value["costMax"].usageNumberValue ?? 0)
}
private func usageDate(_ value: SummonJSONValue) -> String {
    let parser = ISO8601DateFormatter(); parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    var parsed = parser.date(from: value.stringValue)
    if parsed == nil { parser.formatOptions = [.withInternetDateTime]; parsed = parser.date(from: value.stringValue) }
    guard let date = parsed else { return "—" }
    let formatter = DateFormatter()
    formatter.locale = SummonI18n.active.foundationLocale
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    formatter.setLocalizedDateFormatFromTemplate("MMMdHHmm")
    return formatter.string(from: date)
}

@MainActor
struct TokenUsageView: View {
    var embedded = false
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    @State private var period = "today"
    @State private var dimension = "bots"
    @State private var sort = "totalTokens"
    @State private var selectedKind: String?
    @State private var selectedID = ""
    @State private var selectedName = ""
    @State private var offset = 0
    @State private var revision = 0
    @State private var overview: SummonJSONValue = .null
    @State private var detail: SummonJSONValue = .null
    @State private var loading = false
    @State private var errorMessage: String?

    private func purposeLabel(_ key: String) -> String {
        switch key {
        case "fast_read": return i18n.t("mobile.usage.purpose_fast_read")
        case "conversation": return i18n.t("mobile.usage.purpose_conversation")
        case "pi_session": return i18n.t("mobile.usage.purpose_pi_session")
        case "task_observer": return i18n.t("mobile.models.role_task_observer")
        case "room_dream": return i18n.t("mobile.models.role_room_dream")
        case "compression": return i18n.t("mobile.usage.purpose_compression")
        case "chat": return i18n.t("chat.title")
        case "activity": return i18n.t("mobile.usage.purpose_activity")
        case "work": return i18n.t("mobile.usage.purpose_work")
        case "routing": return i18n.t("mobile.usage.purpose_routing")
        case "compress", "compact": return i18n.t("mobile.usage.purpose_compact")
        case "organize": return i18n.t("mobile.usage.purpose_organize")
        case "assemble": return i18n.t("mobile.usage.purpose_assemble")
        case "other": return i18n.t("mobile.usage.purpose_other")
        default: return key
        }
    }

    private func statusLabel(_ key: String) -> String {
        switch key {
        case "succeeded": return i18n.t("common.done")
        case "failed": return i18n.t("mobile.status.failed")
        case "cancelled": return i18n.t("common.cancel")
        case "pending": return i18n.t("mobile.usage.status_pending")
        case "unknown": return i18n.t("common.unknown")
        default: return key
        }
    }

    private var endpoint: String { store.settings.baseURL }
    private var requestKey: String { "\(endpoint):\(period):\(selectedKind ?? "all"):\(selectedID):\(offset):\(revision)" }
    private var ranking: [SummonJSONValue] {
        let rows = overview[dimension == "bots" ? "bots" : "rooms"].array ?? []
        return rows.sorted { ($0[sort].usageNumberValue ?? 0) > ($1[sort].usageNumberValue ?? 0) }
    }

    var body: some View {
        if embedded {
            usageList
        } else {
            NavigationStack {
                usageList
                    .navigationTitle(i18n.t("mobile.usage.title"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.done")) { dismiss() } }
                        ToolbarItem(placement: .primaryAction) { Button(i18n.t("common.refresh"), systemImage: "arrow.clockwise") { revision += 1 }.disabled(loading) }
                    }
            }
        }
    }

    private var usageList: some View {
        List {
            controls
            if loading { ProgressView(i18n.t("mobile.usage.loading")) }
            if let errorMessage { Section { InlineError(message: errorMessage) } }
            billingSections
            if overview["coverage"]["includesUntrackedHistory"].bool == true {
                Text(i18n.t("mobile.usage.backfill_notice"))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
            Section(i18n.t("mobile.usage.recorded_totals")) { totalsRows(overview["totals"]) }
            rankingSection
            detailSection
            breakdown(i18n.t("mobile.usage.by_purpose"), key: "purposes")
            breakdown(i18n.t("mobile.usage.model_label"), key: "models")
            breakdown(i18n.t("mobile.usage.by_day"), key: "days")
            requestSection
            Section {
                Text(i18n.t("mobile.usage.footnote"))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
        }
        .scrollContentBackground(.hidden)
        .task(id: requestKey) { await load() }
        .refreshable { await load() }
        .onChange(of: endpoint) { _, _ in selectedKind = nil; selectedID = ""; selectedName = ""; offset = 0; overview = .null; detail = .null }
        .onChange(of: period) { _, _ in selectedKind = nil; selectedID = ""; offset = 0; overview = .null; detail = .null }
        .onChange(of: dimension) { _, _ in selectedKind = nil; selectedID = ""; offset = 0 }
    }

    private var controls: some View {
        Section {
            Picker(i18n.t("mobile.usage.period_label"), selection: $period) {
                Text(i18n.t("mobile.usage.period_today")).tag("today")
                Text(i18n.t("time.yesterday")).tag("yesterday")
                Text(i18n.t("mobile.usage.period_7d")).tag("7d")
                Text(i18n.t("mobile.usage.period_all")).tag("all")
            }.pickerStyle(.segmented)
        } footer: { Text(i18n.t("mobile.usage.tz_note")) }
    }

    @ViewBuilder private var billingSections: some View {
        let loc = i18n.foundationLocale
        let reports = overview["providerReports"].array ?? []
        ForEach(reports.indices, id: \.self) { index in
            let report = reports[index]
            Section {
                LabeledContent(i18n.t("mobile.usage.report_calls"), value: "\(usageInteger(report["calls"], locale: loc)) / \(usageInteger(report["totalTokens"], locale: loc))")
                LabeledContent(i18n.t("mobile.usage.report_cny"), value: String(format: "¥%.2f", locale: i18n.foundationLocale, report["amount"].usageNumberValue ?? 0))
                LabeledContent(i18n.t("mobile.usage.report_local"), value: "\(usageInteger(report["localCalls"], locale: loc)) / \(usageInteger(report["localTokens"], locale: loc))")
                LabeledContent(i18n.t("mobile.usage.report_diff"), value: "\(usageInteger(report["differenceCalls"], locale: loc)) / \(usageInteger(report["differenceTokens"], locale: loc))")
            } header: { Text(i18n.t("mobile.usage.report_header", ["day": report["day"].stringValue])) }
            footer: {
                Text(i18n.t("mobile.usage.report_footer", [
                    "label": report["billingLabel"].stringValue,
                    "coverage": usagePercent(report["tokenCoverage"]),
                ]))
            }
        }
    }

    @ViewBuilder private func totalsRows(_ totals: SummonJSONValue) -> some View {
        let loc = i18n.foundationLocale
        LabeledContent(i18n.t("mobile.usage.input_output"), value: "\(usageInteger(totals["inputTokens"], locale: loc)) / \(usageInteger(totals["outputTokens"], locale: loc))")
        LabeledContent(i18n.t("mobile.usage.cache_hit_miss"), value: "\(usageInteger(totals["cacheHitTokens"], locale: loc)) / \(usageInteger(totals["cacheMissTokens"], locale: loc))")
        LabeledContent(i18n.t("mobile.usage.cache_hit_rate"), value: usagePercent(totals["cacheHitRate"]))
        LabeledContent(i18n.t("mobile.usage.api_calls"), value: usageInteger(totals["calls"], locale: loc))
        LabeledContent(i18n.t("mobile.usage.est_cost_usd"), value: usageCost(totals))
    }

    private var rankingSection: some View {
        let loc = i18n.foundationLocale
        return Section {
            Picker(i18n.t("mobile.usage.dimension_label"), selection: $dimension) {
                Text("Bot").tag("bots")
                Text(i18n.t("mobile.usage.dim_rooms")).tag("rooms")
            }.pickerStyle(.segmented)
            Picker(i18n.t("mobile.usage.sort_label"), selection: $sort) {
                Text("Token").tag("totalTokens")
                Text(i18n.t("mobile.usage.sort_cost")).tag("costMax")
                Text(i18n.t("mobile.usage.sort_cache_miss")).tag("cacheMissTokens")
                Text(i18n.t("mobile.usage.sort_calls")).tag("calls")
            }
            ForEach(ranking.indices, id: \.self) { index in
                let row = ranking[index]
                Button {
                    selectedKind = dimension == "bots" ? "bot" : "room"; selectedID = row["id"].stringValue
                    selectedName = row["name"].stringValue; offset = 0
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack { Text(row["name"].stringValue); Spacer(); Text("\(usageInteger(row["totalTokens"], locale: loc)) Token") }
                        Text(i18n.t("mobile.usage.row_summary", [
                            "input": usageInteger(row["inputTokens"], locale: loc),
                            "output": usageInteger(row["outputTokens"], locale: loc),
                            "hit": usagePercent(row["cacheHitRate"]),
                            "calls": usageInteger(row["calls"], locale: loc),
                        ]))
                            .summonFont(.caption).foregroundStyle(.secondary)
                    }
                }.buttonStyle(.plain)
            }
        } header: { Text(i18n.t("mobile.usage.ranking")) }
    }

    private var detailSection: some View {
        Section {
            if selectedKind != nil {
                Button(i18n.t("mobile.usage.view_all")) { selectedKind = nil; selectedID = ""; offset = 0 }
                totalsRows(detail["totals"])
            }
            if (detail["totals"]["unreportedCalls"].int ?? 0) > 0 {
                Text(i18n.t("mobile.usage.unreported_notice"))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
            if let totalInput = detail["totals"]["inputTokens"].int, let knownInput = detail["totals"]["cacheKnownInputTokens"].int, totalInput > knownInput {
                let unknownStr = (totalInput - knownInput).formatted(.number.locale(i18n.foundationLocale))
                Text(i18n.t("mobile.usage.unknown_cache_notice", ["tokens": unknownStr]))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
        } header: { Text(selectedKind == nil ? i18n.t("mobile.usage.all_details") : selectedName) }
    }

    private func breakdown(_ title: String, key: String) -> some View {
        let loc = i18n.foundationLocale
        let rows = detail[key].array ?? []
        return Section(title) {
            ForEach(rows.indices, id: \.self) { index in
                let row = rows[index]
                let name = key == "purposes" ? purposeLabel(row["key"].stringValue) : row["key"].stringValue
                LabeledContent(name, value: i18n.t("mobile.usage.tokens_calls", [
                    "tokens": usageInteger(row["totalTokens"], locale: loc),
                    "calls": usageInteger(row["calls"], locale: loc),
                ]))
            }
        }
    }

    private var requestSection: some View {
        let loc = i18n.foundationLocale
        let requests = detail["requests"].array ?? []
        return Section(i18n.t("mobile.usage.per_call_section")) {
            ForEach(requests.indices, id: \.self) { index in
                let request = requests[index]
                DisclosureGroup {
                    LabeledContent(i18n.t("mobile.usage.model_label"), value: request["model"].stringValue)
                    LabeledContent(i18n.t("mobile.usage.input_output"), value: "\(usageInteger(request["inputTokens"], locale: loc)) / \(usageInteger(request["outputTokens"], locale: loc))")
                    LabeledContent(i18n.t("mobile.usage.cache_hit_miss"), value: "\(usageInteger(request["cacheHitTokens"], locale: loc)) / \(usageInteger(request["cacheMissTokens"], locale: loc))")
                    LabeledContent(i18n.t("mobile.usage.reasoning_tokens"), value: usageInteger(request["reasoningTokens"], locale: loc))
                    if !request["error"].stringValue.isEmpty { Text(request["error"].stringValue).summonFont(.footnote).foregroundStyle(.secondary) }
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        HStack { Text(request["botName"].stringValue); Spacer(); Text(usageInteger(request["totalTokens"], locale: loc)) }
                        Text("\(usageDate(request["startedAt"])) · \(purposeLabel(request["purpose"].stringValue)) · \(statusLabel(request["status"].stringValue))")
                            .summonFont(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            HStack {
                Button(i18n.t("mobile.usage.prev_page")) { offset = max(0, offset - 25) }.disabled(offset == 0 || loading)
                Spacer()
                Button(i18n.t("mobile.usage.next_page")) { offset += 25 }.disabled(detail["hasMore"].bool != true || loading)
            }
        }
    }

    private func load() async {
        let key = requestKey, scopeKind = selectedKind, scopeID = selectedID, currentOffset = offset, currentPeriod = period
        loading = true; errorMessage = nil; detail = .null
        defer { if requestKey == key { loading = false } }
        do {
            var components = URLComponents(); components.path = "/api/usage"
            components.queryItems = [URLQueryItem(name: "period", value: currentPeriod), URLQueryItem(name: "limit", value: "25")]
            let all = try await store.request(path: components.string!)
            var current = all
            if scopeKind != nil || currentOffset > 0 {
                components.queryItems?.append(URLQueryItem(name: "offset", value: String(currentOffset)))
                if let scopeKind { components.queryItems?.append(URLQueryItem(name: scopeKind == "bot" ? "botId" : "roomId", value: scopeID)) }
                current = try await store.request(path: components.string!)
            }
            guard !Task.isCancelled, requestKey == key else { return }
            overview = all; detail = current
        } catch { if !Task.isCancelled && requestKey == key { errorMessage = error.localizedDescription } }
    }
}

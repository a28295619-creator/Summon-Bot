import SwiftUI
import Foundation

let modelTint = SummonTheme.ok
private extension SummonJSONValue {
    var modelNumber: Double? { if case .number(let value) = self, value.isFinite { return value }; return nil }
}
private func modelMoney(_ value: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    guard let amount = value["amount"].modelNumber else { return "—" }
    let formatter = NumberFormatter()
    formatter.numberStyle = .currency
    formatter.locale = i18n.foundationLocale
    formatter.currencyCode = value["currency"].string ?? "USD"
    formatter.maximumFractionDigits = 2
    return formatter.string(from: NSNumber(value: amount)) ?? "\(amount) \(value["currency"].stringValue)"
}
private enum ModelBrandLibrary {
    static let catalog: SummonJSONValue = {
        guard let url = Bundle.main.url(forResource: "ai-brands", withExtension: "json"), let data = try? Data(contentsOf: url), let value = try? JSONDecoder().decode(SummonJSONValue.self, from: data) else { return .null }
        return value
    }()
    static func brand(_ item: SummonJSONValue) -> String {
        let engineIDs = (item["engineIds"].array ?? []).map { $0.stringValue.lowercased() }
        let brandHint = "\(item["brand"].stringValue) \(item["shortLabel"].stringValue) \(item["kind"].stringValue) \(item["id"].stringValue) \(engineIDs.joined(separator: " "))".lowercased()
        if brandHint.contains("opencode") || item["brand"].stringValue.lowercased() == "go" || item["shortLabel"].stringValue.lowercased() == "go" { return "opencode" }
        if brandHint.contains("agy") || brandHint.contains("antigravity") { return "gemini" }
        if item["role"].stringValue == "executor" || (!engineIDs.isEmpty && (item["connectionIds"].array ?? []).isEmpty) {
            if brandHint.contains("codex") { return "codex" }
            if brandHint.contains("claude") { return "claudecode" }
            if brandHint.contains("grok") { return "grok" }
            if brandHint.contains("opencode") { return "opencode" }
        }
        let model = item["model"].stringValue.lowercased()
        for rule in catalog["models"].array ?? [] { let pair = rule.array ?? []; if pair.count == 2, model.range(of: pair[0].stringValue, options: .regularExpression) != nil { return pair[1].stringValue } }
        for key in ["brand", "shortLabel", "provider", "kind"] { if let id = catalog["aliases"][item[key].stringValue.lowercased()].string { return id } }
        let host = URL(string: item["baseUrl"].stringValue)?.host?.lowercased() ?? ""
        for rule in catalog["hosts"].array ?? [] { let pair = rule.array ?? []; if pair.count == 2, host == pair[0].stringValue || host.hasSuffix(".\(pair[0].stringValue)") { return pair[1].stringValue } }
        return "ai"
    }
}
struct ModelBrandImage: View {
    let item: SummonJSONValue
    var size: CGFloat = 24
    var tint: Color = modelTint
    var body: some View { Image("AI-\(ModelBrandLibrary.brand(item))").resizable().renderingMode(.template).scaledToFit().foregroundStyle(tint).frame(width: size, height: size) }
}
private func modelWindowDuration(_ window: SummonJSONValue) -> Int? {
    window["durationMinutes"].int
}
private func modelWindowName(_ window: SummonJSONValue, i18n: SummonI18n) -> String {
    let original = window["name"].stringValue
    let hint = window["name_ui"]
    guard let kind = hint["kind"].string else { return original }
    let duration = window["durationMinutes"]
    let minutes = duration.modelNumber
    guard duration == .null || (minutes ?? 0) > 0 else { return original }
    if kind == "shared" {
        switch minutes {
        case nil: return i18n.t("models.quota_window.shared")
        case 10080: return i18n.t("models.quota_window.weekly_shared")
        default: return original
        }
    }
    guard kind == "period" || kind == "model_period" else { return original }
    let period: String
    switch minutes {
    case nil: period = i18n.t("models.quota_window.subscription")
    case 300: period = i18n.t("models.quota_window.five_hours")
    case 1440: period = i18n.t("models.quota_window.daily")
    case 10080: period = i18n.t("models.quota_window.weekly")
    case 43200: period = i18n.t("models.quota_window.monthly")
    case let minutes?: period = i18n.t("models.quota_window.minutes", ["minutes": minutes])
    }
    guard kind == "model_period" else { return period }
    let source = hint["sourceName"]
    guard source == .null || source.string != nil else { return original }
    let name = source.string ?? ""
    let model = name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? i18n.t("models.quota_window.model") : name
    return "\(model) · \(period)"
}

private func modelWindowShortTag(_ window: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    switch modelWindowDuration(window) {
    case 300: return "5h"
    case 10080: return i18n.t("mobile.models.tag_week")
    case 1440: return i18n.t("mobile.models.tag_day")
    case 43200: return i18n.t("mobile.models.tag_month")
    default: return i18n.t("mobile.models.tag_rem")
    }
}
func modelTankDisplayLabel(_ tank: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    for key in ["shortLabel", "brand", "label", "name"] {
        let value = tank[key].stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if !value.isEmpty { return value }
    }
    return i18n.t("mobile.models.quota_short")
}
func modelQuotaTanks(from summary: SummonJSONValue) -> [SummonJSONValue] {
    if let tanks = summary["tanks"].array, !tanks.isEmpty { return tanks }
    if summary["chat"].object != nil { return [summary["chat"]] }
    return []
}
struct ModelSidebarSlot {
    let tank: SummonJSONValue
    let roleLabel: String
}
func modelQuotaSidebarSlots(from summary: SummonJSONValue, i18n: SummonI18n = .active) -> [ModelSidebarSlot] {
    let tanks = modelQuotaTanks(from: summary)
    guard !tanks.isEmpty else { return [] }
    if let rawSlots = summary["sidebarSlots"].array, !rawSlots.isEmpty {
        var resolved: [ModelSidebarSlot] = []
        for entry in rawSlots {
            let tid = entry["tankId"].stringValue
            if let match = tanks.first(where: { $0["id"].stringValue == tid }) {
                resolved.append(ModelSidebarSlot(tank: match, roleLabel: entry["roleLabel"].stringValue))
            }
            if resolved.count >= 2 { break }
        }
        if !resolved.isEmpty { return resolved }
    }
    return Array(tanks.prefix(2)).enumerated().map { idx, tank in
        let role = !tank["sidebarRole"].stringValue.isEmpty
            ? tank["sidebarRole"].stringValue
            : (idx == 0 && !(tank["connectionIds"].array ?? []).isEmpty ? i18n.t("chat.title") : (!(tank["engineIds"].array ?? []).isEmpty ? i18n.t("mobile.models.role_engine") : ""))
        return ModelSidebarSlot(tank: tank, roleLabel: role)
    }
}

private struct ModelCardMetrics {
    var isBalance = false
    var balanceText = ""
    var isLoading = false
    var isError = false
    var fiveHourPercent: Double?
    var weeklyPercent: Double?
    var singlePercent: Double?
    var singleTag = ""
    var isLow = false
    var isStale = false

    init(_ item: SummonJSONValue, i18n: SummonI18n = .active) {
        singleTag = i18n.t("mobile.models.tag_rem")
        let usage = item["usage"]
        let status = item["status"].stringValue.isEmpty ? usage["status"].stringValue : item["status"].stringValue
        isStale = item["stale"].bool == true || usage["stale"].bool == true

        let windows = (usage["windows"].array ?? []).filter { $0["remainingPercent"].modelNumber != nil }
        let primaryPool = windows.filter { ["primary", "codex"].contains($0["limitId"].stringValue) }
        let primary = primaryPool.isEmpty ? windows : primaryPool
        let weekly = primary.first { modelWindowDuration($0) == 10080 }
        let fiveHour = primary.first { modelWindowDuration($0) == 300 }
        let money = (usage["balances"].array ?? []) + (usage["balance"].object != nil ? [usage["balance"]] : [])
        let balanceStr: String = {
            if !item["balanceLabel"].stringValue.isEmpty { return item["balanceLabel"].stringValue }
            if let preferred = money.first(where: { ($0["amount"].modelNumber ?? 0) > 0 }) ?? money.first { return modelMoney(preferred, i18n: i18n) }
            return ""
        }()

        if status == "loading" && windows.isEmpty && balanceStr.isEmpty {
            isLoading = true
            return
        }
        if item["kind"].stringValue == "balance" || (windows.isEmpty && !balanceStr.isEmpty) {
            isBalance = true
            balanceText = balanceStr.isEmpty ? i18n.t("mobile.models.balance_short") : balanceStr
            return
        }
        if status == "error" && windows.isEmpty && balanceStr.isEmpty {
            isError = true
            isLow = true
            return
        }
        if let fiveHour, let val = fiveHour["remainingPercent"].modelNumber {
            let clamped = min(100, max(0, val))
            fiveHourPercent = clamped
            if clamped <= 15 { isLow = true }
        }
        if let weekly, let val = weekly["remainingPercent"].modelNumber {
            let clamped = min(100, max(0, val))
            weeklyPercent = clamped
            if clamped <= 15 { isLow = true }
        }
        if fiveHourPercent == nil && weeklyPercent == nil {
            if let only = primary.first, let val = only["remainingPercent"].modelNumber {
                let clamped = min(100, max(0, val))
                singlePercent = clamped
                singleTag = modelWindowShortTag(only, i18n: i18n)
                if clamped <= 15 { isLow = true }
            } else if let primaryPct = item["primaryPercent"].modelNumber {
                let clamped = min(100, max(0, primaryPct))
                singlePercent = clamped
                singleTag = i18n.t("mobile.models.tag_rem")
                if clamped <= 15 { isLow = true }
            } else if status == "loading" || usage.object == nil {
                isLoading = true
            } else {
                isError = true
            }
        }
        if item["alert"].bool == true { isLow = true }
    }
}

private struct ModelMiniBar: View {
    let label: String
    let percent: Double
    var isWeekly = false
    var body: some View {
        let clamped = min(100, max(0, percent))
        let isLow = clamped <= 15
        let fillColor: Color = isLow ? SummonTheme.warn : (isWeekly ? modelTint.opacity(0.76) : modelTint)
        HStack(spacing: 4) {
            Text(label)
                .font(.system(size: 9.5, weight: .medium))
                .foregroundStyle(.secondary)
                .frame(width: 14, alignment: .leading)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.10))
                    Capsule().fill(fillColor).frame(width: geo.size.width * CGFloat(clamped / 100))
                }
            }
            .frame(height: 3.5)
            Text("\(Int(clamped.rounded()))%")
                .font(.system(size: 10, weight: .semibold).monospacedDigit())
                .foregroundStyle(isLow ? SummonTheme.warn : Color.primary.opacity(0.78))
                .frame(width: 26, alignment: .trailing)
                .lineLimit(1)
        }
    }
}

struct ModelQuotaCard: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.summonI18n) private var i18n
    let item: SummonJSONValue
    var roleLabel: String = ""
    var isSelected: Bool = false
    var showsRolePill: Bool = false
    let action: () -> Void

    var body: some View {
        let m = ModelCardMetrics(item, i18n: i18n)
        let title = modelTankDisplayLabel(item, i18n: i18n)
        let cardBg = isSelected
            ? Color.primary.opacity(colorScheme == .dark ? 0.12 : 0.08)
            : (colorScheme == .dark ? Color.white.opacity(0.055) : Color.white.opacity(0.82))
        let borderColor = isSelected
            ? modelTint
            : (colorScheme == .dark ? Color.white.opacity(0.11) : Color.black.opacity(0.09))

        Button(action: action) {
            VStack(alignment: .leading, spacing: 5) {
                quotaTitle(title)
                quotaMetrics(m)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 7)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(cardBg, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(borderColor, lineWidth: isSelected ? 1.2 : 0.8))
            .opacity(m.isStale ? 0.72 : 1)
        }
        .buttonStyle(SummonPressStyle())
    }

    @ViewBuilder
    private func quotaTitle(_ title: String) -> some View {
        HStack(spacing: 4) {
            ModelBrandImage(item: item, size: 13, tint: Color.primary.opacity(0.78))
            Text(title)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.primary)
                .lineLimit(1)
            Spacer(minLength: 2)
            if !roleLabel.isEmpty {
                if showsRolePill {
                    Text(roleLabel)
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(modelTint)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(modelTint.opacity(0.14), in: Capsule())
                        .lineLimit(1)
                } else {
                    Text(roleLabel)
                        .font(.system(size: 9, weight: .medium))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
    }

    @ViewBuilder
    private func quotaMetrics(_ m: ModelCardMetrics) -> some View {
        let weekTag = i18n.t("mobile.models.tag_week")
        if m.isLoading {
            HStack(spacing: 5) {
                ProgressView().controlSize(.mini).tint(modelTint)
                Text(i18n.t("common.loading")).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1)
            }.frame(minHeight: 24, alignment: .leading)
        } else if m.isBalance {
            Text(m.balanceText)
                .font(.system(size: 13.5, weight: .bold).monospacedDigit())
                .foregroundStyle(.primary)
                .lineLimit(1)
            Text(i18n.t("mobile.models.api_balance"))
                .font(.system(size: 9.5))
                .foregroundStyle(.secondary)
                .lineLimit(1)
        } else if m.isError {
            Text(i18n.t("mobile.models.unavailable_short"))
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)
                .frame(minHeight: 24, alignment: .leading)
        } else if let h5 = m.fiveHourPercent, let wk = m.weeklyPercent {
            VStack(spacing: 3.5) {
                ModelMiniBar(label: "5h", percent: h5, isWeekly: false)
                ModelMiniBar(label: weekTag, percent: wk, isWeekly: true)
            }
        } else if let pct = m.fiveHourPercent ?? m.weeklyPercent ?? m.singlePercent {
            let tag = m.fiveHourPercent != nil ? "5h" : (m.weeklyPercent != nil ? weekTag : m.singleTag)
            let low = pct <= 15
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text("\(Int(pct.rounded()))%")
                    .font(.system(size: 13.5, weight: .bold).monospacedDigit())
                    .foregroundStyle(low ? SummonTheme.warn : .primary)
                Text(tag).font(.system(size: 9.5)).foregroundStyle(.secondary)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.10))
                    Capsule().fill(low ? SummonTheme.warn : modelTint).frame(width: geo.size.width * CGFloat(pct / 100))
                }
            }.frame(height: 3.5)
        } else {
            Text(i18n.t("mobile.settings.connected_short"))
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)
                .frame(minHeight: 24, alignment: .leading)
        }
    }
}

struct ModelUsageDetails: View {
    @Environment(\.summonI18n) private var i18n
    let item: SummonJSONValue
    var body: some View {
        let usage = item["usage"]
        let usesLabels: [String] = (item["uses"].array ?? []).compactMap { $0["label"].string }.filter { !$0.isEmpty }
        let titleText = item["name"].stringValue.isEmpty ? modelTankDisplayLabel(item, i18n: i18n) : item["name"].stringValue
        let identity = item["identity"].stringValue
        let subtitleParts = (usesLabels.isEmpty ? [] : [usesLabels.joined(separator: " · ")]) + (identity.isEmpty ? [] : [identity])
        let subtitle = subtitleParts.isEmpty ? item["model"].stringValue : subtitleParts.joined(separator: " · ")
        let dateStyle = Date.FormatStyle(date: .abbreviated, time: .shortened).locale(i18n.foundationLocale)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 11) {
                ModelBrandImage(item: item, size: 28)
                VStack(alignment: .leading, spacing: 3) {
                    Text(titleText).summonFont(.headline)
                    if !subtitle.isEmpty { Text(subtitle).summonFont(.caption).foregroundStyle(.secondary) }
                }
            }
            ForEach(Array(((usage["balances"].array ?? []) + (usage["balance"].object != nil ? [usage["balance"]] : [])).enumerated()), id: \.offset) { _, balance in Text(modelMoney(balance, i18n: i18n)).summonFont(.title2).foregroundStyle(modelTint) }
            ForEach(Array((usage["windows"].array ?? []).enumerated()), id: \.offset) { _, window in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(verbatim: modelWindowName(window, i18n: i18n))
                        Spacer()
                        Text(window["remainingPercent"].modelNumber.map { i18n.t("mobile.models.remaining_percent", ["percent": Int($0.rounded())]) } ?? "—")
                            .foregroundStyle((window["remainingPercent"].modelNumber ?? 100) <= 15 ? SummonTheme.warn : modelTint)
                    }.summonFont(.subheadline)
                    if let remaining = window["remainingPercent"].modelNumber { ProgressView(value: min(100, max(0, remaining)), total: 100).tint(remaining <= 15 ? SummonTheme.warn : modelTint) }
                    if let reset = SummonDate.parse(window["resetsAt"].string) { Text(i18n.t("mobile.models.resets_at", ["time": reset.formatted(dateStyle)])).summonFont(.caption).foregroundStyle(.secondary) }
                }
            }
            if usage["credits"].modelNumber != nil { Text(i18n.t("mobile.models.extra_credits", ["credits": usage["credits"].stringValue])).summonFont(.caption).foregroundStyle(.secondary) }
            if usage["unlimited"].bool == true { Text(i18n.t("mobile.models.unlimited_extra")).foregroundStyle(modelTint) }
            if usage["status"].stringValue == "not_connected" { Text(usage["note"].stringValue.isEmpty ? i18n.t("mobile.models.not_signed_in") : usage["note"].stringValue).summonFont(.caption).foregroundStyle(.secondary) }
            else if usage["status"].stringValue == "unconfigured" { Text(i18n.t("mobile.models.quota_after_config")).summonFont(.caption).foregroundStyle(.secondary) }
            else if usage["status"].stringValue == "loading" { Text(i18n.t("mobile.models.quota_loading")).summonFont(.caption).foregroundStyle(.secondary) }
            else if usage["unsupported"].bool == true || usage["status"].stringValue == "unsupported" { Text(usage["note"].stringValue.isEmpty ? i18n.t("mobile.models.quota_no_endpoint") : usage["note"].stringValue).summonFont(.caption).foregroundStyle(.secondary) }
            else if usage["status"].stringValue == "shared" { Text(usage["note"].stringValue).summonFont(.caption).foregroundStyle(.secondary) }
            else if usage["status"].stringValue == "error" { Text(usage["stale"].bool == true ? i18n.t("mobile.models.quota_stale") : (usage["error"].stringValue.isEmpty ? i18n.t("mobile.models.quota_read_failed") : usage["error"].stringValue)).summonFont(.caption).foregroundStyle(.orange) }
            else if (usage["windows"].array ?? []).isEmpty && (usage["balances"].array ?? []).isEmpty && usage["balance"].object == nil { Text(i18n.t("mobile.models.quota_empty_provider")).summonFont(.caption).foregroundStyle(.secondary) }
            if let checked = SummonDate.parse(usage["checkedAt"].string) { Text(i18n.t("mobile.models.updated_at", ["time": checked.formatted(dateStyle)])).summonFont(.caption).foregroundStyle(.secondary) }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
struct ModelQuotaDetailsView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.summonI18n) private var i18n
    @Environment(SummonStore.self) private var store
    let item: SummonJSONValue
    var allTanks: [SummonJSONValue] = []
    var embedded = false
    @State private var selectedID: String = ""
    @State private var refreshing = false

    private var liveTanks: [SummonJSONValue] {
        let current = modelQuotaTanks(from: store.modelSummary)
        return current.isEmpty ? allTanks : current
    }

    private var activeTank: SummonJSONValue {
        if !selectedID.isEmpty, let match = liveTanks.first(where: { $0["id"].stringValue == selectedID }) {
            return match
        }
        return liveTanks.first(where: { $0["id"].stringValue == item["id"].stringValue }) ?? item
    }

    var body: some View {
        if embedded {
            quotaContent
        } else {
            NavigationStack {
                quotaContent
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            Button {
                                guard !refreshing else { return }
                                refreshing = true
                                Task {
                                    try? await store.refreshModelUsage(force: true)
                                    refreshing = false
                                }
                            } label: {
                                if refreshing { ProgressView().controlSize(.small) }
                                else { Image(systemName: "arrow.clockwise") }
                            }
                            .accessibilityLabel(i18n.t("models.refresh_quota"))
                            .disabled(refreshing)
                        }
                        ToolbarItem(placement: .confirmationAction) { Button(i18n.t("common.done")) { dismiss() } }
                    }
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        }
    }

    private var quotaContent: some View {
        let tanks = liveTanks
        let columns = tanks.count <= 1
            ? [GridItem(.flexible())]
            : [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]
        return ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if !tanks.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(i18n.t("mobile.models.quota_all_count", ["count": tanks.count])).summonFont(.caption).foregroundStyle(.secondary)
                            Spacer()
                            if embedded {
                                Button(i18n.t(refreshing ? "mobile.models.refreshing" : "common.refresh")) {
                                    guard !refreshing else { return }
                                    refreshing = true
                                    Task {
                                        try? await store.refreshModelUsage(force: true)
                                        refreshing = false
                                    }
                                }.summonFont(.caption).disabled(refreshing)
                            }
                        }
                        LazyVGrid(columns: columns, spacing: 8) {
                            ForEach(Array(tanks.enumerated()), id: \.offset) { _, tank in
                                let tid = tank["id"].stringValue
                                ModelQuotaCard(
                                    item: tank,
                                    roleLabel: tank["sidebarRole"].stringValue,
                                    isSelected: tid == activeTank["id"].stringValue,
                                    showsRolePill: true
                                ) {
                                    selectedID = tid
                                }
                            }
                        }
                    }
                    Divider()
                }
                ModelUsageDetails(item: activeTank)
                Divider()
                NavigationLink(i18n.t("mobile.models.title")) { ModelSettingsView(embedded: true) }
            }
            .padding(20)
        }
        .background(SummonTheme.background)
        .navigationTitle(i18n.t("models.quota_all"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if selectedID.isEmpty { selectedID = item["id"].stringValue }
        }
    }
}

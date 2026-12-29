import Foundation
import Observation
import os
import SwiftUI

private struct SummonLanguageManifest: Decodable, Sendable {
    struct Meta: Decodable, Sendable {
        struct Matching: Decodable, Sendable {
            struct Chinese: Decodable, Sendable {
                let language: String
                let scriptMatches: [String: String]
                let regionMatchesWithoutScript: [String: String]
            }
            let chinese: Chinese
            let languageMatches: [String: String]
        }
        let locales: [SummonBuiltInLocale]
        let matching: Matching
    }
    let meta: Meta

    // Decode only the manifest here, so the picker and matching rules do not depend on a selected UI locale.
    static let bundled: Meta? = {
        guard let url = Bundle.main.url(forResource: "ui-languages", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return (try? JSONDecoder().decode(Self.self, from: data))?.meta
    }()
}

struct SummonBuiltInLocale: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let nativeName: String
    var rawValue: String { id }

    static let en = Self(id: "en", nativeName: "English")
    static let allCases = SummonLanguageManifest.bundled?.locales ?? [en]

    static func parse(_ raw: String?) -> SummonBuiltInLocale? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return allCases.first { $0.rawValue.caseInsensitiveCompare(trimmed) == .orderedSame }
    }
}

enum SummonLanguageMode: String, Codable, Equatable, Sendable {
    case system
    case builtin
    case personal
}

struct SummonLanguagePackSource: Codable, Equatable, Hashable, Sendable {
    var accountId: String
    var nodeId: String
    var roomId: String
    var messageId: String
    var fileId: String
    var revision: Int

    var isStructurallyValid: Bool {
        Self.isCleanIdentifier(accountId)
            && (nodeId.isEmpty || Self.isCleanIdentifier(nodeId))
            && Self.isCleanIdentifier(roomId)
            && Self.isCleanIdentifier(messageId)
            && Self.isCleanIdentifier(fileId)
            && revision >= 1
    }

    static func isCleanIdentifier(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed == value else { return false }
        return !value.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) }
    }
}

struct SummonLanguagePack: Codable, Equatable, Sendable {
    var source: SummonLanguagePackSource
    var data: SummonJSONValue
}

struct SummonLanguageSnapshot: Codable, Equatable, Sendable {
    var epoch: Int
    var mode: SummonLanguageMode
    var locale: String
    var pack: SummonLanguagePack?
}

struct SummonLanguagePackEntry: Equatable, Sendable {
    let rev: Int
    let text: String
}

struct SummonCatalogEntry: Sendable {
    let rev: Int
    let argCounts: [String: Int]
    let protectedGroup: String?
    let texts: [String: String]
}

struct SummonLanguageCatalog: Sendable {
    let catalogVersion: Int
    let entries: [String: SummonCatalogEntry]
    let protectedGroups: [String: [String]]
    let ordinaryKeys: [String]
    let hasFullCatalog: Bool

    static let shared = SummonLanguageCatalog.loadFromBundle()

    static func extractPlaceholderCounts(_ template: String) -> [String: Int]? {
        var counts: [String: Int] = [:]
        let bytes = Array(template.utf8)
        var i = 0
        while i < bytes.count {
            let ch = bytes[i]
            if ch == 0x7B { // '{'
                var close = i + 1
                while close < bytes.count && bytes[close] != 0x7D {
                    close += 1
                }
                guard close < bytes.count, close > i + 1 else { return nil }
                let tokenBytes = bytes[(i + 1)..<close]
                guard tokenBytes.allSatisfy({
                    (0x30...0x39).contains($0) || (0x41...0x5A).contains($0) || (0x61...0x7A).contains($0) || $0 == 0x5F
                }), let token = String(bytes: tokenBytes, encoding: .utf8) else {
                    return nil
                }
                counts[token, default: 0] += 1
                i = close + 1
            } else if ch == 0x7D { // '}'
                return nil
            } else {
                i += 1
            }
        }
        return counts
    }

    static func formatSinglePass(_ template: String, args: [String: String]) -> String {
        guard !args.isEmpty, template.contains("{") else { return template }
        var out = String()
        out.reserveCapacity(template.count + 16)
        var idx = template.startIndex
        while idx < template.endIndex {
            let ch = template[idx]
            if ch == "{" {
                let next = template.index(after: idx)
                if let close = template[next...].firstIndex(of: "}") {
                    let token = String(template[next..<close])
                    if !token.isEmpty,
                       token.utf8.allSatisfy({
                           (0x30...0x39).contains($0) || (0x41...0x5A).contains($0) || (0x61...0x7A).contains($0) || $0 == 0x5F
                       }),
                       let replacement = args[token] {
                        out.append(replacement)
                        idx = template.index(after: close)
                        continue
                    }
                }
            }
            out.append(ch)
            idx = template.index(after: idx)
        }
        return out
    }

    func filterPersonalEntries(_ rawEntries: [String: SummonLanguagePackEntry]) -> (accepted: [String: SummonLanguagePackEntry], fallbackCount: Int) {
        guard hasFullCatalog else { return ([:], 0) }
        var accepted: [String: SummonLanguagePackEntry] = [:]
        var fallbackCount = 0
        for key in ordinaryKeys {
            guard let def = entries[key] else { continue }
            if let candidate = rawEntries[key],
               candidate.rev == def.rev,
               !candidate.text.isEmpty,
               let counts = Self.extractPlaceholderCounts(candidate.text),
               counts == def.argCounts {
                accepted[key] = candidate
            } else {
                fallbackCount += 1
            }
        }
        return (accepted, fallbackCount)
    }

    func isGroupComplete(_ groupID: String, builtinLocale: String) -> Bool {
        guard let keys = protectedGroups[groupID], !keys.isEmpty else { return false }
        for key in keys {
            guard let entry = entries[key],
                  let val = entry.texts[builtinLocale],
                  !val.isEmpty else {
                return false
            }
        }
        return true
    }

    func resolve(
        key: String,
        args: [String: String],
        mode: SummonLanguageMode,
        locale: String,
        personalEntries: [String: SummonLanguagePackEntry]
    ) -> String {
        guard let entry = entries[key] else {
            return key
        }
        if let groupID = entry.protectedGroup {
            let candidate = SummonLanguageMatcher.matchSingleTag(locale)?.rawValue ?? "en"
            let targetBuiltin = isGroupComplete(groupID, builtinLocale: candidate) ? candidate : "en"
            let template = entry.texts[targetBuiltin] ?? entry.texts[SummonBuiltInLocale.en.rawValue] ?? key
            return Self.formatSinglePass(template, args: args)
        }
        if mode == .personal {
            if let personal = personalEntries[key] {
                return Self.formatSinglePass(personal.text, args: args)
            }
            let template = entry.texts[SummonBuiltInLocale.en.rawValue] ?? key
            return Self.formatSinglePass(template, args: args)
        }
        let builtin = SummonLanguageMatcher.matchSingleTag(locale)?.rawValue ?? SummonBuiltInLocale.en.rawValue
        let template = entry.texts[builtin] ?? entry.texts[SummonBuiltInLocale.en.rawValue] ?? key
        return Self.formatSinglePass(template, args: args)
    }

    private static func loadFromBundle() -> SummonLanguageCatalog {
        var entries = Self.trustedBootstrapEntries()
        var protectedGroups: [String: [String]] = [:]
        for (key, entry) in entries {
            if let gid = entry.protectedGroup {
                protectedGroups[gid, default: []].append(key)
            }
        }

        guard let url = Bundle.main.url(forResource: "ui-languages", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONDecoder().decode(SummonJSONValue.self, from: data),
              let root = json.object,
              let rawEntries = root["entries"]?.object,
              !rawEntries.isEmpty else {
            let ordinary = entries.compactMap { $0.value.protectedGroup == nil ? $0.key : nil }
            return SummonLanguageCatalog(
                catalogVersion: 1,
                entries: entries,
                protectedGroups: protectedGroups,
                ordinaryKeys: ordinary,
                hasFullCatalog: false
            )
        }

        // When the bundled table is present its groups (including missing members) are authoritative.
        entries.removeAll()
        protectedGroups.removeAll()
        let metaObj = root["meta"]?.object ?? [:]
        let catalogVer = metaObj["catalog"]?.int ?? 1
        var groupByKey: [String: String] = [:]
        if let metaGroups = metaObj["protectedGroups"]?.object {
            for (gid, gval) in metaGroups {
                let gkeys = (gval.object?["keys"]?.array ?? []).compactMap(\.string)
                protectedGroups[gid] = gkeys
                for k in gkeys { groupByKey[k] = gid }
            }
        }

        for (key, val) in rawEntries {
            guard let obj = val.object else { continue }
            let rev = obj["rev"]?.int ?? 1
            let explicitGroup = obj["protected"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines)
            let groupID = (explicitGroup?.isEmpty == false ? explicitGroup : nil) ?? groupByKey[key]
            if let groupID {
                var list = protectedGroups[groupID] ?? []
                if !list.contains(key) { list.append(key) }
                protectedGroups[groupID] = list
            }
            var texts: [String: String] = [:]
            for loc in SummonBuiltInLocale.allCases {
                if let str = obj[loc.rawValue]?.string, !str.isEmpty {
                    texts[loc.rawValue] = str
                }
            }
            // The manifest lists unique names. A template can use the same argument more than once.
            guard let english = texts["en"],
                  let argCounts = Self.extractPlaceholderCounts(english) else { continue }
            entries[key] = SummonCatalogEntry(
                rev: rev,
                argCounts: argCounts,
                protectedGroup: groupID,
                texts: texts
            )
        }

        let ordinaryKeys = entries.compactMap { $0.value.protectedGroup == nil ? $0.key : nil }.sorted()
        return SummonLanguageCatalog(
            catalogVersion: catalogVer,
            entries: entries,
            protectedGroups: protectedGroups,
            ordinaryKeys: ordinaryKeys,
            hasFullCatalog: !ordinaryKeys.isEmpty
        )
    }

    /// Official recovery & preview entries remain available even if resource bundle has not yet synced ui-languages.json.
    private static func trustedBootstrapEntries() -> [String: SummonCatalogEntry] {
        func item(_ group: String?, _ zh: String, _ en: String, _ ja: String, _ ko: String) -> SummonCatalogEntry {
            SummonCatalogEntry(
                rev: 1,
                argCounts: extractPlaceholderCounts(en) ?? [:],
                protectedGroup: group,
                texts: ["zh-Hans": zh, "en": en, "ja": ja, "ko": ko]
            )
        }
        return [
            "protect.lang.title": item("lang.recovery", "语言", "Language", "言語", "언어"),
            "protect.lang.follow_system": item("lang.recovery", "跟随系统", "Follow System", "システムに従う", "시스템 설정 따르기"),
            "protect.lang.follow_system_active": item("lang.recovery", "跟随系统（当前：{language}）", "Follow System (Current: {language})", "システムに従う（現在：{language}）", "시스템 설정 따르기(현재: {language})"),
            "protect.lang.personal_badge": item("lang.recovery", "个人语言包", "Personal Pack", "個人言語パック", "개인 언어 팩"),
            "protect.lang.personal_active": item("lang.recovery", "个人语言包 · {language}", "Personal Pack · {language}", "個人言語パック · {language}", "개인 언어 팩 · {language}"),
            "protect.lang.remove_pack": item("lang.recovery", "移除语言包", "Remove Language Pack", "言語パックを削除", "언어 팩 제거"),
            "protect.lang.reset_default": item("lang.recovery", "恢复默认语言", "Reset Language", "デフォルト言語に戻す", "기본 언어로 재설정"),
            "protect.lang.a11y_open": item("lang.recovery", "切换界面语言", "Change interface language", "表示言語を切り替え", "인터페이스 언어 변경"),
            "protect.preview.open_action": item("lang.preview", "预览并启用", "Preview & Use", "プレビューして適用", "미리보기 및 사용"),
            "protect.preview.title": item("lang.preview", "语言包预览 · {language}", "Language Pack Preview · {language}", "言語パックのプレビュー · {language}", "언어 팩 미리보기 · {language}"),
            "protect.preview.sample_notice": item("lang.preview", "以下为本机界面样例预览，不读取聊天记录，启用后仅对这台设备生效。关键确认与 🌐 语言恢复始终保留官方文案。", "Sample preview only — your chats are untouched and enabling applies only to this device. Critical confirmations and 🌐 language recovery remain official.", "以下はこの端末向けの画面サンプルです。チャット履歴は読み取らず、有効化はこの端末にのみ適用されます。重要な確認と 🌐 言語復元は公式文言のまま保たれます。", "아래는 이 기기용 인터페이스 샘플 미리보기입니다. 채팅 기록을 읽지 않으며 활성화 시 이 기기에만 적용됩니다. 주요 확인과 🌐 언어 복구는 항상 공식 문구를 유지합니다."),
            "protect.preview.fallback_count": item("lang.preview", "{count} 项缺失或已过期词条将回退显示英文", "{count} missing or outdated entries will fall back to English", "未翻訳または古い {count} 項目は英語で表示されます", "누락되었거나 오래된 {count}개 항목은 영어로 표시됩니다"),
            "protect.preview.all_ready": item("lang.preview", "已校验 {count} 项普通界面词条", "{count} interface entries verified", "{count} 件の画面項目を検証済み", "일반 인터페이스 항목 {count}개 검증됨"),
            "protect.preview.use_on_device": item("lang.preview", "在这台设备上使用", "Use on This Device", "この端末で使用する", "이 기기에서 사용"),
            "protect.preview.cancel": item("lang.preview", "取消", "Cancel", "キャンセル", "취소"),
            "protect.preview.remove_active": item("lang.preview", "停用并移除", "Remove Pack", "無効化して削除", "비활성화 및 제거"),
            "protect.preview.a11y_dialog": item("lang.preview", "个人语言包预览", "Personal language pack preview", "個人言語パックのプレビュー", "개인 언어 팩 미리보기"),
            "mobile.protect.error.pack_invalid": item("lang.preview", "语言包格式无效或校验未通过", "Invalid language pack format or verification failed", "言語パックの形式が無効か、検証に失敗しました", "언어 팩 형식이 올바르지 않거나 검증에 실패했습니다"),
            "mobile.protect.error.pack_empty": item("lang.preview", "此语言包没有适用于当前版本的可用词条", "This language pack has no compatible entries for the current version", "この言語パックには現在のバージョンで利用できる項目がありません", "이 언어 팩에는 현재 버전에 호환되는 항목이 없습니다"),
            "mobile.protect.error.pack_revision_missing": item("lang.preview", "无法获取该语言包的指定交付版本", "Could not load the exact revision of this language pack", "この言語パックの指定リビジョンを取得できませんでした", "이 언어 팩의 지정된 버전을 불러올 수 없습니다"),
        ]
    }
}

struct SummonI18n: Sendable, Equatable {
    let epoch: Int
    let mode: SummonLanguageMode
    let locale: String
    let personalEntries: [String: SummonLanguagePackEntry]

    private static let activeLock = OSAllocatedUnfairLock(initialState: SummonI18n(
        epoch: 0,
        mode: .system,
        locale: SummonLanguageMatcher.matchSystemLocale(),
        personalEntries: [:]
    ))

    static var active: SummonI18n {
        activeLock.withLock { $0 }
    }

    fileprivate static func setActive(_ next: SummonI18n) {
        activeLock.withLock { $0 = next }
    }

    var foundationLocale: Locale {
        Locale(identifier: locale)
    }

    func t(_ key: String, _ args: [String: any CustomStringConvertible] = [:]) -> String {
        let formatted = args.mapValues { value -> String in
            switch value {
            case let count as Int: return count.formatted(.number.locale(foundationLocale))
            case let count as Int64: return count.formatted(.number.locale(foundationLocale))
            case let number as Double: return number.formatted(.number.locale(foundationLocale))
            default: return value.description
            }
        }
        return SummonLanguageCatalog.shared.resolve(
            key: key,
            args: formatted,
            mode: mode,
            locale: locale,
            personalEntries: personalEntries
        )
    }
}

private struct SummonI18nEnvironmentKey: EnvironmentKey {
    static let defaultValue: SummonI18n = .active
}

extension EnvironmentValues {
    var summonI18n: SummonI18n {
        get { self[SummonI18nEnvironmentKey.self] }
        set { self[SummonI18nEnvironmentKey.self] = newValue }
    }
}

struct SummonStagedLanguagePack: Equatable, Sendable {
    let ticket: Int
    let expectedEpoch: Int
    let source: SummonLanguagePackSource
    let meta: SummonUIPackMeta
    let locale: String
    let rawData: SummonJSONValue
    let entries: [String: SummonLanguagePackEntry]
    let fallbackEnglishCount: Int
}

enum SummonLanguagePreviewPhase: Equatable, Sendable {
    case idle
    case loading(ticket: Int, source: SummonLanguagePackSource, expectedEpoch: Int)
    case staged(SummonStagedLanguagePack)
    case failed(ticket: Int, source: SummonLanguagePackSource, message: String)
}

enum SummonLanguagePackError: LocalizedError, Equatable, Sendable {
    case unauthenticated
    case invalidSource
    case invalidUTF8
    case invalidJSON
    case duplicateKey(String)
    case unsupportedFormat
    case headerMismatch
    case invalidLocale
    case emptyEntries
    case invalidEntry(String)
    case staleContext
    case storageFailed

    var errorDescription: String? {
        let i18n = SummonI18n.active
        return switch self {
        case .unauthenticated: i18n.t("mobile.lang.error_unauthenticated")
        case .invalidSource: i18n.t("mobile.lang.error_invalid_source")
        case .invalidUTF8, .invalidJSON, .duplicateKey, .unsupportedFormat, .headerMismatch, .invalidLocale, .invalidEntry:
            i18n.t("mobile.protect.error.pack_invalid")
        case .emptyEntries: i18n.t("mobile.protect.error.pack_empty")
        case .staleContext: i18n.t("mobile.lang.error_stale_context")
        case .storageFailed: i18n.t("mobile.lang.error_storage_failed")
        }
    }
}

enum SummonLanguageMatcher {
    static func matchSystemLocale(from preferredLanguages: [String] = Locale.preferredLanguages) -> String {
        for raw in preferredLanguages {
            if let matched = matchSingleTag(raw) {
                return matched.rawValue
            }
        }
        return SummonBuiltInLocale.en.rawValue
    }

    static func matchSingleTag(_ raw: String) -> SummonBuiltInLocale? {
        let base = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .split(whereSeparator: { $0 == "." || $0 == "@" })
            .first
            .map(String.init)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !base.isEmpty else { return nil }
        let parts = base.replacingOccurrences(of: "_", with: "-")
            .split(separator: "-", omittingEmptySubsequences: true)
            .map(String.init)
        guard let first = parts.first?.lowercased() else { return nil }
        guard let rules = SummonLanguageManifest.bundled?.matching else {
            return first == "en" ? .en : nil
        }
        let chinese = rules.chinese
        guard first == chinese.language else {
            return SummonBuiltInLocale.parse(rules.languageMatches[first])
        }
        var region: String?
        for sub in parts.dropFirst() {
            if sub.count == 1 { break }
            if sub.count == 4, sub.utf8.allSatisfy(Self.isASCIIAlpha) {
                let script = sub.prefix(1).uppercased() + sub.dropFirst().lowercased()
                return SummonBuiltInLocale.parse(chinese.scriptMatches[script])
            }
            if region == nil, (sub.count == 2 && sub.utf8.allSatisfy(Self.isASCIIAlpha))
                || (sub.count == 3 && sub.utf8.allSatisfy(Self.isASCIIDigit)) {
                region = sub.uppercased()
            }
        }
        guard let region else { return nil }
        return SummonBuiltInLocale.parse(chinese.regionMatchesWithoutScript[region])
    }

    static func normalizeBCP47(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard raw == trimmed, trimmed.utf8.count >= 2, !trimmed.contains("_") else { return nil }
        let rawParts = trimmed.split(separator: "-", omittingEmptySubsequences: false).map(String.init)
        guard !rawParts.isEmpty, rawParts.last?.count != 1 else { return nil }

        var normalized: [String] = []
        normalized.reserveCapacity(rawParts.count)
        var inExtension = false
        for (idx, part) in rawParts.enumerated() {
            guard (1...8).contains(part.utf8.count),
                  part.utf8.allSatisfy({ isASCIIAlpha($0) || isASCIIDigit($0) }) else {
                return nil
            }
            if idx == 0 {
                let validPrimary = (2...3).contains(part.count) || (4...8).contains(part.count)
                guard validPrimary, part.utf8.allSatisfy(isASCIIAlpha) else { return nil }
                normalized.append(part.lowercased())
                continue
            }
            if part.count == 1 {
                inExtension = true
                normalized.append(part.lowercased())
                continue
            }
            if inExtension {
                normalized.append(part.lowercased())
            } else if part.count == 4, part.utf8.allSatisfy(isASCIIAlpha) {
                normalized.append(part.prefix(1).uppercased() + part.dropFirst().lowercased())
            } else if (part.count == 2 && part.utf8.allSatisfy(isASCIIAlpha))
                        || (part.count == 3 && part.utf8.allSatisfy(isASCIIDigit)) {
                normalized.append(part.uppercased())
            } else {
                normalized.append(part.lowercased())
            }
        }
        return normalized.joined(separator: "-")
    }

    static func platformDisplayName(for localeTag: String, in displayLocaleTag: String) -> String {
        guard let normalized = normalizeBCP47(localeTag) else { return localeTag }
        if let builtin = SummonBuiltInLocale.parse(normalized) {
            return builtin.nativeName
        }
        let displayLocale = Locale(identifier: displayLocaleTag)
        if let localized = displayLocale.localizedString(forIdentifier: normalized)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !localized.isEmpty {
            return localized
        }
        return normalized
    }

    private static func isASCIIAlpha(_ byte: UInt8) -> Bool {
        (65...90).contains(byte) || (97...122).contains(byte)
    }

    private static func isASCIIDigit(_ byte: UInt8) -> Bool {
        (48...57).contains(byte)
    }
}

/// Strict UTF-8 + RFC 8259 JSON parser rejecting duplicate keys at every object level.
enum SummonStrictJSON {
    private static let maxDepth = 64

    static func parse(_ data: Data) throws -> SummonJSONValue {
        guard !data.isEmpty else {
            throw SummonLanguagePackError.invalidJSON
        }
        guard String(data: data, encoding: .utf8) != nil else {
            throw SummonLanguagePackError.invalidUTF8
        }
        var bytes = Array(data)
        if bytes.count >= 3, bytes[0] == 0xEF, bytes[1] == 0xBB, bytes[2] == 0xBF {
            bytes.removeFirst(3)
        }
        var scanner = Scanner(bytes: bytes)
        let value = try scanner.parseValue(depth: 0)
        scanner.skipWhitespace()
        guard scanner.pos == scanner.bytes.count else {
            throw SummonLanguagePackError.invalidJSON
        }
        return value
    }

    private struct Scanner {
        let bytes: [UInt8]
        var pos: Int = 0
        private let decoder = JSONDecoder()

        mutating func skipWhitespace() {
            while pos < bytes.count {
                switch bytes[pos] {
                case 0x20, 0x09, 0x0A, 0x0D: pos += 1
                default: return
                }
            }
        }

        mutating func parseValue(depth: Int) throws -> SummonJSONValue {
            guard depth <= maxDepth else {
                throw SummonLanguagePackError.invalidJSON
            }
            skipWhitespace()
            guard pos < bytes.count else {
                throw SummonLanguagePackError.invalidJSON
            }
            switch bytes[pos] {
            case 0x7B:
                return try parseObject(depth: depth + 1)
            case 0x5B:
                return try parseArray(depth: depth + 1)
            case 0x22:
                return .string(try parseString())
            case 0x74:
                try expectLiteral([0x74, 0x72, 0x75, 0x65])
                return .bool(true)
            case 0x66:
                try expectLiteral([0x66, 0x61, 0x6C, 0x73, 0x65])
                return .bool(false)
            case 0x6E:
                try expectLiteral([0x6E, 0x75, 0x6C, 0x6C])
                return .null
            case 0x2D, 0x30...0x39:
                return .number(try parseNumber())
            default:
                throw SummonLanguagePackError.invalidJSON
            }
        }

        private mutating func expectLiteral(_ expected: [UInt8]) throws {
            guard pos + expected.count <= bytes.count,
                  Array(bytes[pos..<(pos + expected.count)]) == expected else {
                throw SummonLanguagePackError.invalidJSON
            }
            pos += expected.count
        }

        private mutating func parseString() throws -> String {
            guard pos < bytes.count, bytes[pos] == 0x22 else {
                throw SummonLanguagePackError.invalidJSON
            }
            let start = pos
            pos += 1
            while pos < bytes.count {
                let b = bytes[pos]
                if b == 0x22 {
                    pos += 1
                    let tokenData = Data(bytes[start..<pos])
                    guard let decoded = try? decoder.decode(String.self, from: tokenData) else {
                        throw SummonLanguagePackError.invalidJSON
                    }
                    return decoded
                }
                if b == 0x5C {
                    pos += 2
                    continue
                }
                if b < 0x20 {
                    throw SummonLanguagePackError.invalidJSON
                }
                pos += 1
            }
            throw SummonLanguagePackError.invalidJSON
        }

        private mutating func parseNumber() throws -> Double {
            let start = pos
            if pos < bytes.count, bytes[pos] == 0x2D { pos += 1 }
            let intStart = pos
            while pos < bytes.count, (0x30...0x39).contains(bytes[pos]) { pos += 1 }
            guard pos > intStart else {
                throw SummonLanguagePackError.invalidJSON
            }
            if pos - intStart > 1, bytes[intStart] == 0x30 {
                throw SummonLanguagePackError.invalidJSON
            }
            if pos < bytes.count, bytes[pos] == 0x2E {
                pos += 1
                let fracStart = pos
                while pos < bytes.count, (0x30...0x39).contains(bytes[pos]) { pos += 1 }
                guard pos > fracStart else {
                    throw SummonLanguagePackError.invalidJSON
                }
            }
            if pos < bytes.count, bytes[pos] == 0x65 || bytes[pos] == 0x45 {
                pos += 1
                if pos < bytes.count, bytes[pos] == 0x2B || bytes[pos] == 0x2D { pos += 1 }
                let expStart = pos
                while pos < bytes.count, (0x30...0x39).contains(bytes[pos]) { pos += 1 }
                guard pos > expStart else {
                    throw SummonLanguagePackError.invalidJSON
                }
            }
            let tokenData = Data(bytes[start..<pos])
            guard let number = try? decoder.decode(Double.self, from: tokenData), number.isFinite else {
                throw SummonLanguagePackError.invalidJSON
            }
            return number
        }

        private mutating func parseArray(depth: Int) throws -> SummonJSONValue {
            pos += 1
            skipWhitespace()
            if pos < bytes.count, bytes[pos] == 0x5D {
                pos += 1
                return .array([])
            }
            var items: [SummonJSONValue] = []
            while true {
                items.append(try parseValue(depth: depth))
                skipWhitespace()
                guard pos < bytes.count else {
                    throw SummonLanguagePackError.invalidJSON
                }
                if bytes[pos] == 0x2C {
                    pos += 1
                    continue
                }
                if bytes[pos] == 0x5D {
                    pos += 1
                    return .array(items)
                }
                throw SummonLanguagePackError.invalidJSON
            }
        }

        private mutating func parseObject(depth: Int) throws -> SummonJSONValue {
            pos += 1
            skipWhitespace()
            if pos < bytes.count, bytes[pos] == 0x7D {
                pos += 1
                return .object([:])
            }
            var dict: [String: SummonJSONValue] = [:]
            while true {
                skipWhitespace()
                let key = try parseString()
                if dict[key] != nil {
                    throw SummonLanguagePackError.duplicateKey(key)
                }
                skipWhitespace()
                guard pos < bytes.count, bytes[pos] == 0x3A else {
                    throw SummonLanguagePackError.invalidJSON
                }
                pos += 1
                let val = try parseValue(depth: depth)
                dict[key] = val
                skipWhitespace()
                guard pos < bytes.count else {
                    throw SummonLanguagePackError.invalidJSON
                }
                if bytes[pos] == 0x2C {
                    pos += 1
                    continue
                }
                if bytes[pos] == 0x7D {
                    pos += 1
                    return .object(dict)
                }
                throw SummonLanguagePackError.invalidJSON
            }
        }
    }
}

enum SummonLanguagePackValidator {
    private static func exactPositiveInt(_ value: SummonJSONValue) -> Int? {
        guard case .number(let number) = value,
              let exact = Int(exactly: number),
              exact >= 1 else {
            return nil
        }
        return exact
    }

    static func verifyEnvelope(
        rawData: SummonJSONValue,
        expectedMeta: SummonUIPackMeta?
    ) throws -> (locale: String, catalog: Int, version: String, entries: [String: SummonLanguagePackEntry]) {
        guard let root = rawData.object else {
            throw SummonLanguagePackError.invalidJSON
        }
        guard let format = exactPositiveInt(root["format"] ?? .null), format == 1 else {
            throw SummonLanguagePackError.unsupportedFormat
        }
        guard let version = root["version"]?.string,
              UUID(uuidString: version) != nil else {
            throw SummonLanguagePackError.headerMismatch
        }
        guard let catalog = exactPositiveInt(root["catalog"] ?? .null) else {
            throw SummonLanguagePackError.headerMismatch
        }
        guard let rawLocale = root["locale"]?.string,
              let normalizedLocale = SummonLanguageMatcher.normalizeBCP47(rawLocale) else {
            throw SummonLanguagePackError.invalidLocale
        }
        if let expectedMeta {
            guard expectedMeta.format == 1,
                  expectedMeta.version == version,
                  expectedMeta.catalog == catalog,
                  expectedMeta.locale == rawLocale else {
                throw SummonLanguagePackError.headerMismatch
            }
        }
        guard let rawEntries = root["entries"]?.object, !rawEntries.isEmpty else {
            throw SummonLanguagePackError.emptyEntries
        }
        var parsedEntries: [String: SummonLanguagePackEntry] = [:]
        parsedEntries.reserveCapacity(rawEntries.count)
        for (key, itemValue) in rawEntries {
            guard let def = SummonLanguageCatalog.shared.entries[key], def.protectedGroup == nil else { continue }
            guard let itemObj = itemValue.object, let rev = exactPositiveInt(itemObj["rev"] ?? .null),
                  rev == def.rev else { continue }
            guard let text = itemObj["text"]?.string,
                  !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  !text.unicodeScalars.contains(where: { $0.value < 32 && ![9, 10, 13].contains($0.value) }),
                  SummonLanguageCatalog.extractPlaceholderCounts(text) == def.argCounts else {
                throw SummonLanguagePackError.invalidEntry(key)
            }
            parsedEntries[key] = SummonLanguagePackEntry(rev: rev, text: text)
        }
        return (normalizedLocale, catalog, version, parsedEntries)
    }
}

@MainActor
@Observable
final class SummonLanguageController {
    private struct PersistedBase: Codable, Equatable, Sendable {
        var mode: SummonLanguageMode = .system
        var locale: String? = nil
    }

    private struct PersistedPersonalRecord: Codable, Equatable, Sendable {
        var locale: String
        var pack: SummonLanguagePack
    }

    private struct PersistedState: Codable, Equatable, Sendable {
        var epoch: Int = 0
        var base: PersistedBase = PersistedBase()
        var personalPacks: [String: PersistedPersonalRecord] = [:]
    }

    private(set) var scope: String
    private(set) var activeNodeID: String?
    private(set) var epoch: Int
    private(set) var mode: SummonLanguageMode
    private(set) var locale: String
    private(set) var pack: SummonLanguagePack?
    private(set) var activeEntries: [String: SummonLanguagePackEntry] = [:]
    private(set) var previewPhase: SummonLanguagePreviewPhase = .idle
    private(set) var isPreviewPresented: Bool = false

    /// Suppresses chat read-position & delivery visibility sampling while language preview covers the chat.
    var isPreviewCovering: Bool {
        isPreviewPresented
    }

    var foundationLocale: Locale {
        Locale(identifier: locale)
    }

    var systemMatchedLocale: String {
        systemLocale
    }

    var i18n: SummonI18n {
        SummonI18n(epoch: epoch, mode: mode, locale: locale, personalEntries: activeEntries)
    }

    var snapshot: SummonLanguageSnapshot {
        SummonLanguageSnapshot(epoch: epoch, mode: mode, locale: locale, pack: pack)
    }

    @ObservationIgnored private var storageURL: URL?
    @ObservationIgnored private var persisted: PersistedState
    private var systemLocale: String
    @ObservationIgnored private weak var previewStore: SummonStore?
    @ObservationIgnored private var previewNodeGeneration = 0
    @ObservationIgnored private var previewTicketCounter: Int = 0
    @ObservationIgnored private var previewLoadTask: Task<Void, Never>?

    init(
        initialScope: String = "",
        initialNodeID: String? = nil,
        storageDirectory: URL? = nil,
        preferredLanguages: [String] = Locale.preferredLanguages
    ) {
        let directory = storageDirectory ?? Self.defaultStorageDirectory()
        let fileURL = directory?.appending(path: "ui-language.json")
        self.storageURL = fileURL
        let cleanScope = Self.cleanScope(initialScope)
        let loaded = Self.loadPersistedState(from: fileURL, activeScope: cleanScope)
        let matchedSystem = SummonLanguageMatcher.matchSystemLocale(from: preferredLanguages)

        self.scope = cleanScope
        self.activeNodeID = initialNodeID
        self.persisted = loaded.state
        self.systemLocale = matchedSystem
        self.epoch = loaded.state.epoch

        let resolved = Self.resolveEffective(state: loaded.state, scope: cleanScope, systemLocale: matchedSystem)
        self.mode = resolved.mode
        self.locale = resolved.locale
        self.pack = resolved.pack
        self.activeEntries = resolved.entries
        SummonI18n.setActive(SummonI18n(
            epoch: loaded.state.epoch,
            mode: resolved.mode,
            locale: resolved.locale,
            personalEntries: resolved.entries
        ))
    }

    func refreshSystemLanguages(_ preferredLanguages: [String] = Locale.preferredLanguages) {
        let nextSystem = SummonLanguageMatcher.matchSystemLocale(from: preferredLanguages)
        guard nextSystem != systemLocale else { return }
        systemLocale = nextSystem
        applyEffectiveFromPersisted()
    }

    func syncContext(accountScope: String, activeNodeID: String?, storageDirectory: URL? = nil) {
        if let storageDirectory {
            let candidateURL = storageDirectory.appending(path: "ui-language.json")
            if candidateURL != storageURL {
                storageURL = candidateURL
                persisted = Self.loadPersistedState(from: candidateURL, activeScope: Self.cleanScope(accountScope)).state
            }
        }
        let nextScope = Self.cleanScope(accountScope)
        let scopeChanged = nextScope != scope
        let nodeChanged = activeNodeID != self.activeNodeID
        guard scopeChanged || nodeChanged else { return }

        invalidatePendingPreview()
        self.scope = nextScope
        self.activeNodeID = activeNodeID
        if scopeChanged {
            applyEffectiveFromPersisted()
        }
    }

    @discardableResult
    func selectSystem() -> Bool {
        guard let nextEpoch = persisted.epoch.checkedIncrement else { return false }
        var candidate = persisted
        candidate.epoch = nextEpoch
        candidate.base = PersistedBase(mode: .system, locale: nil)
        if !scope.isEmpty {
            candidate.personalPacks.removeValue(forKey: scope)
        }
        guard persistAtomically(candidate) else { return false }
        invalidatePendingPreview()
        persisted = candidate
        applyEffectiveFromPersisted()
        return true
    }

    @discardableResult
    func selectBuiltin(_ target: SummonBuiltInLocale) -> Bool {
        guard let nextEpoch = persisted.epoch.checkedIncrement else { return false }
        var candidate = persisted
        candidate.epoch = nextEpoch
        candidate.base = PersistedBase(mode: .builtin, locale: target.rawValue)
        if !scope.isEmpty {
            candidate.personalPacks.removeValue(forKey: scope)
        }
        guard persistAtomically(candidate) else { return false }
        invalidatePendingPreview()
        persisted = candidate
        applyEffectiveFromPersisted()
        return true
    }

    @discardableResult
    func selectBuiltin(locale rawLocale: String) -> Bool {
        guard let parsed = SummonBuiltInLocale.parse(rawLocale) else { return false }
        return selectBuiltin(parsed)
    }

    @discardableResult
    func removePersonalPack() -> Bool {
        selectSystem()
    }

    func setPreviewPresented(_ presented: Bool) {
        if !presented {
            cancelPreview()
        } else {
            isPreviewPresented = true
        }
    }

    func cancelPreview() {
        invalidatePendingPreview()
    }

    func makePreviewI18n(for staged: SummonStagedLanguagePack) -> SummonI18n {
        SummonI18n(
            epoch: epoch + 1,
            mode: .personal,
            locale: staged.locale,
            personalEntries: staged.entries
        )
    }

    /// Downloads the fixed-revision personal pack from its origin node and stages a frozen verified snapshot for preview.
    /// Always verifies entries against the local catalog with zero bypass option; never activates before confirmation.
    @discardableResult
    func loadPersonalPackForPreview(
        from store: SummonStore,
        message: SummonMessage,
        attachment: SummonAttachment,
        originAccount: String,
        originNodeID: String?
    ) -> Int? {
        let currentScope = store.languageScope
        guard currentScope == originAccount, originNodeID == store.activeNodeID else { return nil }
        syncContext(accountScope: currentScope, activeNodeID: store.activeNodeID, storageDirectory: store.storageDirectory)
        previewLoadTask?.cancel()
        previewTicketCounter += 1
        previewStore = store
        previewNodeGeneration = store.nodeGeneration
        let ticket = previewTicketCounter
        let dummySource = SummonLanguagePackSource(
            accountId: currentScope,
            nodeId: originNodeID ?? "",
            roomId: message.roomId,
            messageId: message.id,
            fileId: attachment.id,
            revision: attachment.revision ?? 0
        )
        isPreviewPresented = true

        guard !currentScope.isEmpty else {
            previewPhase = .failed(
                ticket: ticket,
                source: dummySource,
                message: SummonLanguagePackError.unauthenticated.localizedDescription
            )
            return ticket
        }
        guard let descriptor = attachment.uiPackDescriptor(
            accountId: currentScope,
            nodeId: originNodeID,
            roomId: message.roomId,
            messageId: message.id,
            requiresNodeId: store.settings.hubUsername != nil
        ) else {
            previewPhase = .failed(
                ticket: ticket,
                source: dummySource,
                message: SummonLanguagePackError.invalidSource.localizedDescription
            )
            return ticket
        }

        let expectedEpoch = self.epoch
        let expectedNode = self.activeNodeID
        previewPhase = .loading(ticket: ticket, source: descriptor.source, expectedEpoch: expectedEpoch)

        previewLoadTask = Task { [weak self] in
            do {
                let bytes = try await store.fetchUIPackData(source: descriptor.source)
                let parsedAndValidated = try await Task.detached(priority: .userInitiated) {
                    let json = try SummonStrictJSON.parse(bytes)
                    let envelope = try SummonLanguagePackValidator.verifyEnvelope(
                        rawData: json,
                        expectedMeta: descriptor.meta
                    )
                    let filtered = SummonLanguageCatalog.shared.filterPersonalEntries(envelope.entries)
                    guard !filtered.accepted.isEmpty else {
                        throw SummonLanguagePackError.emptyEntries
                    }
                    return (
                        json: json,
                        locale: envelope.locale,
                        entries: filtered.accepted,
                        fallbackCount: filtered.fallbackCount
                    )
                }.value

                guard !Task.isCancelled, let self else { return }
                guard self.isTicketCurrent(
                    ticket,
                    expectedScope: descriptor.source.accountId,
                    expectedNode: expectedNode,
                    expectedEpoch: expectedEpoch
                ) else {
                    return
                }
                let staged = SummonStagedLanguagePack(
                    ticket: ticket,
                    expectedEpoch: expectedEpoch,
                    source: descriptor.source,
                    meta: descriptor.meta,
                    locale: parsedAndValidated.locale,
                    rawData: parsedAndValidated.json,
                    entries: parsedAndValidated.entries,
                    fallbackEnglishCount: parsedAndValidated.fallbackCount
                )
                self.previewPhase = .staged(staged)
            } catch {
                guard !Task.isCancelled, let self else { return }
                guard self.isTicketCurrent(
                    ticket,
                    expectedScope: descriptor.source.accountId,
                    expectedNode: expectedNode,
                    expectedEpoch: expectedEpoch
                ) else {
                    return
                }
                self.previewPhase = .failed(
                    ticket: ticket,
                    source: descriptor.source,
                    message: (error as? SummonLanguagePackError)?.localizedDescription ?? SummonI18n.active.t("mobile.protect.error.pack_revision_missing")
                )
            }
        }
        return ticket
    }

    /// Commits only the already-previewed frozen snapshot atomically without re-fetching over network.
    @discardableResult
    func commitStagedPersonalPack(ticket: Int) -> Bool {
        guard case .staged(let staged) = previewPhase,
              staged.ticket == ticket,
              isTicketCurrent(ticket, expectedScope: staged.source.accountId, expectedNode: activeNodeID, expectedEpoch: staged.expectedEpoch),
              staged.expectedEpoch == epoch,
              !scope.isEmpty,
              staged.source.accountId == scope,
              !staged.entries.isEmpty,
              let nextEpoch = persisted.epoch.checkedIncrement else {
            return false
        }
        let frozenPack = SummonLanguagePack(source: staged.source, data: staged.rawData)
        var candidate = persisted
        candidate.epoch = nextEpoch
        candidate.personalPacks[scope] = PersistedPersonalRecord(locale: staged.locale, pack: frozenPack)

        guard persistAtomically(candidate) else {
            return false
        }
        invalidatePendingPreview()
        persisted = candidate
        epoch = candidate.epoch
        mode = .personal
        locale = staged.locale
        pack = frozenPack
        activeEntries = staged.entries
        SummonI18n.setActive(i18n)
        return true
    }

    private func isTicketCurrent(
        _ ticket: Int,
        expectedScope: String,
        expectedNode: String?,
        expectedEpoch: Int
    ) -> Bool {
        ticket == previewTicketCounter
            && previewStore?.languageScope == expectedScope
            && previewStore?.activeNodeID == expectedNode
            && previewStore?.nodeGeneration == previewNodeGeneration
            && scope == expectedScope
            && activeNodeID == expectedNode
            && epoch == expectedEpoch
    }

    private func invalidatePendingPreview() {
        previewLoadTask?.cancel()
        previewLoadTask = nil
        previewStore = nil
        previewTicketCounter += 1
        previewPhase = .idle
        isPreviewPresented = false
    }

    private func applyEffectiveFromPersisted() {
        let resolved = Self.resolveEffective(state: persisted, scope: scope, systemLocale: systemLocale)
        epoch = persisted.epoch
        mode = resolved.mode
        locale = resolved.locale
        pack = resolved.pack
        activeEntries = resolved.entries
        SummonI18n.setActive(i18n)
    }

    private static func resolveEffective(
        state: PersistedState,
        scope: String,
        systemLocale: String
    ) -> (mode: SummonLanguageMode, locale: String, pack: SummonLanguagePack?, entries: [String: SummonLanguagePackEntry]) {
        if !scope.isEmpty, let record = state.personalPacks[scope] {
            if let verified = try? SummonLanguagePackValidator.verifyEnvelope(rawData: record.pack.data, expectedMeta: nil) {
                let filtered = SummonLanguageCatalog.shared.filterPersonalEntries(verified.entries)
                if !filtered.accepted.isEmpty {
                    return (.personal, verified.locale, record.pack, filtered.accepted)
                }
            }
            return (.system, systemLocale, nil, [:])
        }
        switch state.base.mode {
        case .builtin:
            if let builtin = SummonBuiltInLocale.parse(state.base.locale) {
                return (.builtin, builtin.rawValue, nil, [:])
            }
            return (.system, systemLocale, nil, [:])
        case .system, .personal:
            return (.system, systemLocale, nil, [:])
        }
    }

    private func persistAtomically(_ candidate: PersistedState) -> Bool {
        guard let url = storageURL else { return false }
        do {
            try FileManager.default.createDirectory(
                at: url.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            let encoded = try JSONEncoder().encode(candidate)
            try encoded.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            return true
        } catch {
            return false
        }
    }

    private static func cleanScope(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
            return ""
        }
        return trimmed
    }

    private static func defaultStorageDirectory() -> URL? {
        guard let root = try? FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        ) else {
            return nil
        }
        var dir = root.appending(path: "SummonNative", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        return dir
    }

    private static func loadPersistedState(from url: URL?, activeScope: String) -> (state: PersistedState, corrupted: Bool) {
        guard let url, let data = try? Data(contentsOf: url) else {
            return (PersistedState(), false)
        }
        guard (try? SummonStrictJSON.parse(data)) != nil,
              var decoded = try? JSONDecoder().decode(PersistedState.self, from: data),
              decoded.epoch >= 0 else {
            return (PersistedState(), true)
        }
        switch decoded.base.mode {
        case .system:
            decoded.base.locale = nil
        case .builtin:
            if let valid = SummonBuiltInLocale.parse(decoded.base.locale) {
                decoded.base.locale = valid.rawValue
            } else {
                decoded.base = PersistedBase(mode: .system, locale: nil)
            }
        case .personal:
            decoded.base = PersistedBase(mode: .system, locale: nil)
        }

        var cleanPacks: [String: PersistedPersonalRecord] = [:]
        var activePackCorrupted = false
        for (rawKey, record) in decoded.personalPacks {
            let key = cleanScope(rawKey)
            guard !key.isEmpty else { continue }
            if record.pack.source.isStructurallyValid,
               record.pack.source.accountId == key,
               let envelope = try? SummonLanguagePackValidator.verifyEnvelope(rawData: record.pack.data, expectedMeta: nil) {
                cleanPacks[key] = PersistedPersonalRecord(locale: envelope.locale, pack: record.pack)
            } else if key == activeScope {
                activePackCorrupted = true
            }
        }
        decoded.personalPacks = cleanPacks
        if activePackCorrupted {
            decoded.base = PersistedBase(mode: .system, locale: nil)
        }
        return (decoded, activePackCorrupted)
    }
}

private extension Int {
    var checkedIncrement: Int? {
        self < Int.max ? self + 1 : nil
    }
}

// MARK: - Trusted 🌐 Language Switcher & Native Sample Preview Sheet

struct SummonLanguageGlobeButton: View {
    var showCurrentLabel: Bool = false
    @Environment(SummonLanguageController.self) private var language
    @Environment(\.summonI18n) private var i18n
    @State private var showPicker = false

    private var currentSummary: String {
        switch language.mode {
        case .system:
            return SummonBuiltInLocale.parse(language.locale)?.nativeName ?? "English"
        case .builtin:
            return SummonBuiltInLocale.parse(language.locale)?.nativeName ?? "English"
        case .personal:
            return SummonLanguageMatcher.platformDisplayName(for: language.locale, in: language.locale)
        }
    }

    var body: some View {
        Button {
            showPicker = true
        } label: {
            HStack(spacing: 5) {
                Text("🌐")
                    .font(.system(size: 16))
                if showCurrentLabel {
                    Text(currentSummary)
                        .summonFont(.footnote, weight: .medium)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, showCurrentLabel ? 10 : 8)
            .padding(.vertical, 6)
            .background(SummonTheme.surface, in: Capsule())
            .overlay { Capsule().strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.8) }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(i18n.t("protect.lang.a11y_open"))
        .summonSheet(isPresented: $showPicker) {
            SummonLanguagePickerSheet()
                .environment(language)
                .environment(\.summonI18n, language.i18n)
        }
    }
}

struct SummonLanguageSettingsRow: View {
    @Environment(SummonLanguageController.self) private var language
    @Environment(\.summonI18n) private var i18n
    @State private var showPicker = false

    private var activeLabel: String {
        switch language.mode {
        case .system:
            let matched = SummonBuiltInLocale.parse(language.locale)?.nativeName ?? "English"
            return i18n.t("protect.lang.follow_system_active", ["language": matched])
        case .builtin:
            return SummonBuiltInLocale.parse(language.locale)?.nativeName ?? "English"
        case .personal:
            let name = SummonLanguageMatcher.platformDisplayName(for: language.locale, in: language.locale)
            return i18n.t("protect.lang.personal_active", ["language": name])
        }
    }

    var body: some View {
        Button {
            showPicker = true
        } label: {
            HStack(spacing: 10) {
                Text("🌐")
                    .font(.system(size: 18))
                Text(i18n.t("protect.lang.title"))
                    .foregroundStyle(.primary)
                Spacer(minLength: 8)
                Text(activeLabel)
                    .summonFont(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.tertiary)
            }
        }
        .accessibilityLabel(i18n.t("protect.lang.a11y_open"))
        .summonSheet(isPresented: $showPicker) {
            SummonLanguagePickerSheet()
                .environment(language)
                .environment(\.summonI18n, language.i18n)
        }
    }
}

struct SummonLanguagePickerSheet: View {
    @Environment(SummonLanguageController.self) private var language
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    @State private var saveError: String?

    var body: some View {
        NavigationStack {
            List {
                if language.mode == .personal {
                    Section {
                        let packName = SummonLanguageMatcher.platformDisplayName(for: language.locale, in: language.locale)
                        HStack {
                            Label(i18n.t("protect.lang.personal_active", ["language": packName]), systemImage: "checkmark.seal.fill")
                                .foregroundStyle(SummonTheme.ok)
                            Spacer()
                        }
                        Button(role: .destructive) {
                            if !language.removePersonalPack() {
                                saveError = i18n.t("mobile.lang.error_storage_failed")
                            } else {
                                saveError = nil
                            }
                        } label: {
                            Text(i18n.t("protect.lang.remove_pack"))
                        }
                    } header: {
                        Text(i18n.t("protect.lang.personal_badge"))
                    }
                }

                Section {
                    Button {
                        if !language.selectSystem() {
                            saveError = i18n.t("mobile.lang.error_storage_failed")
                        } else {
                            saveError = nil
                        }
                    } label: {
                        let matchedName = SummonBuiltInLocale.parse(language.systemMatchedLocale)?.nativeName ?? "English"
                        HStack {
                            Text(language.mode == .system
                                 ? i18n.t("protect.lang.follow_system_active", ["language": matchedName])
                                 : i18n.t("protect.lang.follow_system"))
                                .foregroundStyle(.primary)
                            Spacer()
                            if language.mode == .system {
                                Image(systemName: "checkmark")
                                    .foregroundStyle(SummonTheme.ok)
                            }
                        }
                    }

                    ForEach(SummonBuiltInLocale.allCases) { item in
                        Button {
                            if !language.selectBuiltin(item) {
                                saveError = i18n.t("mobile.lang.error_storage_failed")
                            } else {
                                saveError = nil
                            }
                        } label: {
                            HStack {
                                // Trusted native language names are never altered by personal packs.
                                Text(item.nativeName)
                                    .foregroundStyle(.primary)
                                Spacer()
                                if language.mode == .builtin && language.locale == item.rawValue {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(SummonTheme.ok)
                                }
                            }
                        }
                    }
                } footer: {
                    Text(i18n.t("mobile.lang.current_desc"))
                }

                if language.mode != .system {
                    Section {
                        Button {
                            if !language.selectSystem() {
                                saveError = i18n.t("mobile.lang.error_storage_failed")
                            } else {
                                saveError = nil
                            }
                        } label: {
                            Text(i18n.t("protect.lang.reset_default"))
                        }
                    }
                }

                if let saveError {
                    Section {
                        InlineError(message: saveError)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(SummonTheme.background)
            .navigationTitle("🌐 \(i18n.t("protect.lang.title"))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(i18n.t("mobile.lang.done")) { dismiss() }
                }
            }
        }
    }
}

struct SummonLanguagePackPreviewSheet: View {
    @Environment(SummonStore.self) private var store
    @Environment(SummonLanguageController.self) private var language
    @Environment(\.summonI18n) private var i18n
    @State private var commitError: String?

    var body: some View {
        NavigationStack {
            Group {
                switch language.previewPhase {
                case .idle, .loading:
                    VStack(spacing: 16) {
                        ProgressView()
                            .controlSize(.large)
                        Text(i18n.t("mobile.lang.pack_loading"))
                            .summonFont(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(24)

                case .failed(_, _, let message):
                    VStack(spacing: 18) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.system(size: 36))
                            .foregroundStyle(SummonTheme.warn)
                        Text(message)
                            .summonFont(.body)
                            .multilineTextAlignment(.center)
                            .foregroundStyle(.primary)
                        Button(i18n.t("protect.preview.cancel")) {
                            language.cancelPreview()
                        }
                        .buttonStyle(.bordered)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(24)

                case .staged(let staged):
                    stagedPreviewBody(staged)
                }
            }
            .background(SummonTheme.background)
            .navigationTitle(previewNavigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(i18n.t("protect.preview.cancel")) {
                        language.cancelPreview()
                    }
                }
            }
        }
        .accessibilityLabel(i18n.t("protect.preview.a11y_dialog"))
    }

    private var previewNavigationTitle: String {
        if case .staged(let staged) = language.previewPhase {
            let langName = SummonLanguageMatcher.platformDisplayName(for: staged.locale, in: i18n.locale)
            return i18n.t("protect.preview.title", ["language": langName])
        }
        return "🌐 \(i18n.t("protect.lang.title"))"
    }

    @ViewBuilder
    private func stagedPreviewBody(_ staged: SummonStagedLanguagePack) -> some View {
        let previewI18n = language.makePreviewI18n(for: staged)
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(i18n.t("protect.preview.sample_notice"))
                        .summonFont(.footnote)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Label(
                            i18n.t("protect.preview.all_ready", ["count": staged.entries.count.formatted(.number.locale(i18n.foundationLocale))]),
                            systemImage: "checkmark.circle.fill"
                        )
                        .summonFont(.caption, weight: .semibold)
                        .foregroundStyle(SummonTheme.ok)
                    }
                    if staged.fallbackEnglishCount > 0 {
                        Label(
                            i18n.t("protect.preview.fallback_count", ["count": staged.fallbackEnglishCount.formatted(.number.locale(i18n.foundationLocale))]),
                            systemImage: "info.circle"
                        )
                        .summonFont(.caption)
                        .foregroundStyle(SummonTheme.warn)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7) }

                // Synthetic sample components rendered with the staged pack locally, strictly inert.
                SummonPackSampleCanvas(store: store)
                    .environment(\.summonI18n, previewI18n)
                    .environment(\.locale, previewI18n.foundationLocale)
                    .disabled(true)
                    .allowsHitTesting(false)

                if let commitError {
                    InlineError(message: commitError)
                }
            }
            .padding(16)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 10) {
                Button {
                    if language.commitStagedPersonalPack(ticket: staged.ticket) {
                        commitError = nil
                    } else {
                        commitError = i18n.t("mobile.lang.error_storage_failed")
                    }
                } label: {
                    Text(i18n.t("protect.preview.use_on_device"))
                        .summonFont(.body, weight: .semibold)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)

                Button {
                    language.cancelPreview()
                } label: {
                    Text(i18n.t("protect.preview.cancel"))
                        .summonFont(.subheadline)
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(SummonTheme.background.opacity(0.96))
        }
    }
}

private struct SummonPackSampleCanvas: View {
    let store: SummonStore
    @Environment(\.summonI18n) private var i18n

    private var sampleBots: [SummonBot] {
        [
            SummonBot(
                id: "sample-bot-1",
                name: "Summon",
                role_id: "group-lead",
                enabled: true,
                avatar: SummonAvatar(shape: "nuage", color: "#597C91")
            ),
            SummonBot(
                id: "sample-bot-2",
                name: "Coder",
                role_id: "specialist",
                enabled: true,
                avatar: SummonAvatar(shape: "hexagone", color: "#648468")
            ),
        ]
    }

    private var primaryEntry: HomeEntry {
        var room = SummonRoom(
            id: "sample-room-1",
            name: i18n.t("lang.preview_sample.room_primary"),
            mode: "group",
            members: ["user", "sample-bot-1", "sample-bot-2"]
        )
        room.attention = SummonRoomAttention(unread_count: 2)
        return HomeEntry(
            key: "sample:1",
            nodeID: "",
            nodeName: "",
            room: room,
            title: i18n.t("lang.preview_sample.room_primary"),
            preview: i18n.t("lang.preview_sample.room_primary_msg"),
            fullPreview: i18n.t("lang.preview_sample.room_primary_msg"),
            timestamp: "09:41",
            sortDate: "2026-12-29T09:41:00Z",
            isHub: false,
            isFocus: false,
            isShelved: false,
            isArchived: false,
            isWorking: false
        )
    }

    private var secondaryEntry: HomeEntry {
        let room = SummonRoom(
            id: "sample-room-2",
            name: i18n.t("lang.preview_sample.room_secondary"),
            mode: "group",
            members: ["user", "sample-bot-1"]
        )
        return HomeEntry(
            key: "sample:2",
            nodeID: "",
            nodeName: "",
            room: room,
            title: i18n.t("lang.preview_sample.room_secondary"),
            preview: i18n.t("activity.running", ["count": "1"]),
            fullPreview: i18n.t("activity.running", ["count": "1"]),
            timestamp: i18n.t("time.yesterday"),
            sortDate: "2026-12-28T18:20:00Z",
            isHub: false,
            isFocus: true,
            isShelved: false,
            isArchived: false,
            isWorking: true
        )
    }

    var body: some View {
        let rows = ConversationRows(store: store, i18n: i18n, sampleOnly: true)
        VStack(alignment: .leading, spacing: 16) {
            // 1. Real group list rows with synthetic sample rooms
            VStack(alignment: .leading, spacing: 10) {
                Text(i18n.t("mobile.lang.preview_section_list"))
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(.secondary)
                VStack(spacing: 12) {
                    rows.entryRowLabel(primaryEntry, bots: sampleBots)
                    Divider()
                    rows.entryRowLabel(secondaryEntry, bots: sampleBots)
                }
                .padding(14)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }

            // 2. Real chat header structure with synthetic sample room
            VStack(alignment: .leading, spacing: 10) {
                Text(i18n.t("mobile.lang.preview_section_header"))
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(.secondary)
                RoomHeaderPreview(title: primaryEntry.title, bot: sampleBots[0])
                .padding(12)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }

            // 3. Real display settings controls with inert sample values
            VStack(alignment: .leading, spacing: 10) {
                Text(i18n.t("mobile.lang.preview_section_settings"))
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 12) {
                    Text(i18n.t("mobile.display.mode_label"))
                        .summonFont(.subheadline, weight: .semibold)
                    SummonAppearancePicker(selection: .constant(SummonAppearance.system.rawValue))
                    Divider()
                    HStack {
                        Text(i18n.t("settings.display.zoom"))
                            .summonFont(.subheadline)
                        Spacer()
                        Text("100%")
                            .summonFont(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    HStack {
                        Text(i18n.t("settings.display.font_size"))
                            .summonFont(.subheadline)
                        Spacer()
                        Text("100%")
                            .summonFont(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(14)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }
        }
    }
}

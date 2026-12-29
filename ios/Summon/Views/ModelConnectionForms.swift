import SwiftUI
import Foundation

@MainActor struct ModelThinkingField: View {
    @Environment(\.summonI18n) private var i18n
    let label: String
    let defaultLabel: String
    let suggestions: [SummonJSONValue]?
    @Binding var value: String

    var body: some View {
        let levels = suggestions?.compactMap(\.string) ?? ["minimal", "low", "medium", "high", "xhigh", "max"]
        let options = (["off"] + levels).reduce(into: [String]()) { values, level in
            if !level.isEmpty, !values.contains(level) { values.append(level) }
        }
        HStack {
            TextField(label, text: $value, prompt: Text(defaultLabel)).textInputAutocapitalization(.never).autocorrectionDisabled()
            Menu {
                Button(defaultLabel) { value = "" }
                ForEach(options, id: \.self) { level in Button(level == "off" ? i18n.t("mobile.models.thinking_off") : level) { value = level } }
            } label: {
                Image(systemName: "chevron.up.chevron.down").accessibilityLabel(label)
            }
        }
    }
}

@MainActor struct ModelConnectionAdvancedFields: View {
    @Environment(\.summonI18n) private var i18n
    let entry: SummonJSONValue
    let selected: SummonJSONValue
    let presets: [SummonJSONValue]
    let busy: Bool
    let save: (SummonJSONValue) -> Void
    let discover: () async throws -> [SummonJSONValue]
    @State private var fields: [String: SummonJSONValue] = [:]
    @State private var choices: [SummonJSONValue] = []
    @State private var error: String?

    private func binding(_ key: String) -> Binding<String> {
        Binding(get: { fields[key]?.stringValue ?? "" }, set: { fields[key] = .string($0) })
    }

    var body: some View {
        DisclosureGroup(i18n.t("mobile.models.more_sub_settings")) {
            TextField(i18n.t("mobile.models.connection_name"), text: binding("name"))
            TextField(i18n.t("mobile.models.fallback_model_id"), text: binding("model")).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button(i18n.t("mobile.models.fetch_catalog")) {
                Task { do { choices = try await discover() } catch { self.error = error.localizedDescription } }
            }
            if !choices.isEmpty {
                Menu(i18n.t("mobile.models.choose_model")) {
                    ForEach(Array(choices.enumerated()), id: \.offset) { _, choice in
                        Button(choice["name"].string ?? choice["id"].stringValue) { fields["model"] = choice["id"] }
                    }
                }
            }
            ModelThinkingField(label: i18n.t("mobile.models.thinking_strength"), defaultLabel: i18n.t("common.default"), suggestions: selected["thinkingLevels"].array, value: binding("thinkingLevel"))
            TextField(i18n.t("mobile.models.context_window"), text: binding("contextWindow"), prompt: Text(i18n.t("common.default"))).keyboardType(.numberPad)
            TextField(i18n.t("mobile.models.max_output_tokens"), text: binding("maxTokens"), prompt: Text(i18n.t("common.default"))).keyboardType(.numberPad)
            if let error { Text(error).foregroundStyle(.orange) }
            Button(i18n.t("common.save_changes")) {
                var payload = fields
                for key in ["usage", "identity", "configured", "active", "effectiveBudget", "thinkingLevels", "effectivePurposes", "availableModels", "vision"] { payload.removeValue(forKey: key) }
                let level = fields["thinkingLevel"]?.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                payload["thinkingLevel"] = level.isEmpty ? .null : .string(level)
                save(.object(payload))
            }
            .disabled(busy)
        }
        .onAppear { fields = entry.object ?? [:] }
    }
}

@MainActor struct ModelApiCompactForm: View {
    @Environment(\.summonI18n) private var i18n
    let entry: SummonJSONValue
    let selected: SummonJSONValue
    let presets: [SummonJSONValue]
    let busy: Bool
    let save: (SummonJSONValue) -> Void
    let test: () -> Void
    let setDefault: (SummonJSONValue) -> Void
    let remove: () -> Void
    let discover: () async throws -> [SummonJSONValue]
    @State private var fields: [String: SummonJSONValue] = [:]
    @State private var choices: [SummonJSONValue] = []
    @State private var error: String?
    @State private var confirmRemove = false

    private var modelChoices: [SummonJSONValue] {
        let preset = presets.first { $0["id"].string == fields["provider"]?.string }
        let ids = Set(choices.compactMap { $0["id"].string })
        return choices + (preset?["models"].array ?? []).filter { !ids.contains($0["id"].stringValue) }
    }
    private var thinkingLevels: [SummonJSONValue]? {
        let model = fields["model"]?.stringValue
        return modelChoices.first { $0["id"].string == model }?["thinkingLevels"].array
            ?? (model == selected["model"].string ? selected["thinkingLevels"].array : nil)
    }
    private func binding(_ key: String) -> Binding<String> {
        Binding(get: { fields[key]?.stringValue ?? "" }, set: { fields[key] = .string($0) })
    }

    var body: some View {
        Group {
            providerPresets
            TextField(i18n.t("common.name"), text: binding("name"), prompt: Text(i18n.t("mobile.models.api_name_prompt")))
            Picker(i18n.t("mobile.models.api_format"), selection: binding("api")) {
                Text("OpenAI Chat Completions").tag("openai-completions")
                Text("OpenAI Responses").tag("openai-responses")
                Text("Anthropic Messages").tag("anthropic-messages")
            }
            TextField(i18n.t("mobile.models.api_base_url"), text: binding("baseUrl"), prompt: Text("https://api.example.com/v1"))
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField(selected["configured"].bool == true ? i18n.t("mobile.models.api_key_keep") : "API Key", text: binding("apiKey"))
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            modelOptions
            if let error { Text(error).foregroundStyle(.orange) }
            Button(busy ? i18n.t("common.saving") : i18n.t(selected.object != nil ? "common.save" : "mobile.models.save_api")) {
                var payload = fields
                payload["kind"] = .string("api")
                for key in ["usage", "identity", "configured", "active", "effectiveBudget", "thinkingLevels", "effectivePurposes", "availableModels", "vision"] { payload.removeValue(forKey: key) }
                for key in ["contextWindow", "maxTokens"] { payload[key] = fields[key] ?? .null }
                let level = fields["thinkingLevel"]?.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                payload["thinkingLevel"] = level.isEmpty ? .null : .string(level)
                save(.object(payload))
            }
            if let id = selected["id"].string {
                if selected["configured"].bool == true {
                    Button(i18n.t("models.test_connection"), action: test)
                }
                let isDefault = selected["active"].bool == true
                Button(i18n.t(isDefault ? "mobile.models.unset_default" : "mobile.models.set_default")) { setDefault(isDefault ? .null : .string(id)) }
                if !isDefault {
                    Button(i18n.t("protect.models.remove.trigger"), role: .destructive) { confirmRemove = true }
                        .confirmationDialog(i18n.t("protect.models.remove.title"), isPresented: $confirmRemove, titleVisibility: .visible) {
                            Button(i18n.t("protect.models.remove.confirm"), role: .destructive, action: remove)
                            Button(i18n.t("protect.models.remove.cancel"), role: .cancel) {}
                        } message: {
                            Text(i18n.t("protect.models.remove.body", ["name": selected["name"].stringValue.isEmpty ? id : selected["name"].stringValue]))
                        }
                }
            }
        }
        .disabled(busy)
        .onAppear {
            fields = entry.object ?? [:]
            fields["apiKey"] = .string("")
            if fields["provider"] == nil { fields["provider"] = .string("openai-compatible") }
            if fields["api"] == nil { fields["api"] = .string("openai-completions") }
        }
    }

    @ViewBuilder
    private var providerPresets: some View {
        Menu(i18n.t("mobile.models.provider_preset")) {
            ForEach(Array(presets.enumerated()), id: \.offset) { _, preset in
                Button(preset["id"].stringValue == "openai-compatible" ? i18n.t("common.custom") : preset["name"].stringValue) {
                    fields["provider"] = preset["id"]
                    fields["baseUrl"] = preset["baseUrl"]
                    fields["api"] = preset["api"]
                    if preset["id"].stringValue != "openai-compatible" {
                        fields["name"] = preset["name"]
                    }
                    if let firstModel = preset["models"].array?.first?["id"] {
                        fields["model"] = firstModel
                    }
                    choices = []
                }
            }
        }
    }

    @ViewBuilder
    private var modelOptions: some View {
        DisclosureGroup(i18n.t("mobile.models.more_api_settings")) {
            TextField(i18n.t("mobile.models.default_model_auto"), text: binding("model")).textInputAutocapitalization(.never).autocorrectionDisabled()
            if selected.object != nil {
                Button(i18n.t("mobile.models.fetch_catalog")) {
                    Task { do { choices = try await discover() } catch { self.error = error.localizedDescription } }
                }
            }
            if !modelChoices.isEmpty {
                Menu(i18n.t("mobile.models.choose_model")) {
                    ForEach(Array(modelChoices.enumerated()), id: \.offset) { _, choice in
                        Button(choice["name"].string ?? choice["id"].stringValue) { fields["model"] = choice["id"] }
                    }
                }
            }
            ModelThinkingField(label: i18n.t("mobile.models.thinking_strength"), defaultLabel: i18n.t("common.default"), suggestions: thinkingLevels, value: binding("thinkingLevel"))
            TextField(i18n.t("mobile.models.provider_id"), text: binding("provider")).textInputAutocapitalization(.never).autocorrectionDisabled()
            Toggle(i18n.t("mobile.models.allow_no_key"), isOn: Binding(get: { fields["allowNoKey"]?.bool == true }, set: { fields["allowNoKey"] = .bool($0) }))
            TextField(i18n.t("mobile.models.context_window"), text: binding("contextWindow"), prompt: Text(i18n.t("common.default"))).keyboardType(.numberPad)
            TextField(i18n.t("mobile.models.max_output_tokens"), text: binding("maxTokens"), prompt: Text(i18n.t("common.default"))).keyboardType(.numberPad)
            TextField(i18n.t("mobile.models.balance_path"), text: binding("balancePath")).textInputAutocapitalization(.never)
            TextField(i18n.t("mobile.models.balance_field"), text: binding("balanceField")).textInputAutocapitalization(.never)
            TextField(i18n.t("mobile.models.balance_currency"), text: binding("balanceCurrency"))
        }
    }
}

import SwiftUI

struct BotDetailsView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let botID: String
    var roomID: String? = nil
    @State private var current: SummonBot?
    @State private var name = ""
    @State private var publicDuty = ""
    @State private var instructions = ""
    @State private var avatar = SummonAvatar()
    @State private var avatarFields: Set<String> = []
    @State private var busy = false
    @State private var error: String?
    @State private var confirmingKick = false

    private var isLead: Bool { botID == SummonBot.summonLeadID }
    private var canEdit: Bool { store.protocolReady && current?.id == botID && current?.revision != nil && !busy }
    private var group: SummonRoom? {
        guard !isLead, let roomID, let room = store.room(id: roomID),
              room.isGroup, !room.isArchived, room.members.contains(botID) else { return nil }
        return room
    }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 16) {
                    BotAvatar(shape: avatar.shape, color: avatar.color, size: 80,
                              secondary: avatar.secondary, ink: avatar.ink, paper: avatar.paper,
                              motion: store.botMotion(for: botID), animated: true, identity: "edit:\(botID)")
                    TextField(i18n.t("common.name"), text: $name)
                }
                AvatarPicker(avatar: $avatar, showSummonPreset: isLead) { avatarFields.formUnion($0) }
                    .padding(.vertical, 8)
                Button(i18n.t("mobile.bot.reset_avatar")) {
                    avatar = .defaultAvatar(for: botID)
                    avatarFields = SummonAvatar.allFields
                }
            }.disabled(!canEdit)
            if !isLead {
                Section {
                    DisclosureGroup(i18n.t("mobile.bot.advanced")) {
                        TextField(i18n.t("mobile.bot.public_duty"), text: $publicDuty, axis: .vertical).lineLimit(2...6)
                        TextField(i18n.t("mobile.bot.instructions"), text: $instructions, axis: .vertical).lineLimit(4...12)
                    }
                }.disabled(!canEdit)
            }
            if let group {
                Section {
                    Button(i18n.t("protect.room.kick_bot.trigger"), role: .destructive) { confirmingKick = true }
                        .disabled(!canEdit || group.revision == nil)
                        .confirmationDialog(
                            i18n.t("protect.room.kick_bot.question", ["bot": current?.name ?? "Bot", "room": group.name]),
                            isPresented: $confirmingKick,
                            titleVisibility: .visible
                        ) {
                            Button(i18n.t("protect.room.kick_bot.confirm"), role: .destructive) {
                                run {
                                    try await store.kickBot(botID, from: group)
                                    dismiss()
                                }
                            }
                            Button(i18n.t("protect.room.kick_bot.cancel"), role: .cancel) {}
                        } message: {
                            Text(i18n.t("protect.room.kick_bot.body"))
                        }
                }
            }
            if let error { InlineError(message: error) }
        }
        .navigationTitle(i18n.t("mobile.bot.edit_title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(i18n.t("common.save")) { run { try await saveBot() } }
                    .disabled(!canEdit || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .task(id: store.protocolReady) {
            if current?.id != botID {
                populate(nil)
                confirmingKick = false
                busy = false
            }
            guard current == nil else { return }
            if let bot = store.bot(id: botID), bot.revision != nil && (isLead || bot.instructions != nil) {
                populate(bot)
            } else if store.protocolReady {
                do {
                    let bot = try await store.fetchBot(botID)
                    try Task.checkCancellation()
                    populate(bot)
                }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
        }
        .id(botID)
    }

    private func populate(_ bot: SummonBot?) {
        current = bot
        name = bot?.name ?? ""
        publicDuty = bot?.public_duty ?? ""
        instructions = bot?.instructions ?? ""
        avatar = bot?.resolvedAvatar ?? .defaultAvatar(for: botID)
        avatarFields.removeAll()
        error = nil
    }

    private func saveBot() async throws {
        guard let current, current.id == botID else { return }
        var changes: [String: SummonJSONValue] = [:]
        let nextName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if nextName != current.name { changes["name"] = .string(nextName) }
        if !isLead {
            if publicDuty != (current.public_duty ?? "") { changes["public_duty"] = .string(publicDuty) }
            if instructions != (current.instructions ?? "") { changes["instructions"] = .string(instructions) }
        }
        let newAvatar: SummonAvatar?
        if avatarFields.isEmpty {
            newAvatar = nil
        } else if isLead && avatarFields != SummonAvatar.allFields {
            newAvatar = avatar == current.resolvedAvatar ? nil : avatar
        } else {
            newAvatar = avatar
        }
        if !changes.isEmpty || newAvatar != nil {
            let saved = try await store.updateBot(current, changes: changes, avatar: newAvatar,
                                                  avatarFields: isLead ? SummonAvatar.allFields : avatarFields)
            guard self.current?.id == botID else { return }
            populate(saved)
        }
        dismiss()
    }

    private func run(_ operation: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = nil
        Task {
            defer { if current?.id == botID { busy = false } }
            do { try await operation() }
            catch { if !Task.isCancelled, current?.id == botID { self.error = error.localizedDescription } }
        }
    }
}

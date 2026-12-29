import SwiftUI

struct BotDetailsView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let botID: String
    var roomID: String? = nil
    @State private var current: SummonBot?
    @State private var name = ""
    @State private var publicDuty = ""
    @State private var instructions = ""
    @State private var avatar = SummonAvatar()
    @State private var busy = false
    @State private var error: String?
    @State private var confirmingKick = false

    private var isLead: Bool { botID == SummonBot.summonLeadID }
    private var canEdit: Bool { store.protocolReady && current?.revision != nil && !busy }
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
                    TextField("名称", text: $name)
                }
                AvatarPicker(avatar: $avatar, showSummonPreset: isLead).padding(.vertical, 8)
                Button("恢复默认样式") { avatar = .defaultAvatar(for: botID) }
            }.disabled(!canEdit)
            if !isLead {
                Section {
                    DisclosureGroup("高级") {
                        TextField("团队公开职责", text: $publicDuty, axis: .vertical).lineLimit(2...6)
                        TextField("行为指令", text: $instructions, axis: .vertical).lineLimit(4...12)
                    }
                }.disabled(!canEdit)
            }
            if let group {
                Section {
                    Button("踢出群聊", role: .destructive) { confirmingKick = true }
                        .disabled(!canEdit || group.revision == nil)
                        .confirmationDialog("将「\(current?.name ?? "Bot")」移出「\(group.name)」？",
                                            isPresented: $confirmingKick, titleVisibility: .visible) {
                            Button("踢出群聊", role: .destructive) {
                                run {
                                    try await store.kickBot(botID, from: group)
                                    dismiss()
                                }
                            }
                            Button("取消", role: .cancel) {}
                        } message: {
                            Text("其他群不受影响。以后 Summon 想邀请它回来，会先征求你的同意。")
                        }
                }
            }
            if let error { InlineError(message: error) }
        }
        .navigationTitle("编辑 Bot")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") { run { try await saveBot() } }
                    .disabled(!canEdit || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .task(id: store.protocolReady) {
            guard current == nil else { return }
            if let bot = store.bot(id: botID), bot.revision != nil && (isLead || bot.instructions != nil) {
                populate(bot)
            } else if store.protocolReady {
                do { populate(try await store.fetchBot(botID)) }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
        }
    }

    private func populate(_ bot: SummonBot) {
        current = bot
        name = bot.name
        publicDuty = bot.public_duty ?? ""
        instructions = bot.instructions ?? ""
        avatar = bot.resolvedAvatar
    }

    private func saveBot() async throws {
        guard let current else { return }
        var changes: [String: SummonJSONValue] = [:]
        let nextName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if nextName != current.name { changes["name"] = .string(nextName) }
        if !isLead {
            if publicDuty != (current.public_duty ?? "") { changes["public_duty"] = .string(publicDuty) }
            if instructions != (current.instructions ?? "") { changes["instructions"] = .string(instructions) }
        }
        let newAvatar = avatar == current.resolvedAvatar ? nil : avatar
        if !changes.isEmpty || newAvatar != nil {
            self.current = try await store.updateBot(current, changes: changes, avatar: newAvatar)
        }
        dismiss()
    }

    private func run(_ operation: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = nil
        Task {
            defer { busy = false }
            do { try await operation() }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
}

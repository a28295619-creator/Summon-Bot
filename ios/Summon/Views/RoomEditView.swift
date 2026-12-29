import SwiftUI

struct RoomEditView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let room: SummonRoom
    @State private var name = ""
    @State private var members: Set<String> = []
    @State private var initiativePolicy = "important_only"
    @State private var roomPresentation = "work"
    @State private var availableWorkspaces: [SummonJSONValue] = []
    @State private var attachedWorkspaceIDs: Set<String> = []
    @State private var workspacesLoaded = false
    @State private var busy = false
    @State private var error: String?

    private var selectableWorkspaces: [SummonJSONValue] {
        availableWorkspaces.filter { item in
            let id = item["id"].stringValue
            return !id.isEmpty && (item["write"].bool != false || attachedWorkspaceIDs.contains(id))
        }
    }

    @ViewBuilder
    private var workspaceSections: some View {
        if let rw = room.room_workspace {
            Section {
                Text(rw.path)
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            } header: {
                Text(i18n.t("mobile.details.default_ws_auto"))
            } footer: {
                Text(i18n.t("mobile.details.default_ws_desc"))
            }
        }
        if room.isGroup {
            Section {
                if !workspacesLoaded {
                    ProgressView()
                } else if selectableWorkspaces.isEmpty {
                    Text(i18n.t("mobile.details.no_host_workspaces"))
                        .summonFont(.caption)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(selectableWorkspaces, id: \.prettyPrinted) { item in
                        let wsID = item["id"].stringValue
                        let wsName = item["name"].stringValue.isEmpty ? wsID : item["name"].stringValue
                        let wsPath = item["path"].stringValue
                        Toggle(isOn: Binding(get: { attachedWorkspaceIDs.contains(wsID) }, set: {
                            if $0 { attachedWorkspaceIDs.insert(wsID) } else { attachedWorkspaceIDs.remove(wsID) }
                        })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(wsName)
                                if !wsPath.isEmpty {
                                    Text(wsPath)
                                        .summonFont(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            } header: {
                Text(i18n.t("mobile.details.attached_ws_multi"))
            } footer: {
                Text(i18n.t("mobile.details.attached_ws_desc"))
            }
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField(i18n.t("common.name"), text: $name)
                workspaceSections
                Section(i18n.t("mobile.details.initiative_section")) {
                    Picker(i18n.t("mobile.details.initiative_picker"), selection: $initiativePolicy) {
                        Text(i18n.t("mobile.details.initiative_important")).tag("important_only")
                        Text(i18n.t("mobile.details.initiative_ambient")).tag("ambient")
                        Text(i18n.t("mobile.details.initiative_off")).tag("off")
                    }
                }
                Section(i18n.t("mobile.details.presentation_section")) {
                    Picker(i18n.t("mobile.details.presentation_picker"), selection: $roomPresentation) {
                        Text(i18n.t("mobile.details.presentation_work")).tag("work")
                        Text(i18n.t("mobile.details.presentation_companion")).tag("companion")
                    }
                }
                Section(i18n.t("room.tab.members")) {
                    ForEach(store.bots.filter { $0.id != SummonBot.summonLeadID || !room.members.contains($0.id) }) { bot in
                        Toggle(isOn: Binding(get: { members.contains(bot.id) }, set: {
                            if $0 { members.insert(bot.id) } else { members.remove(bot.id) }
                        })) {
                            Label { Text(bot.name) } icon: { MemberAvatar(bot: bot, size: 30) }
                        }
                    }
                }
                if let error { InlineError(message: error) }
            }
            .navigationTitle(i18n.t("room.edit_session"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(i18n.t("common.save")) {
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                let orderedAttached: [String]? = room.isGroup && workspacesLoaded
                                    ? selectableWorkspaces.map { $0["id"].stringValue }.filter { attachedWorkspaceIDs.contains($0) }
                                    : nil
                                try await store.updateRoom(
                                    room,
                                    name: name,
                                    members: members.sorted(),
                                    initiativePolicy: initiativePolicy,
                                    roomPresentation: roomPresentation,
                                    attachedWorkspaceIDs: orderedAttached
                                )
                                dismiss()
                            }
                            catch { self.error = error.localizedDescription }
                        }
                    }.disabled(busy || !store.protocolReady)
                }
            }
            .onAppear {
                name = room.name
                members = Set(room.members)
                initiativePolicy = room.resolvedInitiativePolicy
                roomPresentation = room.resolvedRoomPresentation
                attachedWorkspaceIDs = Set((room.attached_workspaces ?? []).map(\.id))
            }
            .task(id: room.id) {
                guard room.isGroup else { workspacesLoaded = true; return }
                if let list = try? await store.list("/api/workspaces") {
                    availableWorkspaces = list
                }
                workspacesLoaded = true
            }
        }
    }
}

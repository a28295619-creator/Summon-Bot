import SwiftUI
import UIKit

struct CreateBotView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let onCreated: (SummonBot) -> Void
    @State private var name = ""
    @State private var avatar = SummonAvatar.creationPreview
    @State private var avatarFields: Set<String> = []
    @State private var busy = false
    @State private var errorMessage: String?

    private var canSubmit: Bool {
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return !busy && store.protocolReady && !title.isEmpty && title.utf16.count <= 100
    }

    private var buttonColor: Color {
        Color(summonHex: avatar.color)
    }

    private var buttonForeground: Color {
        guard canSubmit else { return Color(uiColor: .secondaryLabel) }
        let hex = avatar.color
        let rgb = UInt32(hex.dropFirst(), radix: 16) ?? 0
        func linear(_ channel: UInt32) -> Double {
            let value = Double(channel) / 255
            return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
        }
        let luminance = 0.2126 * linear((rgb >> 16) & 255)
            + 0.7152 * linear((rgb >> 8) & 255) + 0.0722 * linear(rgb & 255)
        return luminance > 0.179 ? .black : .white
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 28) {
                    GreetingAvatar(avatar: avatar)
                        .padding(.top, 28).padding(.bottom, 10)
                    TextField(i18n.t("mobile.bot.name_placeholder"), text: $name)
                        .summonFont(.title3, weight: .medium).multilineTextAlignment(.center)
                        .padding(18)
                        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 22))
                        .overlay { RoundedRectangle(cornerRadius: 22).stroke(SummonTheme.bubbleStroke, lineWidth: 0.8) }
                    if name.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > 100 {
                        InlineError(message: i18n.t("mobile.bot.name_too_long"))
                    }
                    AvatarPicker(avatar: $avatar, onPick: { avatarFields.formUnion($0) })
                    if !avatarFields.isEmpty {
                        Button(i18n.t("mobile.bot.reset_avatar")) {
                            avatar = .creationPreview
                            avatarFields.removeAll()
                        }.disabled(busy)
                    }
                    if let errorMessage { InlineError(message: errorMessage) }
                }.padding(24)
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    Task { await create() }
                } label: {
                    HStack(spacing: 10) {
                        if busy { ProgressView().tint(buttonForeground) }
                        Text(i18n.t("common.create")).summonFont(.headline)
                    }
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .foregroundStyle(buttonForeground)
                    .background(canSubmit ? buttonColor : Color(uiColor: .systemGray5), in: Capsule())
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(!canSubmit)
                .padding(.horizontal, 28).padding(.bottom, 12)
            }
            .navigationTitle(i18n.t("mobile.bot.create_title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.close"), systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly) }
            }
        }
    }

    private func create() async {
        guard canSubmit else { return }
        busy = true; errorMessage = nil
        defer { busy = false }
        do {
            let bot = try await store.createBot(name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                                                avatar: avatar, instructions: "", avatarFields: avatarFields)
            dismiss(); onCreated(bot)
        } catch { errorMessage = error.localizedDescription }
    }
}

struct AvatarPicker: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.summonI18n) private var i18n
    @Namespace private var selection
    @Binding var avatar: SummonAvatar
    var showSummonPreset = false
    var onPick: (Set<String>) -> Void = { _ in }
    @State private var custom = false
    var body: some View {
        VStack(spacing: 20) {
            if showSummonPreset {
                Button {
                    avatar = .summon
                    onPick(SummonAvatar.allFields)
                } label: {
                    HStack(spacing: 10) {
                        MemberAvatar(bot: nil, size: 34)
                        Text(i18n.t("mobile.bot.preset_summon_cloud")).summonFont(.subheadline)
                        Spacer()
                        if avatar == .summon { Image(systemName: "checkmark") }
                    }
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
                }
                .buttonStyle(SummonPressStyle(compact: true))
                .accessibilityAddTraits(avatar == .summon ? .isSelected : [])
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                ForEach(AvatarPalette.shapes(using: i18n), id: \.id) { shape in
                    Button {
                        avatar.shape = shape.id
                        onPick(["shape"])
                    } label: {
                        VStack(spacing:4) {
                            BotAvatar(shape:shape.id,color:avatar.color,size:43,secondary:avatar.secondary,ink:avatar.ink,paper:avatar.paper,animated:false)
                            Text(shape.label).summonFont(.caption2).lineLimit(1).minimumScaleFactor(0.8)
                        }.padding(5).background {
                            if PaperLibrary.role(avatar.shape) == shape.id {
                                RoundedRectangle(cornerRadius:12).stroke(Color.primary,lineWidth:2).matchedGeometryEffect(id:"shape",in:selection)
                            }
                        }
                    }.buttonStyle(SummonPressStyle(compact:true)).accessibilityLabel(shape.label)
                        .accessibilityAddTraits(PaperLibrary.role(avatar.shape) == shape.id ? .isSelected : [])
                }
            }
            LazyVGrid(columns:Array(repeating:GridItem(.flexible()),count:4),spacing:10) {
                ForEach(PaperLibrary.templates.indices, id: \.self) { index in
                    let template = PaperLibrary.templates[index]
                    let paletteLabel = PaperLibrary.localizedTemplateName(template, i18n: i18n)
                    Button {
                        avatar.color=template["color"]!;avatar.secondary=template["secondary"];avatar.ink=template["ink"];avatar.paper=template["paper"]
                        onPick(SummonAvatar.colorFields)
                    } label: {
                        VStack(spacing:4) {
                            HStack(spacing:0) { Color(summonHex:template["color"]!);Color(summonHex:template["secondary"]!) }.frame(height:26).clipShape(RoundedRectangle(cornerRadius:7))
                            Text(paletteLabel).font(.system(size:10)).lineLimit(1).minimumScaleFactor(0.8)
                        }.padding(3).overlay {
                            if avatar.color.uppercased() == template["color"] && avatar.secondary?.uppercased() == template["secondary"] {
                                RoundedRectangle(cornerRadius:9).stroke(Color.primary,lineWidth:2).matchedGeometryEffect(id:"palette",in:selection)
                            }
                        }
                    }.buttonStyle(SummonPressStyle(compact:true)).accessibilityLabel(paletteLabel)
                }
            }
            DisclosureGroup(i18n.t("avatar.style.custom_colors"),isExpanded:$custom) {
                ColorPicker(i18n.t("avatar.field.color"),selection:binding("color"),supportsOpacity:false)
                ColorPicker(i18n.t("avatar.field.secondary"),selection:binding("secondary"),supportsOpacity:false)
                ColorPicker(i18n.t("avatar.field.ink"),selection:binding("ink"),supportsOpacity:false)
                ColorPicker(i18n.t("avatar.field.paper"),selection:binding("paper"),supportsOpacity:false)
            }
        }
        .animation(reduceMotion ? nil : .spring(response:0.34,dampingFraction:0.8),value:avatar.shape)
        .animation(reduceMotion ? nil : .spring(response:0.34,dampingFraction:0.8),value:avatar.color)
    }
    private func binding(_ field:String) -> Binding<Color> {
        Binding(get:{
            let hex = field == "color" ? avatar.color : field == "secondary" ? avatar.secondary ?? "#E6DDC8" : field == "ink" ? avatar.ink ?? "#414A3C" : avatar.paper ?? "#FFFBF0"
            return Color(summonHex:hex)
        },set:{ value in
            var r:CGFloat=0,g:CGFloat=0,b:CGFloat=0,a:CGFloat=0
            UIColor(value).getRed(&r,green:&g,blue:&b,alpha:&a)
            let hex=String(format:"#%02X%02X%02X",Int(r*255),Int(g*255),Int(b*255))
            switch field {case "color":avatar.color=hex;case "secondary":avatar.secondary=hex;case "ink":avatar.ink=hex;default:avatar.paper=hex}
            onPick([field])
        })
    }
}

private struct NewGroupSuggestion: Identifiable {
    let id: String
    let titleKey: String
    let descKey: String
    let prompt: String
}

private let newGroupSuggestions: [NewGroupSuggestion] = [
    NewGroupSuggestion(
        id: "dev",
        titleKey: "mobile.new_group.tpl_dev_title",
        descKey: "mobile.new_group.tpl_dev_desc",
        prompt: "我想建一个软件与网页开发群，用来推进架构、代码和界面实现，先帮我配好团队并确认要绑定的项目目录。"
    ),
    NewGroupSuggestion(
        id: "schedule",
        titleKey: "mobile.new_group.tpl_schedule_title",
        descKey: "mobile.new_group.tpl_schedule_desc",
        prompt: "我想建一个个人日程与日常事务群，帮我整理待办、规划行程并长期记住我的习惯偏好。"
    ),
    NewGroupSuggestion(
        id: "ops",
        titleKey: "mobile.new_group.tpl_ops_title",
        descKey: "mobile.new_group.tpl_ops_desc",
        prompt: "我想建一个线上服务运维与排障群，负责查日志、处理故障并长期维护运维手册。"
    ),
    NewGroupSuggestion(
        id: "research",
        titleKey: "mobile.new_group.tpl_research_title",
        descKey: "mobile.new_group.tpl_research_desc",
        prompt: "我想建一个专题研究与方案写作群，用来收集资料、推演方案并长期维护专业文档。"
    ),
]

struct NewGroupDraftView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let onCreated: (SummonRoom) -> Void
    @State private var draftText = ""
    @State private var workspaces: [SummonJSONValue] = []
    @State private var selectedWorkspaceIDs: [String] = []
    @State private var busy = false
    @State private var errorMessage: String?
    @FocusState private var inputFocused: Bool

    private var eggBot: SummonBot? {
        store.bots.first { $0.id == "bot-lead-room-default-bot-maintenance" && !$0.isPaused }
            ?? store.bots.first { $0.role_id == "group-lead" && !$0.isPaused }
            ?? store.bots.first { $0.role_id == "eggbot" && !$0.isPaused }
            ?? store.bots.first { $0.id == "bot-lead-room-default-bot-maintenance" || $0.role_id == "group-lead" || $0.role_id == "eggbot" }
    }

    private var eggAvatar: SummonAvatar {
        eggBot?.resolvedAvatar ?? SummonAvatar.defaultAvatar(for: "bot-lead-room-default-bot-maintenance")
    }

    private var writableWorkspaces: [SummonJSONValue] {
        workspaces.filter { $0["write"].bool != false && !$0["id"].stringValue.isEmpty }
    }

    private var selectedWorkspaceLabel: String {
        let names = selectedWorkspaceIDs.compactMap { id in
            writableWorkspaces.first { $0["id"].stringValue == id }?["name"].string
        }
        if names.isEmpty { return i18n.t("mobile.new_group.ws_optional") }
        if names.count == 1 { return i18n.t("mobile.new_group.ws_single", ["name": names[0]]) }
        return i18n.t("mobile.new_group.ws_multi", ["name": names[0], "count": names.count])
    }

    private var canSend: Bool {
        !busy && store.protocolReady && !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                GreetingAvatar(avatar: eggAvatar)
                    .scaleEffect(0.84)
                    .frame(height: 124)
                    .padding(.top, 20)

                VStack(spacing: 8) {
                    Text(i18n.t("mobile.role.coordinator", ["name": eggBot?.name ?? "Summon"]))
                        .summonFont(.caption, weight: .semibold)
                        .foregroundStyle(Color(summonHex: eggAvatar.color))
                    Text(i18n.t(busy ? "mobile.new_group.heading_busy" : "mobile.new_group.heading_idle"))
                        .summonFont(.title3, weight: .bold)
                        .foregroundStyle(.primary)
                        .multilineTextAlignment(.center)
                    Text(i18n.t(busy ? "mobile.new_group.desc_busy" : "mobile.new_group.desc_idle"))
                        .summonFont(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 18)
                .frame(maxWidth: .infinity)
                .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 22))
                .overlay { RoundedRectangle(cornerRadius: 22).stroke(SummonTheme.bubbleStroke, lineWidth: 0.8) }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 156), spacing: 10)], spacing: 10) {
                    ForEach(newGroupSuggestions) { item in
                        Button {
                            Task { await startGroup(text: item.prompt) }
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(i18n.t(item.titleKey))
                                    .summonFont(.subheadline, weight: .semibold)
                                    .foregroundStyle(.primary)
                                Text(i18n.t(item.descKey))
                                    .summonFont(.caption)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.leading)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                            .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
                        }
                        .buttonStyle(SummonPressStyle(compact: true))
                        .disabled(busy || !store.protocolReady)
                    }
                }

                if let errorMessage {
                    InlineError(message: errorMessage)
                }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 24)
        }
        .background(SummonTheme.background)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if !writableWorkspaces.isEmpty {
                    HStack(spacing: 6) {
                        Menu {
                            ForEach(writableWorkspaces, id: \.prettyPrinted) { item in
                                let wsID = item["id"].stringValue
                                let wsName = item["name"].stringValue.isEmpty ? wsID : item["name"].stringValue
                                let isPicked = selectedWorkspaceIDs.contains(wsID)
                                Button {
                                    if let idx = selectedWorkspaceIDs.firstIndex(of: wsID) {
                                        selectedWorkspaceIDs.remove(at: idx)
                                    } else {
                                        selectedWorkspaceIDs.append(wsID)
                                    }
                                } label: {
                                    Label(wsName, systemImage: isPicked ? "checkmark" : "folder")
                                }
                            }
                            if !selectedWorkspaceIDs.isEmpty {
                                Divider()
                                Button(i18n.t("mobile.new_group.ws_clear"), role: .destructive) { selectedWorkspaceIDs.removeAll() }
                            }
                        } label: {
                            Label(selectedWorkspaceLabel, systemImage: "folder")
                                .summonFont(.caption, weight: .medium)
                                .foregroundStyle(selectedWorkspaceIDs.isEmpty ? .secondary : .primary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(SummonTheme.surface, in: Capsule())
                                .overlay { Capsule().stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
                        }
                        .disabled(busy)
                        Spacer()
                    }
                }

                HStack(alignment: .bottom, spacing: 10) {
                    TextField(i18n.t("mobile.new_group.input_placeholder"), text: $draftText, axis: .vertical)
                        .lineLimit(1...5)
                        .focused($inputFocused)
                        .disabled(busy)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 22))
                        .overlay { RoundedRectangle(cornerRadius: 22).stroke(SummonTheme.bubbleStroke, lineWidth: 0.8) }
                        .onSubmit {
                            if canSend { Task { await startGroup(text: draftText) } }
                        }

                    Button {
                        Task { await startGroup(text: draftText) }
                    } label: {
                        Group {
                            if busy { ProgressView().tint(.white) }
                            else { Image(systemName: "arrow.up").font(.system(size: 16, weight: .bold)) }
                        }
                        .foregroundStyle(.white)
                        .frame(width: 40, height: 40)
                        .background(canSend ? Color.accentColor : Color(uiColor: .systemGray4), in: Circle())
                    }
                    .buttonStyle(SummonPressStyle(compact: true))
                    .disabled(!canSend)
                    .accessibilityLabel(i18n.t("mobile.new_group.create_and_send"))
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 12)
            .background(SummonTheme.background.opacity(0.96))
        }
        .navigationTitle(i18n.t("room.new_group"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if let list = try? await store.list("/api/workspaces") {
                workspaces = list
            }
        }
    }

    private func startGroup(text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !busy, store.protocolReady else { return }
        busy = true
        errorMessage = nil
        inputFocused = false
        defer { busy = false }
        do {
            let room = try await store.createConversationalGroup(
                text: trimmed,
                attachedWorkspaceIDs: selectedWorkspaceIDs
            )
            draftText = ""
            selectedWorkspaceIDs.removeAll()
            onCreated(room)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

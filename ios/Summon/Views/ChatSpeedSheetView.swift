import SwiftUI

struct ChatSpeedSheetView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let roomID: String

    private var speed: SummonRoomSpeed? {
        store.effectiveRoomSpeed(for: roomID, includeOptimistic: true)
    }
    private var ready: Bool { speed?.hasTargets == true }
    private var loading: Bool { store.speedLoadingRooms.contains(roomID) }
    private var errorText: String? { store.speedErrors[roomID] }
    private var chat: SummonSpeedTarget? { speed?.targets?.chat }
    private var engines: [SummonSpeedTarget] { speed?.targets?.engines ?? [] }

    var body: some View {
        let chatSupported = ready && (chat?.isSupported == true)
        let chatOn = chatSupported && (chat?.isEnabled == true)
        let chatSub: String? = {
            if !ready && loading { return "正在读取…" }
            if !chatSupported {
                let r = chat?.reason?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return r.isEmpty ? "当前模型不支持加速" : r
            }
            if !chatOn, chat?.isPaused == true, let r = chat?.reason, !r.isEmpty {
                return r
            }
            let m = chat?.model_id?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return m.isEmpty ? nil : m
        }()

        VStack(spacing: 0) {
            HStack {
                Text("加速设置")
                    .summonFont(.headline, weight: .semibold)
                Spacer()
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .frame(width: 28, height: 28)
                        .background(SummonTheme.surface, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("关闭")
            }
            .padding(.horizontal, 20)
            .padding(.top, 18)
            .padding(.bottom, 12)

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(alignment: .leading, spacing: 0) {
                        switchRow(
                            title: "聊天",
                            subtitle: chatSub,
                            paidBadge: chatSupported && (chat?.requiresExplicitCostAuth == true),
                            isOn: chatOn,
                            enabled: chatSupported
                        ) {
                            store.toggleRoomSpeedTarget(roomID: roomID, targetKind: "chat")
                        }

                        Divider()
                            .overlay(SummonTheme.hairline)
                            .padding(.horizontal, 14)

                        if !ready && loading {
                            switchRow(
                                title: "工作引擎",
                                subtitle: "正在读取…",
                                paidBadge: false,
                                isOn: false,
                                enabled: false,
                                onToggle: {}
                            )
                        } else if !engines.isEmpty {
                            Text("工作引擎")
                                .summonFont(.caption, weight: .semibold)
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 16)
                                .padding(.top, 10)
                                .padding(.bottom, 2)

                            ForEach(Array(engines.enumerated()), id: \.element.id) { index, eng in
                                let supported = eng.isSupported
                                let isOn = supported && eng.isEnabled
                                let sub: String? = {
                                    if !supported {
                                        let r = eng.reason?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                                        return r.isEmpty ? "当前不支持加速" : r
                                    }
                                    if !isOn, eng.isPaused, let r = eng.reason, !r.isEmpty {
                                        return r
                                    }
                                    let m = eng.model_id?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                                    return m.isEmpty ? nil : m
                                }()
                                switchRow(
                                    title: (eng.name?.isEmpty == false ? eng.name : eng.engine_id) ?? "工作引擎",
                                    subtitle: sub,
                                    paidBadge: supported && eng.requiresExplicitCostAuth,
                                    isOn: isOn,
                                    enabled: supported
                                ) {
                                    store.toggleRoomSpeedTarget(
                                        roomID: roomID,
                                        targetKind: "engine",
                                        engineID: eng.engine_id
                                    )
                                }
                                if index < engines.count - 1 {
                                    Divider()
                                        .overlay(SummonTheme.hairline)
                                        .padding(.horizontal, 16)
                                }
                            }
                        } else {
                            switchRow(
                                title: "工作引擎",
                                subtitle: "暂无可设置加速的工作引擎",
                                paidBadge: false,
                                isOn: false,
                                enabled: false,
                                onToggle: {}
                            )
                        }
                    }
                    .padding(.vertical, 4)
                    .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
                    .overlay {
                        RoundedRectangle(cornerRadius: 16)
                            .strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.7)
                    }

                    if let errorText, !errorText.isEmpty {
                        Text(errorText)
                            .summonFont(.footnote)
                            .foregroundStyle(SummonTheme.warn)
                            .padding(.horizontal, 4)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 20)
            }
        }
        .background(SummonTheme.background)
        .presentationDetents([.height(272), .medium])
        .presentationDragIndicator(.visible)
        .task(id: roomID) {
            await store.loadRoomSpeed(roomID, silent: true)
        }
    }

    @ViewBuilder
    private func switchRow(
        title: String,
        subtitle: String?,
        paidBadge: Bool,
        isOn: Bool,
        enabled: Bool,
        onToggle: @escaping () -> Void
    ) -> some View {
        Toggle(isOn: Binding(
            get: { isOn },
            set: { _ in if enabled { onToggle() } }
        )) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(title)
                        .summonFont(.body, weight: .semibold)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if paidBadge {
                        Text("另行计费")
                            .summonFont(.caption2, weight: .semibold)
                            .foregroundStyle(SummonTheme.warn)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(SummonTheme.warn.opacity(0.16), in: Capsule())
                    }
                }
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .summonFont(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
        .tint(SummonTheme.warn)
        .disabled(!enabled)
        .opacity(enabled ? 1.0 : 0.48)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }
}

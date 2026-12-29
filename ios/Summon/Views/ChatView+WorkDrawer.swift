import SwiftUI

extension ChatView {
    var workPanelDrawer: some View {
        let data = ChatWorkProjection(
            store: store, roomTasks: chatData.roomTasks, roomWorkState: roomWorkState,
            roomExecutions: { self.chatData.roomExecutions }, activeBotItems: { self.chatData.activeBotItems }
        ).buildWorkDrawerData()
        return ChatWorkDrawer(
            store: store, roomID: roomID, reduceMotion: reduceMotion, data: data,
            localError: $localError, expandedDoneStageTaskIDs: $expandedDoneStageTaskIDs,
            confirmStopRoom: $confirmStopRoom,
            onStop: { task in
                confirmStopTask = task
                showStopTaskConfirm = true
            },
            onPrompt: { prompt in
                let targetID = chatData.visibleMessages.first(where: { $0.id == prompt.message_id })?.stableListID ?? prompt.message_id
                executionsExpanded = false
                quoteScrollID = targetID
            }
        )
    }
}

// Ask for the natural height at the actual width. Only placement constrains
// ViewThatFits, so a shorter list can shrink again after scrolling.
private struct WorkDrawerListLayout: Layout {
    let maxHeight: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let list = subviews.first else { return .zero }
        var size = list.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        if let width = proposal.width, width.isFinite { size.width = width }
        size.height = min(size.height, maxHeight, proposal.height ?? maxHeight)
        return size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(bounds.size))
    }
}

// Keep the drawer's layout out of the composer's type, even while it is collapsed.
private struct ChatWorkDrawer: View {
    @Environment(\.summonI18n) private var i18n
    let store: SummonStore
    let roomID: String
    let reduceMotion: Bool
    let data: WorkDrawerData
    @Binding var localError: String?
    @Binding var expandedDoneStageTaskIDs: Set<String>
    @Binding var confirmStopRoom: Bool
    let onStop: (SummonRoomTask) -> Void
    let onPrompt: (SummonOpenPrompt) -> Void

    private static func formatCompactNextDue(_ ms: Double?, i18n: SummonI18n = .active) -> String {
        guard let ms, ms > 0 else { return "" }
        let diffSec = max(0, (ms - Date().timeIntervalSince1970 * 1000) / 1000)
        if diffSec < 60 { return i18n.t("time.soon") }
        let min = Int((diffSec / 60).rounded())
        if min < 60 { return i18n.t("time.in_minutes", ["count": "\(min)"]) }
        let h = min / 60
        let rem = min % 60
        return rem > 0
            ? i18n.t("time.in_hours_minutes", ["hours": "\(h)", "minutes": "\(rem)"])
            : i18n.t("time.in_hours", ["count": "\(h)"])
    }

    private static func formatGoalProgress(_ task: SummonRoomTask, i18n: SummonI18n = .active) -> String {
        if let total = task.gate?.total, total > 0 {
            return "\(min(total, task.gate?.current ?? 0))/\(total)"
        }
        if task.steps.count > 1 {
            if task.status == "completed" {
                let doneOnly = task.steps.filter { $0.status == "done" }.count
                let skippedOnly = task.steps.filter { $0.status == "skipped" }.count
                if doneOnly == task.steps.count {
                    return i18n.t("mobile.work.stages_all_done", ["done": "\(task.steps.count)", "total": "\(task.steps.count)"])
                }
                return skippedOnly > 0
                    ? i18n.t("mobile.work.closed_with_skipped", ["done": "\(doneOnly)", "total": "\(task.steps.count)", "skipped": "\(skippedOnly)"])
                    : i18n.t("mobile.work.closed_progress", ["done": "\(doneOnly)", "total": "\(task.steps.count)"])
            }
            let activeIdx = task.progress?.current_step_index ?? min(task.steps.count, task.doneCount + 1)
            return i18n.t("work.stage_progress", ["current": "\(activeIdx)", "total": "\(task.steps.count)"])
        }
        if let total = task.progress?.total, total > 1 {
            if task.status == "completed" {
                let done = task.progress?.done ?? total
                return done >= total
                    ? i18n.t("mobile.work.stages_all_done", ["done": "\(total)", "total": "\(total)"])
                    : i18n.t("mobile.work.closed_progress", ["done": "\(done)", "total": "\(total)"])
            }
            let activeIdx = task.progress?.current_step_index ?? min(total, (task.progress?.done ?? 0) + 1)
            return i18n.t("work.stage_progress", ["current": "\(activeIdx)", "total": "\(total)"])
        }
        return ""
    }

    var body: some View {
        let hasRows = !data.goals.isEmpty || !data.looseExecs.isEmpty || !data.fallbackLive.isEmpty || !data.wakeups.isEmpty
        if hasRows || !data.openPrompts.isEmpty {
            let multiGoal = data.goals.count > 1
            let hasMoreThanOne = multiGoal || (data.goals.count + data.looseExecs.count) > 1 || !data.wakeups.isEmpty
            let singleGoal = data.goals.count == 1 ? data.goals[0].task : nil
            let singleGoalIdle = singleGoal.map { $0.status == "waiting" && !$0.isGateLocked && data.goals[0].matchedCount == 0 } ?? false

            VStack(alignment: .leading, spacing: 8) {
                if let prompt = data.openPrompts.first {
                    workPromptButton(prompt)
                }

                if hasRows {
                    let drawerBody = VStack(alignment: .leading, spacing: 8) {
                        workGoalSections(data, multiGoal: multiGoal, singleGoal: singleGoal,
                                         singleGoalIdle: singleGoalIdle, hasMoreThanOne: hasMoreThanOne)
                        otherExecutions(data, hasMoreThanOne: hasMoreThanOne)
                        scheduledWakeups(data.wakeups)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)

                    WorkDrawerListLayout(maxHeight: 280) {
                        ViewThatFits(in: .vertical) {
                            drawerBody
                            ScrollView(.vertical) { drawerBody }
                                .scrollBounceBehavior(.basedOnSize)
                        }
                    }
                }
                workTaskActions(data)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            .padding(.horizontal, 14)
            .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 8)))
        }
    }

    @ViewBuilder
    private func workPromptButton(_ prompt: SummonOpenPrompt) -> some View {
        let reinvite = prompt.reinviteName.map { SummonReinviteLabels(name: $0, i18n: i18n) }
        let banner = reinvite.map { "\($0.title) · \($0.question)" } ?? {
            let label = [prompt.title, prompt.preview].compactMap { $0 }.first { !$0.isEmpty }
                ?? i18n.t("mobile.work.tap_to_view")
            return i18n.t("mobile.work.confirm_banner", ["label": label])
        }()
        Button {
            onPrompt(prompt)
        } label: {
            HStack(spacing: 6) {
                WorkStatusDot(isWarn: true, isLive: false, reduceMotion: reduceMotion)
                Text(verbatim: banner)
                    .summonFont(.caption, weight: .medium)
                    .foregroundStyle(SummonTheme.warn)
                    .lineLimit(reinvite == nil ? 1 : 2)
                Spacer(minLength: 4)
                Text(reinvite == nil ? i18n.t("mobile.work.view_arrow") : "›")
                    .summonFont(.caption2, weight: .medium)
                    .foregroundStyle(SummonTheme.warn.opacity(0.85))
                    .accessibilityHidden(reinvite != nil)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(SummonTheme.warn.opacity(0.1), in: RoundedRectangle(cornerRadius: 10))
            .overlay {
                RoundedRectangle(cornerRadius: 10).stroke(SummonTheme.warn.opacity(0.28), lineWidth: 0.7)
            }
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func workGoalSections(_ data: WorkDrawerData, multiGoal: Bool, singleGoal: SummonRoomTask?,
                                  singleGoalIdle: Bool, hasMoreThanOne: Bool) -> some View {
        ForEach(Array(data.goals.enumerated()), id: \.element.id) { idx, model in
            if idx > 0 { Divider().opacity(0.5) }
            workGoalSectionView(
                model,
                isMultiGoal: multiGoal,
                showTopMenu: idx == 0,
                singleGoal: singleGoal,
                singleGoalIdle: singleGoalIdle,
                hasMoreThanOne: hasMoreThanOne,
                isGateLocked: data.lockedTask != nil
            )
        }
    }

    @ViewBuilder
    private func otherExecutions(_ data: WorkDrawerData, hasMoreThanOne: Bool) -> some View {
        if !data.looseExecs.isEmpty {
            if !data.goals.isEmpty { Divider().opacity(0.5) }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(data.goals.isEmpty ? i18n.t("mobile.work.running_header") : i18n.t("mobile.work.other_processes"))
                        .summonFont(.caption, weight: .semibold)
                        .foregroundStyle(.secondary)
                    Spacer(minLength: 4)
                    if data.goals.isEmpty {
                        workOverflowMenu(
                            singleGoal: nil,
                            singleGoalIdle: false,
                            hasMoreThanOne: hasMoreThanOne,
                            isGateLocked: data.lockedTask != nil
                        )
                    }
                }
                ForEach(data.looseExecs) { ex in
                    WorkLiveExecRow(exec: ex, indented: false, reduceMotion: reduceMotion)
                }
            }
        }

        if !data.fallbackLive.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(data.fallbackLive.enumerated()), id: \.element.rowID) { idx, item in
                    HStack(spacing: 6) {
                        WorkStatusDot(isWarn: item.waiting, isLive: !item.waiting, reduceMotion: reduceMotion)
                        WorkStatusText(name: item.name, detail: item.status)
                            .summonFont(.caption)
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 4)
                        if idx == 0 && data.goals.isEmpty && data.looseExecs.isEmpty {
                            workOverflowMenu(
                                singleGoal: nil,
                                singleGoalIdle: false,
                                hasMoreThanOne: hasMoreThanOne,
                                isGateLocked: false
                            )
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    @ViewBuilder
    private func scheduledWakeups(_ wakeups: [SummonRoomWorkWakeup]) -> some View {
        if !wakeups.isEmpty {
            Divider()
            VStack(alignment: .leading, spacing: 6) {
                ForEach(wakeups) { w in
                    let botName = (w.bot_name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    let fallbackLabel = botName.isEmpty
                        ? i18n.t("mobile.work.scheduled_reminder_plain")
                        : i18n.t("mobile.work.scheduled_reminder", ["name": botName])
                    let label = (w.note?.isEmpty == false ? w.note! : fallbackLabel)
                    let due = Self.formatCompactNextDue(w.next_due, i18n: i18n)
                    HStack(spacing: 8) {
                        Text(due.isEmpty ? "⏰ \(label)" : "⏰ \(label) · \(due)")
                            .summonFont(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                        Spacer(minLength: 4)
                        Button(i18n.t("common.close")) {
                            Task {
                                do { try await store.pauseRoomWakeup(roomID, wakeup: w); localError = nil }
                                catch { localError = error.localizedDescription }
                            }
                        }
                        .summonFont(.caption2, weight: .medium)
                        .foregroundStyle(.secondary)
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func workTaskActions(_ data: WorkDrawerData) -> some View {
        if let locked = data.lockedTask {
            Button {
                Task {
                    do {
                        try await store.approveRoomGate(
                            roomID,
                            taskID: locked.id,
                            gateID: locked.gate?.gate_id,
                            goalRevision: locked.goal_revision,
                            revision: locked.revision,
                            stageID: locked.gate?.stage_id
                        )
                        localError = nil
                    }
                    catch { localError = error.localizedDescription }
                }
            } label: {
                Text(i18n.t("work.continue_next_stage"))
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .background(SummonTheme.ok, in: RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
        } else if let stalled = data.stalledTask {
            Button {
                Task {
                    do {
                        try await store.resumeRoomTask(
                            roomID,
                            taskID: stalled.id,
                            goalRevision: stalled.goal_revision,
                            revision: stalled.revision
                        )
                        localError = nil
                    }
                    catch { localError = error.localizedDescription }
                }
            } label: {
                Text(i18n.t("mobile.work.continue_short"))
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .background(SummonTheme.ok, in: RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private func workOverflowMenu(singleGoal: SummonRoomTask?, singleGoalIdle: Bool, hasMoreThanOne: Bool, isGateLocked: Bool) -> some View {
        Menu {
            if let singleGoal, singleGoalIdle || hasMoreThanOne {
                Button(
                    singleGoalIdle
                        ? (hasMoreThanOne ? i18n.t("mobile.protect.task_stop.close_item") : i18n.t("mobile.protect.task_stop.close_task"))
                        : i18n.t("mobile.protect.task_stop.cancel_current"),
                    role: .destructive
                ) {
                    onStop(singleGoal)
                }
            }
            Button(
                isGateLocked
                    ? i18n.t("protect.room.stop.trigger_end")
                    : (singleGoalIdle
                        ? (hasMoreThanOne ? i18n.t("protect.room.stop.trigger_all") : i18n.t("mobile.protect.task_stop.stop_room_short"))
                        : (hasMoreThanOne ? i18n.t("protect.room.stop.trigger_all") : i18n.t("protect.room.stop.trigger"))),
                role: .destructive
            ) {
                confirmStopRoom = true
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.secondary)
                .frame(width: 26, height: 24)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(i18n.t("common.more_actions"))
    }

    @ViewBuilder
    private func workGoalSectionView(
        _ model: WorkGoalModel,
        isMultiGoal: Bool,
        showTopMenu: Bool,
        singleGoal: SummonRoomTask?,
        singleGoalIdle: Bool,
        hasMoreThanOne: Bool,
        isGateLocked: Bool
    ) -> some View {
        let task = model.task
        let livenessState = task.liveness?.state ?? (!model.displayExecs.isEmpty ? "working" : (task.status == "waiting" ? "waiting" : "idle"))
        let isGoalLive = livenessState == "working" && !task.isGateLocked && task.status != "completed"
        let isGoalWarn = task.status != "completed" && !isGoalLive
        let progText = Self.formatGoalProgress(task, i18n: i18n)
        let isIdleWaiting = task.status == "waiting" && !task.isGateLocked && model.matchedCount == 0

        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                WorkStatusDot(isWarn: isGoalWarn, isLive: isGoalLive, reduceMotion: reduceMotion)
                Text(task.title)
                    .summonFont(.footnote, weight: .semibold)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                if !progText.isEmpty {
                    Text(progText)
                        .summonFont(.caption2, weight: .medium)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                Spacer(minLength: 4)
                if isMultiGoal {
                    Button(isIdleWaiting ? i18n.t("mobile.protect.task_stop.close_short") : i18n.t("mobile.protect.task_stop.cancel_short")) {
                        onStop(task)
                    }
                    .summonFont(.caption2, weight: .medium)
                    .foregroundStyle(.secondary)
                    .buttonStyle(.plain)
                }
                if showTopMenu {
                    workOverflowMenu(
                        singleGoal: singleGoal,
                        singleGoalIdle: singleGoalIdle,
                        hasMoreThanOne: hasMoreThanOne,
                        isGateLocked: isGateLocked
                    )
                }
            }

            WorkGoalDetails(
                store: store, model: model, isGoalWarn: isGoalWarn, livenessState: livenessState,
                reduceMotion: reduceMotion, expandedDoneStageTaskIDs: $expandedDoneStageTaskIDs
            )
        }
        .padding(.vertical, 3)
    }
}

private struct WorkLiveExecRow: View {
    let exec: WorkLiveExecItem
    let indented: Bool
    let reduceMotion: Bool

    var body: some View {
        HStack(spacing: 6) {
            WorkStatusDot(isWarn: exec.isWarn, isLive: exec.isLive, reduceMotion: reduceMotion)
            WorkStatusText(name: exec.actorName, detail: exec.summaryText)
                .summonFont(.caption)
                .foregroundStyle(exec.isWarn ? SummonTheme.warn : .secondary)
            Spacer(minLength: 4)
            if exec.isLive, let startedAt = exec.startedAtMs, startedAt > 0 {
                WorkElapsedClockText(startedAtMs: startedAt)
                    .fixedSize()
            }
        }
        .padding(.vertical, 3)
        .padding(.leading, indented ? 12 : 2)
    }
}

private struct WorkGoalDetails: View {
    @Environment(\.summonI18n) private var i18n
    let store: SummonStore
    let model: WorkGoalModel
    let isGoalWarn: Bool
    let livenessState: String
    let reduceMotion: Bool
    @Binding var expandedDoneStageTaskIDs: Set<String>

    var body: some View {
        let task = model.task
        let completed = task.status == "completed"
        let showStages = completed ? task.steps.contains { $0.status != "done" } : task.steps.count > 1
        if completed {
            Text(showStages ? i18n.t("mobile.work.closed_preserve_note") : i18n.t("mobile.work.completed_check"))
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.ok)
                .padding(.leading, 13)
        }
        if showStages {
            workStages
        } else if !completed {
            workActiveStageInnerView(task: task, displayExecs: model.displayExecs, livenessState: livenessState)
                .padding(.leading, 12)
        }
    }

    @ViewBuilder
    private var workStages: some View {
        let task = model.task
        let steps = task.steps
        let doneStages = steps.filter { $0.status == "done" }
        let skippedStages = steps.filter { $0.status == "skipped" }
        let inProgressStages = steps.filter { $0.status == "in_progress" }
        let blockedOrWaitingStages = steps.filter { $0.status == "waiting" || $0.status == "blocked" }
        let activeStages = inProgressStages + blockedOrWaitingStages
        let pendingStages = steps.filter { $0.status == "pending" }
        let doneExpanded = expandedDoneStageTaskIDs.contains(task.id)

        VStack(alignment: .leading, spacing: 5) {
            if !activeStages.isEmpty {
                currentStages(activeStages)
            } else {
                workActiveStageInnerView(task: task, displayExecs: model.displayExecs, livenessState: livenessState)
            }

            if !pendingStages.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(pendingStages) { st in
                        HStack(spacing: 5) {
                            Text("○")
                                .foregroundStyle(.tertiary)
                            Text(st.title)
                                .foregroundStyle(Color.secondary.opacity(0.85))
                                .lineLimit(1)
                            if let hint = st.gate_hint, !hint.isEmpty {
                                Text(hint)
                                    .summonFont(.caption2)
                                    .foregroundStyle(SummonTheme.warn)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background(SummonTheme.warn.opacity(0.12), in: Capsule())
                            }
                        }
                        .summonFont(.caption)
                    }
                }
                .padding(.top, 1)
            }

            if !skippedStages.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(skippedStages) { st in
                        HStack(spacing: 5) {
                            Text("⊘")
                                .foregroundStyle(.tertiary)
                            Text(i18n.t("mobile.work.stage_skipped", ["title": st.title]))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        .summonFont(.caption)
                    }
                }
                .padding(.top, 1)
            }

            completedStages(doneStages, for: task.id, expanded: doneExpanded)
        }
        .padding(.leading, 12)
    }

    @ViewBuilder
    private func completedStages(_ doneStages: [SummonTaskStep], for taskID: String, expanded doneExpanded: Bool) -> some View {
        if !doneStages.isEmpty {
            if doneStages.count == 1 && !doneExpanded {
                HStack(spacing: 5) {
                    Text("✓").foregroundStyle(SummonTheme.ok)
                    Text(doneStages[0].title).foregroundStyle(.secondary).lineLimit(1)
                }
                .summonFont(.caption)
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Button {
                        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.16)) {
                            if doneExpanded { expandedDoneStageTaskIDs.remove(taskID) }
                            else { expandedDoneStageTaskIDs.insert(taskID) }
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Text("✓").foregroundStyle(SummonTheme.ok)
                            Text(i18n.t("work.done_stages", ["count": "\(doneStages.count)"]))
                                .foregroundStyle(.secondary)
                            Text(doneExpanded ? "▾" : "▸")
                                .foregroundStyle(.tertiary)
                            Spacer(minLength: 4)
                        }
                        .summonFont(.caption)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if doneExpanded {
                        VStack(alignment: .leading, spacing: 3) {
                            ForEach(doneStages) { st in
                                HStack(spacing: 5) {
                                    Text("✓").foregroundStyle(SummonTheme.ok.opacity(0.85))
                                    Text(st.title).foregroundStyle(.secondary).lineLimit(1)
                                }
                                .summonFont(.caption2)
                            }
                        }
                        .padding(.leading, 12)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func currentStages(_ activeStages: [SummonTaskStep]) -> some View {
        let hasAnyWarn = isGoalWarn || activeStages.contains { $0.status == "waiting" || $0.status == "blocked" }
        VStack(alignment: .leading, spacing: 4) {
            ForEach(activeStages) { stage in
                let ownerLabel: String = {
                    guard let oid = stage.owner, !oid.isEmpty, oid != "user" else { return "" }
                    return store.name(for: oid)
                }()
                let stageWarn = stage.status != "in_progress" || isGoalWarn
                HStack(spacing: 6) {
                    Text("●")
                        .font(.system(size: 8))
                        .foregroundStyle(stageWarn ? SummonTheme.warn : SummonTheme.ok)
                    Text(stage.title)
                        .summonFont(.caption, weight: .semibold)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if !ownerLabel.isEmpty {
                        Text(ownerLabel)
                            .summonFont(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if let hint = stage.gate_hint, !hint.isEmpty {
                        Text(hint)
                            .summonFont(.caption2)
                            .foregroundStyle(SummonTheme.warn)
                            .padding(.horizontal, 5)
                            .padding(.vertical, 1)
                            .background(SummonTheme.warn.opacity(0.12), in: Capsule())
                    }
                }
            }
            workActiveStageInnerView(task: model.task, displayExecs: model.displayExecs, livenessState: livenessState)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 7)
        .background(SummonTheme.background.opacity(0.55), in: RoundedRectangle(cornerRadius: 10))
        .overlay {
            RoundedRectangle(cornerRadius: 10)
                .stroke(hasAnyWarn ? SummonTheme.warn.opacity(0.32) : SummonTheme.bubbleStroke, lineWidth: 0.7)
        }
    }

    @ViewBuilder
    private func workActiveStageInnerView(task: SummonRoomTask, displayExecs: [WorkLiveExecItem], livenessState: String) -> some View {
        if !displayExecs.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(displayExecs) { ex in
                    WorkLiveExecRow(exec: ex, indented: true, reduceMotion: reduceMotion)
                }
            }
        } else if task.isGateLocked {
            Text("● \(task.gate?.reason?.isEmpty == false ? task.gate!.reason! : i18n.t("mobile.work.gate_default_reason"))")
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.warn)
                .lineLimit(2)
                .padding(.leading, 12)
        } else if task.isStalled || livenessState == "stalled" || livenessState == "quiet" {
            let mins = max(1, Int((task.liveness?.silent_ms ?? 120_000) / 60_000))
            Text(i18n.t("work.no_process_quiet", ["minutes": "\(mins)"]))
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.warn)
                .padding(.leading, 12)
        } else if task.status == "waiting" {
            Text(task.waiting_reason?.isEmpty == false ? task.waiting_reason! : i18n.t("work.waiting"))
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.warn)
                .lineLimit(2)
                .padding(.leading, 12)
        } else if let summary = task.live_summary, !summary.isEmpty {
            Text(summary)
                .summonFont(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(2)
                .padding(.leading, 12)
        }
    }
}

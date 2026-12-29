import SwiftUI

struct WorkLiveExecItem: Identifiable {
    let id: String
    let actorName: String
    let summaryText: String
    let isWarn: Bool
    let isLive: Bool
    let isHeavy: Bool
    let startedAtMs: Double?
    let execRef: SummonReference?
    let speed: WorkSpeed?
}

struct WorkGoalModel: Identifiable {
    let task: SummonRoomTask
    let matchedCount: Int
    let displayExecs: [WorkLiveExecItem]
    var id: String { task.id }
}

typealias WorkDrawerData = (
    openPrompts: [SummonOpenPrompt],
    goals: [WorkGoalModel],
    looseExecs: [WorkLiveExecItem],
    fallbackLive: [ActiveBotItem],
    wakeups: [SummonRoomWorkWakeup],
    lockedTask: SummonRoomTask?,
    stalledTask: SummonRoomTask?
)

@MainActor
struct ChatWorkProjection {
    let store: SummonStore
    let roomTasks: [SummonRoomTask]
    let roomWorkState: SummonRoomWorkState?
    let roomExecutions: () -> [SummonJSONValue]
    let activeBotItems: () -> [ActiveBotItem]

    static let liveExecutionStatuses: Set<String> = ["opening", "running", "submitted", "waiting", "queued", "needs_input", "awaiting_input"]

    private static func executionEngineLabel(_ exec: SummonJSONValue, i18n: SummonI18n = .active) -> String {
        if exec["kind"].string == "conversation" { return i18n.t("mobile.work.internal_chat") }
        let engine = (exec["engine"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return engine.isEmpty ? i18n.t("mobile.work.execution_short") : engine
    }

    private func makeLiveExecItem(_ ex: SummonJSONValue, speeds: [SummonReference: WorkSpeed]) -> WorkLiveExecItem {
        let i18n = SummonI18n.active
        let ref = SummonReference(ex["execution_ref"])
        let exID = ex["execution_ref"]["id"].string ?? ex["id"].string ?? UUID().uuidString
        let botID = ex["execution_actor"]["id"].string ?? ex["bot_id"].string
        let eng = Self.executionEngineLabel(ex, i18n: i18n)
        let actorName = botID.map { store.name(for: $0) } ?? eng
        let status = ex["status"].stringValue
        let isWait = ["needs_input", "awaiting_input"].contains(status)
        let summaryText: String = {
            if isWait {
                if let approval = ex.pendingApprovalText(i18n) { return approval }
                if let r = ex["waiting_reason"].string, !r.isEmpty { return r }
                if let q = ex["pending_requests"].array?.first?["question"].string, !q.isEmpty { return q }
                return i18n.t("activity.waiting_input_short")
            }
            if let progress = ex["ui_hint"].packProgress(i18n) { return progress }
            if let ws = ex["work_summary"].string?.trimmingCharacters(in: .whitespacesAndNewlines), !ws.isEmpty { return ws }
            if let lp = ex["live_progress"].string?.trimmingCharacters(in: .whitespacesAndNewlines), !lp.isEmpty { return lp }
            return i18n.t("mobile.work.engine_running", ["engine": eng])
        }()
        let isHeavy = ex["is_heavy"].bool ?? true
        let startedAtMs = SummonDate.parse(ex["created_at"].string).map { $0.timeIntervalSince1970 * 1000 }
        return WorkLiveExecItem(
            id: exID,
            actorName: actorName,
            summaryText: summaryText,
            isWarn: isWait,
            isLive: !isWait,
            isHeavy: isHeavy,
            startedAtMs: !isWait ? startedAtMs : nil,
            execRef: ref, speed: ref.flatMap { speeds[$0] }
        )
    }

    // Keep the preferred sessions and any additional speed rows in the original time order.
    private func includingSpeedRows(_ preferred: [WorkLiveExecItem], from items: [WorkLiveExecItem]) -> [WorkLiveExecItem] {
        let preferredIDs = Set(preferred.map(\.id))
        return items.filter { preferredIDs.contains($0.id) || $0.speed != nil }
    }

    func buildWorkDrawerData() -> WorkDrawerData {
        let tasks = roomTasks
        let members = activeBotItems()
        var speeds: [SummonReference: WorkSpeed] = [:]
        for item in members {
            if let ref = item.ref, let speed = item.executionSpeed { speeds[ref] = speed }
        }
        let openPrompts = roomWorkState?.open_prompts ?? []
        let rawLive = (roomWorkState?.live_executions ?? roomExecutions()).filter {
            Self.liveExecutionStatuses.contains($0["status"].stringValue)
                && $0["execution_ref"]["kind"].string == "session"
        }
        let sortedExecs = rawLive.sorted { lhs, rhs in
            let lTime = lhs["updated_at"].string ?? lhs["created_at"].string ?? ""
            let rTime = rhs["updated_at"].string ?? rhs["created_at"].string ?? ""
            return lTime > rTime
        }
        let wakeups = roomWorkState?.active_wakeups ?? []
        let lockedTask = tasks.first(where: { $0.isGateLocked })
        let stalledTask = lockedTask == nil ? tasks.first(where: { $0.isStalled }) : nil

        var boundSessionIDs = Set<String>()
        var goals: [WorkGoalModel] = []

        for task in tasks {
            let taskSessionSet = Set(task.session_ids ?? [])
            let matched = sortedExecs.filter { ex in
                if ex["task_id"].string?.isEmpty == false { return ex["task_id"].string == task.id }
                if let rid = ex["execution_ref"]["id"].string, taskSessionSet.contains(rid) { return true }
                return false
            }
            for ex in matched {
                if let rid = ex["execution_ref"]["id"].string { boundSessionIDs.insert(rid) }
            }
            let items = matched.map { makeLiveExecItem($0, speeds: speeds) }
            let heavy = items.filter(\.isHeavy)
            let preferred = !heavy.isEmpty ? heavy : Array(items.prefix(1))
            let displayExecs = includingSpeedRows(preferred, from: items)
            goals.append(WorkGoalModel(task: task, matchedCount: matched.count, displayExecs: displayExecs))
        }

        let unboundItems = sortedExecs.compactMap { ex -> WorkLiveExecItem? in
            guard let rid = ex["execution_ref"]["id"].string, !boundSessionIDs.contains(rid) else { return nil }
            return makeLiveExecItem(ex, speeds: speeds)
        }
        let heavyLoose = unboundItems.filter(\.isHeavy)
        let preferredLoose = !heavyLoose.isEmpty ? heavyLoose : unboundItems
        let looseExecs = includingSpeedRows(preferredLoose, from: unboundItems)
        let displayed = Set((goals.flatMap(\.displayExecs) + looseExecs).compactMap(\.execRef))
        let fallbackLive = (goals.isEmpty && looseExecs.isEmpty) ? members : members.filter {
            $0.speed != nil && $0.ref.map(displayed.contains) != true
        }

        return (openPrompts, goals, looseExecs, fallbackLive, wakeups, lockedTask, stalledTask)
    }
}

import Foundation
import Observation
import UIKit
import UserNotifications

@MainActor
@Observable
final class SummonPush {
    static let shared = SummonPush()
    private(set) var statusKey = "ios.push.not_enabled"
    var status: String { SummonI18n.active.t(statusKey) }
    func localizedStatus(using i18n: SummonI18n) -> String { i18n.t(statusKey) }
    var destinationRoomID: String?
    var destinationNodeID: String?
    private var client: SummonAPIClient?
    private var endpoint: String?
    private var revision = 0
    private var syncingRevision: Int?
    private var deviceToken: String?
    private var pendingRoomID: String?
    private var pendingNodeID: String?
    private var pendingDeviceID: String?
    private let defaults = UserDefaults.standard
    private var deviceID: String {
        if let value = defaults.string(forKey: "Summon.push.deviceID") { return value }
        let value = UUID().uuidString
        defaults.set(value, forKey: "Summon.push.deviceID")
        return value
    }

    func connect(_ client: SummonAPIClient) async {
        if endpoint != client.baseURL.absoluteString { revision += 1 }
        self.client = client
        endpoint = client.baseURL.absoluteString
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        if settings.authorizationStatus == .notDetermined {
            await enable()
        } else if [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus) {
            UIApplication.shared.registerForRemoteNotifications()
            await synchronize()
        } else {
            statusKey = "ios.push.system_disabled"
            try? await unregister()
        }
        if pendingDeviceID == deviceID, let room = pendingRoomID {
            destinationNodeID = pendingNodeID
            destinationRoomID = room
            pendingRoomID = nil
            pendingNodeID = nil
        }
    }

    func enable() async {
        do {
            let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
            if granted {
                statusKey = "ios.push.registering"
                UIApplication.shared.registerForRemoteNotifications()
            } else { statusKey = "ios.push.system_disabled" }
        } catch { statusKey = "ios.push.permission_error" }
    }

    func registered(_ data: Data) {
        deviceToken = data.map { String(format: "%02x", $0) }.joined()
        Task { await synchronize() }
    }

    func failed() { statusKey = "ios.push.register_failed" }

    private func synchronize() async {
        guard syncingRevision != revision, let client, let deviceToken else { return }
        let generation = revision
        let registration = deviceID
        syncingRevision = generation
        defer { if syncingRevision == generation { syncingRevision = nil } }
        do {
            let result = try await client.request(SummonJSONValue.self, path: "/hub/push/register", method: "POST", body: .object([
                "deviceId": .string(registration), "token": .string(deviceToken),
                "bundleId": .string("org.lin0.summon"), "environment": .string("production")
            ]))
            guard generation == revision else {
                try? await unregister(from: client, id: registration)
                return
            }
            statusKey = result["configured"].bool == true ? "ios.push.enabled" : "ios.push.pending_server"
        } catch {
            guard generation == revision else { return }
            statusKey = "ios.push.sync_failed"
        }
    }

    private func unregister() async throws {
        guard let client else { return }
        try await unregister(from: client, id: deviceID)
    }

    private func unregister(from client: SummonAPIClient, id: String) async throws {
        _ = try await client.request(SummonJSONValue.self, path: "/hub/push/register/\(SummonAPIClient.component(id))", method: "DELETE")
    }

    func changeServer() {
        let oldClient = client
        let oldDeviceID = deviceID
        revision += 1
        client = nil; endpoint = nil
        pendingRoomID = nil; pendingNodeID = nil; pendingDeviceID = nil; destinationRoomID = nil; destinationNodeID = nil
        defaults.set(UUID().uuidString, forKey: "Summon.push.deviceID")
        if let oldClient { Task { try? await unregister(from: oldClient, id: oldDeviceID) } }
    }

    func open(roomID: String?, nodeID: String?, deviceID: String?) {
        guard let roomID, !roomID.isEmpty, roomID.count <= 200, let deviceID else { return }
        pendingRoomID = roomID; pendingNodeID = nodeID; pendingDeviceID = deviceID
        if client != nil, deviceID == self.deviceID {
            destinationNodeID = nodeID
            destinationRoomID = roomID
            pendingRoomID = nil
            pendingNodeID = nil
        }
    }
}

@MainActor
final class SummonAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        SummonPush.shared.registered(deviceToken)
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        SummonPush.shared.failed()
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        return [.banner, .sound, .list]
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        let roomID = info["roomId"] as? String
        let nodeID = info["nodeId"] as? String
        let deviceID = info["deviceId"] as? String
        await MainActor.run { SummonPush.shared.open(roomID: roomID, nodeID: nodeID, deviceID: deviceID) }
    }
}

import SwiftUI

@main
struct SummonApp: App {
    @UIApplicationDelegateAdaptor(SummonAppDelegate.self) private var appDelegate
    @State private var store: SummonStore
    @State private var updater = SummonAppUpdater()
    @State private var language: SummonLanguageController

    init() {
        let initial = SummonStore()
        _store = State(initialValue: initial)
        _language = State(initialValue: SummonLanguageController(
            initialScope: initial.languageScope, initialNodeID: initial.activeNodeID,
            storageDirectory: initial.storageDirectory
        ))
    }
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            SummonDisplayContainer {
                if store.settings.baseURL.isEmpty { SummonConnectionGuideView() }
                else { ConversationListView() }
            }
                .environment(store)
                .environment(updater)
                .environment(language)
                .environment(\.summonI18n, language.i18n)
                .environment(\.locale, language.foundationLocale)
                .task {
                    language.syncContext(
                        accountScope: store.languageScope,
                        activeNodeID: store.activeNodeID,
                        storageDirectory: store.storageDirectory
                    )
                    updater.check()
                    await store.start()
                }
                .onChange(of: store.languageScope, initial: true) { _, nextScope in
                    language.syncContext(
                        accountScope: nextScope,
                        activeNodeID: store.activeNodeID,
                        storageDirectory: store.storageDirectory
                    )
                }
                .onChange(of: store.activeNodeID) { _, nextNode in
                    language.syncContext(
                        accountScope: store.languageScope,
                        activeNodeID: nextNode,
                        storageDirectory: store.storageDirectory
                    )
                }
                .onReceive(NotificationCenter.default.publisher(for: NSLocale.currentLocaleDidChangeNotification)) { _ in
                    language.refreshSystemLanguages()
                }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active {
                        language.refreshSystemLanguages()
                        updater.check()
                        Task { await store.reconnect() }
                    }
                    if phase == .background { store.disconnect() }
                }
        }
    }
}

import AppIntents
import CoreSpotlight
import Foundation
import L3Platform

/// Connects the shared intents to the JS runtime and keeps Siri and Spotlight in step with the catalog.
enum L3IntentsBridge {
  private static var refresh: Task<Void, Never>?

  static func install() {
    L3IntentDispatch.handler = { request in
      do {
        return try await L3AppEvents.shared.dispatchIntent(request)
      } catch is L3AppEvents.IntentTimeout {
        throw L3IntentError.timedOut
      }
    }
    NotificationCenter.default.addObserver(
      forName: L3AppEvents.intentCatalogDidChange,
      object: nil,
      queue: .main
    ) { _ in
      MainActor.assumeIsolated {
        // One refresh at a time, so an older catalog never re-indexes after a newer one.
        refresh = Task { [previous = refresh] in
          await previous?.value
          await catalogDidChange()
        }
      }
    }
  }

  private static func catalogDidChange() async {
    L3AppShortcuts.updateAppShortcutParameters()
    if #available(iOS 18.0, *) {
      let threads = L3IntentCatalog.load().threads.map(ThreadEntity.init)
      try? await CSSearchableIndex.default().deleteAppEntities(ofType: ThreadEntity.self)
      try? await CSSearchableIndex.default().indexAppEntities(threads)
    }
  }
}

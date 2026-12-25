import SwiftUI

@main
struct VigfinApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @Environment(\.scenePhase) private var phase
    private let app = AppModel.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .environment(Downloads.shared)
                .preferredColorScheme(.dark)
                .tint(app.theme.accent)
        }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await app.connect() } }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    /// Phones browse upright and watch sideways. iPads turn freely.
    static var watching = false

    func application(_: UIApplication, supportedInterfaceOrientationsFor _: UIWindow?) -> UIInterfaceOrientationMask {
        UIDevice.current.userInterfaceIdiom == .pad ? .all : Self.watching ? .allButUpsideDown : .portrait
    }

    func application(_: UIApplication, handleEventsForBackgroundURLSession _: String, completionHandler: @escaping () -> Void) {
        Downloads.shared.backgroundDone = completionHandler
        Downloads.shared.start()
    }

    static func turn(watching on: Bool) {
        watching = on
        guard UIDevice.current.userInterfaceIdiom == .phone else { return }
        Task { @MainActor in
            // iOS says no while the player is still sliding in, so ask again after that
            for wait in [0, 400, 800] {
                try? await Task.sleep(for: .milliseconds(wait))
                guard watching == on, let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene, scene.interfaceOrientation.isLandscape != on else { return }
                var top = scene.keyWindow?.rootViewController
                while let c = top {
                    c.setNeedsUpdateOfSupportedInterfaceOrientations()
                    top = c.presentedViewController
                }
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: on ? .landscapeRight : .portrait))
            }
        }
    }
}

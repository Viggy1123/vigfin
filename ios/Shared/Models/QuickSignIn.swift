import Foundation

/// Signing in with a code that is typed in on a device that is signed in already.
@MainActor
@Observable
final class QuickSignIn {
    private(set) var code: String?
    private(set) var allowed = false
    private(set) var problem: String?
    @ObservationIgnored private var secret: String?

    func check(_ app: AppModel) async { allowed = app.online ? await Jellyfin.quickConnectEnabled() : false }

    func start() async {
        problem = nil
        do {
            let q = try await Jellyfin.quickConnectStart()
            (secret, code) = (q.secret, q.code)
        } catch { problem = "Quick Connect is not available." }
    }

    /// Waits for the code to be typed in. Run in a task that starts again with every new code.
    func wait(_ app: AppModel) async {
        while let secret, !Task.isCancelled {
            try? await Task.sleep(for: .seconds(2.5))
            if Task.isCancelled { return }
            do {
                guard try await Jellyfin.quickConnectReady(secret) else { continue }
                let session = try await Jellyfin.quickConnectFinish(secret)
                // on its own: this task ends with the sign-in page, which goes away halfway through
                Task { await app.welcome(session) }
                return
            } catch is HTTPError {
                // the server forgets a code after a while
                (self.secret, code) = (nil, nil)
                problem = "That code expired. Get a new one."
            } catch {}
        }
    }
}

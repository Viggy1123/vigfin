import Network
import SwiftUI

/// What the whole app shares: who is signed in, which address works, the theme and the playing video.
@MainActor
@Observable
final class AppModel {
    static let shared = AppModel()

    private(set) var session: Session?
    private(set) var endpoint: Endpoint?
    /// The first look for the server is still going on.
    private(set) var looking = true
    var online: Bool { endpoint != nil }

    var home = UserDefaults.standard.string(forKey: "home") ?? "http://192.168.86.27:8097" { didSet { UserDefaults.standard.set(home, forKey: "home") } }
    var away = UserDefaults.standard.string(forKey: "away") ?? "" { didSet { UserDefaults.standard.set(away, forKey: "away") } }
    var theme = Theme.named(UserDefaults.standard.string(forKey: "theme") ?? "vig") { didSet { UserDefaults.standard.set(theme.id, forKey: "theme") } }

    var player: PlayerModel?
    var showPlayer = false

    private(set) var libraries: [Item] = []
    private(set) var channels: [Channel] = []
    private(set) var seerrUser: SeerrUser?
    /// Goes up when something was watched or marked, so lists load again.
    private(set) var changes = 0

    @ObservationIgnored private let network = NWPathMonitor()
    @ObservationIgnored private var search = 0

    private init() {
        #if DEBUG
        testSetup()
        #endif
        session = Keychain.get("session").flatMap { try? JSONDecoder().decode(Session.self, from: $0) }
        Server.shared.session = session
        Server.shared.onSignedOut = { [weak self] in self?.forget() }
        Downloads.shared.start()
        NotificationCenter.default.addObserver(forName: .watchedChanged, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.changes += 1 }
        }
        network.pathUpdateHandler = { [weak self] _ in
            Task { @MainActor in await self?.connect() }
        }
        network.start(queue: .main)
    }

    // MARK: Server

    /// Finds an address that answers: the home one if it does, else the away one.
    func connect() async {
        search += 1
        let me = search
        async let near = Server.probe(home, timeout: 3)
        async let far = away.isEmpty ? nil : Server.probe(away, timeout: 8)
        var found = await near
        if found == nil { found = await far }
        guard me == search else { return } // the network changed again meanwhile
        let was = endpoint
        endpoint = found
        Server.shared.endpoint = found
        looking = false
        if found != nil, session != nil, was != found { await afterConnect() }
    }

    private func afterConnect() async {
        Task { await OfflineProgress.send() }
        async let views = loadLibraries()
        async let live = try? Jellyfin.channels()
        async let user = try? Seerr.me()
        await views
        // an answer that didn't come leaves things as they were
        if let c = await live { channels = c }
        if let u = await user { seerrUser = u }
        await Downloads.shared.fetchSubtitles()
    }

    /// The tabs depend on these, so a busy server is asked again.
    private func loadLibraries() async {
        let who = session
        for wait in [0, 2, 5, 15] {
            try? await Task.sleep(for: .seconds(wait))
            guard session == who, online else { return }
            if let views = try? await Jellyfin.views(), session == who {
                libraries = views.filter { ["movies", "tvshows"].contains($0.collectionType) }
                return
            }
        }
    }

    func signIn(user: String, password: String) async throws {
        let s = try await Jellyfin.signIn(user: user, password: password)
        await welcome(s, password: password)
    }

    func welcome(_ s: Session, password: String? = nil) async {
        session = s
        Server.shared.session = s
        Keychain.set(try? JSONEncoder().encode(s), for: "session")
        // the same sign-in for requests; not having it is no reason to stop or wait
        async let seerr = password == nil ? nil : try? Seerr.signIn(user: s.userName, password: password ?? "")
        await afterConnect()
        if let u = await seerr, session == s { seerrUser = u }
    }

    func connectSeerr(password: String) async throws {
        seerrUser = try await Seerr.signIn(user: session?.userName ?? "", password: password)
    }

    func signOut() async {
        player?.close()
        await Jellyfin.signOut()
        await Seerr.signOut()
        forget()
    }

    private func forget() {
        session = nil
        seerrUser = nil
        libraries = []
        channels = []
        Server.shared.session = nil
        Keychain.set(nil, for: "session")
    }

    func library(_ kind: String) -> Item? { libraries.first { $0.collectionType == kind } }

    func refresh() { changes += 1 }

    // MARK: Playing

    func play(_ item: Item, from seconds: Double? = nil) { present(PlayerModel(item: item, from: seconds)) }
    func play(_ channel: Channel) { present(PlayerModel(channel: channel)) }

    private func present(_ p: PlayerModel) {
        player?.close()
        p.onClose = { [weak self, weak p] in
            guard let self, player === p else { return }
            showPlayer = false
            player = nil
        }
        p.onMinimize = { [weak self] in self?.showPlayer = false }
        p.onRestore = { [weak self] in self?.showPlayer = true }
        player = p
        showPlayer = true
    }

    #if DEBUG
    /// Lets the automated tests start signed out, at the test server.
    private func testSetup() {
        let env = ProcessInfo.processInfo.environment
        guard let server = env["VIGFIN_TEST_SERVER"] else { return }
        home = server
        if env["VIGFIN_TEST_RESET"] != nil {
            Keychain.set(nil, for: "session")
            Keychain.set(nil, for: "seerr")
            #if os(iOS)
            try? FileManager.default.removeItem(at: Download.root)
            #endif
            for k in ["theme", "subtitles", "quality", "away"] { UserDefaults.standard.removeObject(forKey: k) }
            away = ""
        }
        if let t = env["VIGFIN_TEST_THEME"] { theme = Theme.named(t) }
    }
    #endif
}

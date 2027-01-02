import Foundation

/// What Home shows.
@MainActor
@Observable
final class HomeModel {
    private(set) var featured: [Item] = []
    private(set) var resume: [Item] = []
    private(set) var nextUp: [Item] = []
    private(set) var latest: [String: [Item]] = [:]
    private(set) var topMovies: [Item] = []
    private(set) var topShows: [Item] = []
    private(set) var list: [Item] = []
    private(set) var requests: [SeerrRequest] = []
    private(set) var because: [Smart.Because] = []
    private(set) var loaded = false

    /// Home loads again when any of this changes.
    struct Key: Equatable { var changes: Int; var online: Bool; var user: String?; var libraries: [String] }
    static func key(_ app: AppModel) -> Key { Key(changes: app.changes, online: app.online, user: app.session?.userId, libraries: app.libraries.map(\.id)) }

    var isEmpty: Bool { resume.isEmpty && nextUp.isEmpty && latest.isEmpty }
    /// Both kinds of "go on watching" in one row, for the looks that have it that way.
    var merged: [Item] { resume + nextUp.filter { n in !resume.contains { $0.id == n.id } } }

    /// `top`, `list` and `requests` say which rows are shown, so nothing is asked for in vain.
    func load(_ app: AppModel, featured featuredToo: Bool, top: Bool, list wantsList: Bool, requests wantsRequests: Bool) async {
        guard app.online, app.session != nil else { return }
        async let r = try? Jellyfin.resume()
        async let n = try? Jellyfin.nextUp()
        async let f = featuredToo ? try? Jellyfin.featured() : nil
        // an answer that didn't come leaves the row as it was
        if let r = await r { resume = r }
        if let n = await n { nextUp = n }
        if let f = await f, !f.isEmpty { featured = f }
        loaded = true
        for l in app.libraries { if let items = try? await Jellyfin.latest(in: l.id) { latest[l.id] = items } }
        if top {
            async let m = try? Jellyfin.top10("Movie")
            async let s = try? Jellyfin.top10("Series")
            if let m = await m { topMovies = m }
            if let s = await s { topShows = s }
        }
        if wantsList, let w = try? await Jellyfin.watchlist() { list = Array(w.prefix(24)) }
        if wantsRequests, let me = app.seerrUser, let q = try? await Seerr.requests(user: me.id, take: 20) { requests = q }
        // the server has to go through the whole library for these, so they come last
        if let b = try? await Smart.because() { because = b.filter { !$0.items.isEmpty } }
    }
}

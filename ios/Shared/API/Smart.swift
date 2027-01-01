import Foundation

/// The picks service on Vigfin's server (smart/): "Because you watched" rows and search by description.
@MainActor
enum Smart {
    struct Because: Decodable, Identifiable {
        var title: String
        var items: [Item]
        var id: String { title }
    }

    struct Found: Decodable {
        /// false: the words are a title, or nothing that can be looked for this way
        var active: Bool
        var labels: [String]
        /// titles in the library that fit the description
        var items: [Item]
        /// the same, not in the library yet
        var wanted: [SeerrResult]
    }

    static let examples = ["90s heist movies", "Funny shows under 30 minutes", "Space movies I haven't seen"]

    static func because() async throws -> [Because] { try await ask("because") }
    static func search(_ text: String) async throws -> Found { try await ask("search", ["q": text]) }

    private static func ask<T: Decodable>(_ path: String, _ query: Query = [:]) async throws -> T {
        // a plain Jellyfin address has no picks
        guard let e = Server.shared.endpoint, e.isVigfin, let url = Server.shared.url("/smart/" + path, query, base: e.origin) else { throw NotReachable() }
        var r = URLRequest(url: url)
        r.setValue(Server.shared.authorization, forHTTPHeaderField: "Authorization")
        if let cookie = Seerr.cookie { r.setValue(cookie, forHTTPHeaderField: "Cookie") }
        let (data, response) = try await Server.http.data(for: r)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw HTTPError(status: status) }
        return try await Server.decode(data)
    }
}

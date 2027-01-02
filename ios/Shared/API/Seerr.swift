import Foundation

/// Requests and Discover. Seerr knows people by a cookie; it is kept here because the same sign-in has to work
/// at the home address and at the away address, and the system ties cookies to one address.
@MainActor
enum Seerr {
    private(set) static var cookie: String? = Keychain.get("seerr").flatMap { String(data: $0, encoding: .utf8) }
    static var available: Bool { Server.shared.endpoint?.seerr != nil }

    private static func send(_ path: String, method: String = "GET", query: Query = [:], body: Any? = nil) async throws -> Data {
        guard let base = Server.shared.endpoint?.seerr, let url = Server.shared.url(path, query, base: base) else { throw NotReachable() }
        var r = URLRequest(url: url)
        r.httpMethod = method
        if let cookie { r.setValue(cookie, forHTTPHeaderField: "Cookie") }
        if let body {
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await Server.http.data(for: r)
        guard let h = response as? HTTPURLResponse, (200..<300).contains(h.statusCode) else { throw HTTPError(status: (response as? HTTPURLResponse)?.statusCode ?? 0) }
        if let set = h.value(forHTTPHeaderField: "Set-Cookie") {
            let found = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": set], for: url)
            if let sid = found.first(where: { $0.name == "connect.sid" }) { keep("connect.sid=\(sid.value)") }
        }
        return data
    }

    private static func keep(_ value: String?) {
        cookie = value
        Keychain.set(value?.data(using: .utf8), for: "seerr")
    }

    private static func get<T: Decodable>(_ path: String, method: String = "GET", query: Query = [:], body: Any? = nil) async throws -> T {
        try await Server.decode(send(path, method: method, query: query, body: body))
    }

    static func signIn(user: String, password: String) async throws -> SeerrUser {
        try await get("/auth/jellyfin", method: "POST", body: ["username": user, "password": password])
    }

    static func me() async throws -> SeerrUser { try await get("/auth/me") }

    static func signOut() async {
        _ = try? await send("/auth/logout", method: "POST")
        keep(nil)
    }

    static func page(_ path: String, _ query: Query = [:], page: Int = 1) async throws -> SeerrPage {
        var p: SeerrPage = try await get(path, query: query.merging(["page": String(page)]) { $1 })
        let type = path.contains("/tv") ? "tv" : "movie"
        p.results = p.results.filter { $0.mediaType != "person" && $0.mediaType != "collection" }.map {
            var r = $0
            r.mediaType = r.mediaType ?? type
            return r
        }
        return p
    }

    static func search(_ text: String) async throws -> [SeerrResult] { try await page("/search", ["query": text]).results }

    static func details(_ type: String, _ id: Int) async throws -> SeerrDetails { try await get("/\(type)/\(id)") }

    static func requests(user: Int?, take: Int = 40) async throws -> [SeerrRequest] {
        let r: SeerrRequests = try await get("/request", query: ["take": String(take), "skip": "0", "sort": "added", "filter": "all", "requestedBy": user.map(String.init)])
        return r.results
    }

    static func request(_ type: String, _ id: Int, seasons: [Int]?) async throws {
        var body: [String: Any] = ["mediaType": type, "mediaId": id]
        if let seasons { body["seasons"] = seasons }
        _ = try await send("/request", method: "POST", body: body)
    }

    static func picture(_ path: String?, _ size: String = "w342") -> URL? {
        path.flatMap { URL(string: "https://image.tmdb.org/t/p/\(size)\($0)") }
    }
}

/// A Discover row that can be opened into an endless grid. Same list as src/lib/seerrFeeds.ts.
struct Feed: Hashable, Identifiable {
    var title: String
    var path: String
    var query: [String: String] = [:]
    /// only this kind, for the mixed "trending" list
    var only: String?
    var id: String { title }

    @MainActor
    func load(page: Int = 1) async throws -> SeerrPage {
        var p = try await Seerr.page(path, query, page: page)
        if let only { p.results.removeAll { $0.mediaType != only } }
        return p
    }

    private static let services = [("Netflix", 8), ("Disney+", 337), ("Prime Video", 9), ("Apple TV+", 350), ("Max", 1899), ("Hulu", 15)]
    private static let movieGenres = [("Action", 28), ("Comedy", 35), ("Animation", 16), ("Sci-Fi", 878), ("Horror", 27), ("Thriller", 53), ("Family", 10751), ("Romance", 10749)]
    private static let showGenres = [("Action & Adventure", 10759), ("Comedy", 35), ("Drama", 18), ("Sci-Fi & Fantasy", 10765), ("Animation", 16), ("Crime", 80), ("Reality", 10764)]
    private static let top = ["sortBy": "vote_average.desc", "voteCountGte": "1500"]

    static let trending = Feed(title: "Trending", path: "/discover/trending")
    static let movies = Feed(title: "Popular movies", path: "/discover/movies")
    static let shows = Feed(title: "Popular shows", path: "/discover/tv")
    static let upcoming = Feed(title: "Upcoming movies", path: "/discover/movies/upcoming")

    static let movieRows = [Feed(title: "Trending movies this week", path: "/discover/trending", only: "movie"), movies, upcoming, Feed(title: "Top rated movies", path: "/discover/movies", query: top)]
        + mixed(kind: "movies", word: "Movies", genres: movieGenres, noun: "movies")
    static let showRows = [Feed(title: "Trending shows this week", path: "/discover/trending", only: "tv"), shows, Feed(title: "Upcoming shows", path: "/discover/tv/upcoming"), Feed(title: "Top rated shows", path: "/discover/tv", query: top)]
        + mixed(kind: "tv", word: "Shows", genres: showGenres, noun: "shows")

    /// Services and genres take turns, so the page has variety.
    private static func mixed(kind: String, word: String, genres: [(String, Int)], noun: String) -> [Feed] {
        (0..<max(services.count, genres.count)).flatMap { i in
            [
                services[safe: i].map { Feed(title: "\(word) on \($0.0)", path: "/discover/\(kind)", query: ["watchProviders": String($0.1), "watchRegion": "US"]) },
                genres[safe: i].map { Feed(title: "\($0.0) \(noun)", path: "/discover/\(kind)/genre/\($0.1)") },
            ].compactMap { $0 }
        }
    }
}

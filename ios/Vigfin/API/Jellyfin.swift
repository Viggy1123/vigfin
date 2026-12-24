import Foundation

/// The Jellyfin calls, matching src/api/jellyfin.ts of the web app.
@MainActor
enum Jellyfin {
    private static var server: Server { .shared }
    private static var uid: String { server.session?.userId ?? "" }
    static let fields = "PrimaryImageAspectRatio,ProductionYear,EndDate,Status,CommunityRating,ChildCount,Genres,Overview"

    // MARK: Sign in

    private struct AuthAnswer: Decodable {
        struct User: Decodable { var id: String; var name: String }
        var accessToken: String
        var user: User
        var session: Session { Session(token: accessToken, userId: user.id, userName: user.name) }
    }

    static func signIn(user: String, password: String) async throws -> Session {
        let a: AuthAnswer = try await server.get("/Users/AuthenticateByName", method: "POST", body: ["Username": user, "Pw": password])
        return a.session
    }

    struct QuickConnect: Decodable { var secret: String; var code: String; var authenticated: Bool? }

    static func quickConnectEnabled() async -> Bool {
        (try? await server.get("/QuickConnect/Enabled") as Bool) ?? false
    }

    static func quickConnectStart() async throws -> QuickConnect { try await server.get("/QuickConnect/Initiate", method: "POST") }

    static func quickConnectReady(_ secret: String) async throws -> Bool {
        let q: QuickConnect = try await server.get("/QuickConnect/Connect", query: ["secret": secret])
        return q.authenticated ?? false
    }

    static func quickConnectFinish(_ secret: String) async throws -> Session {
        let a: AuthAnswer = try await server.get("/Users/AuthenticateWithQuickConnect", method: "POST", body: ["Secret": secret])
        return a.session
    }

    /// Lets another device in, by the code it shows.
    static func quickConnectApprove(code: String) async throws {
        try await server.send("/QuickConnect/Authorize", method: "POST", query: ["code": code, "userId": uid])
    }

    static func signOut() async { _ = try? await server.send("/Sessions/Logout", method: "POST") }

    // MARK: Browse

    static func list(_ query: Query) async throws -> ItemList {
        try await server.get("/Items", query: ["userId": uid, "fields": fields, "imageTypeLimit": "1", "recursive": "true"].merging(query) { $1 })
    }

    static func views() async throws -> [Item] {
        let l: ItemList = try await server.get("/UserViews", query: ["userId": uid])
        return l.items
    }

    static func resume() async throws -> [Item] {
        let l: ItemList = try await server.get("/UserItems/Resume", query: ["userId": uid, "limit": "24", "mediaTypes": "Video", "fields": fields, "imageTypeLimit": "1"])
        return l.items
    }

    static func nextUp() async throws -> [Item] {
        let l: ItemList = try await server.get("/Shows/NextUp", query: ["userId": uid, "limit": "24", "fields": fields, "enableResumable": "false", "imageTypeLimit": "1"])
        return l.items
    }

    static func latest(in library: String) async throws -> [Item] {
        try await server.get("/Items/Latest", query: ["userId": uid, "parentId": library, "limit": "24", "fields": fields, "groupItems": "true", "imageTypeLimit": "1"])
    }

    static func featured() async throws -> [Item] {
        try await list(["includeItemTypes": "Movie,Series", "sortBy": "Random", "limit": "10", "imageTypes": "Backdrop,Logo"]).items
            .filter { !($0.backdropImageTags ?? []).isEmpty }
    }

    static func top10(_ type: String) async throws -> [Item] {
        let y = Calendar.current.component(.year, from: .now)
        return try await list(["includeItemTypes": type, "sortBy": "CommunityRating,SortName", "sortOrder": "Descending", "years": (0..<4).map { String(y - $0) }.joined(separator: ","), "limit": "10"]).items
    }

    static func watchlist() async throws -> [Item] {
        try await list(["filters": "Likes", "includeItemTypes": "Movie,Series", "sortBy": "DateCreated", "sortOrder": "Descending", "limit": "200"]).items
    }

    static func favorites() async throws -> [Item] {
        try await list(["filters": "IsFavorite", "includeItemTypes": "Movie,Series,Episode", "sortBy": "SortName", "limit": "300"]).items
    }

    static func collections() async throws -> [Item] {
        try await list(["includeItemTypes": "BoxSet", "sortBy": "SortName", "limit": "500"]).items
    }

    static func children(of id: String) async throws -> [Item] {
        try await list(["parentId": id, "recursive": "false", "sortBy": "PremiereDate,SortName"]).items
    }

    static func genres(in library: String, types: String) async throws -> [String] {
        struct Filters: Decodable { var genres: [String]? }
        let f: Filters = try await server.get("/Items/Filters", query: ["userId": uid, "parentId": library, "includeItemTypes": types])
        return (f.genres ?? []).sorted()
    }

    static func item(_ id: String) async throws -> Item { try await server.get("/Items/\(id)", query: ["userId": uid]) }

    static func similar(_ id: String) async throws -> [Item] {
        let l: ItemList = try await server.get("/Items/\(id)/Similar", query: ["userId": uid, "limit": "18", "fields": fields])
        return l.items
    }

    static func search(_ text: String) async throws -> [Item] {
        let found = try await list(["searchTerm": text, "includeItemTypes": "Movie,Series,BoxSet", "limit": "40", "fields": fields + ",OriginalTitle"]).items
        return Search.closeMatches(found, text)
    }

    static func people(_ text: String) async throws -> [Item] {
        let l: ItemList = try await server.get("/Persons", query: ["userId": uid, "searchTerm": text, "limit": "30"])
        return l.items
    }

    static func titles(with person: String) async throws -> [Item] {
        try await list(["personIds": person, "includeItemTypes": "Movie,Series", "sortBy": "PremiereDate", "sortOrder": "Descending"]).items
    }

    // MARK: Shows

    static func seasons(_ series: String) async throws -> [Item] {
        let l: ItemList = try await server.get("/Shows/\(series)/Seasons", query: ["userId": uid, "fields": fields])
        return l.items
    }

    static func episodes(_ series: String, season: String) async throws -> [Item] {
        let l: ItemList = try await server.get("/Shows/\(series)/Episodes", query: ["userId": uid, "seasonId": season, "fields": "Overview,PrimaryImageAspectRatio"])
        return l.items
    }

    /// The episode after this one, across seasons.
    static func episode(after id: String, series: String) async throws -> Item? {
        let l: ItemList = try await server.get("/Shows/\(series)/Episodes", query: ["userId": uid, "startItemId": id, "limit": "2"])
        return l.items.first { $0.id != id }
    }

    /// Where watching starts: the next unwatched episode, or the first one when a show is new or finished.
    static func startEpisode(_ series: String) async throws -> Item? {
        let next: ItemList = try await server.get("/Shows/NextUp", query: ["userId": uid, "seriesId": series, "limit": "1", "enableResumable": "true"])
        if let e = next.items.first { return e }
        let all: ItemList = try await server.get("/Shows/\(series)/Episodes", query: ["userId": uid, "limit": "60"])
        return all.items.first { ($0.parentIndexNumber ?? 0) > 0 } ?? all.items.first
    }

    // MARK: Marks

    static func setFavorite(_ id: String, _ on: Bool) async throws -> UserData {
        try await server.get("/UserFavoriteItems/\(id)", method: on ? "POST" : "DELETE", query: ["userId": uid])
    }

    static func setPlayed(_ id: String, _ on: Bool) async throws -> UserData {
        try await server.get("/UserPlayedItems/\(id)", method: on ? "POST" : "DELETE", query: ["userId": uid])
    }

    /// Watchlist is Jellyfin's "Likes" mark, like in the web app.
    static func setWatchlist(_ id: String, _ on: Bool) async throws -> UserData {
        try await server.get("/UserItems/\(id)/Rating", method: on ? "POST" : "DELETE", query: ["userId": uid, "likes": on ? "true" : nil])
    }

    static func userData(_ id: String) async throws -> UserData { try await server.get("/UserItems/\(id)/UserData", query: ["userId": uid]) }

    static func setUserData(_ id: String, _ body: [String: Any]) async throws {
        try await server.send("/UserItems/\(id)/UserData", method: "POST", query: ["userId": uid], body: body)
    }

    // MARK: Player extras

    static func segments(_ id: String) async -> [Segment] {
        struct Answer: Decodable { var items: [Segment] }
        let a: Answer? = try? await server.get("/MediaSegments/\(id)")
        return a?.items ?? []
    }

    static func trickplay(_ id: String) async -> [String: [String: TrickplayInfo]]? {
        try? await list(["ids": id, "fields": "Trickplay"]).items.first?.trickplay
    }

    // MARK: Live TV

    static func channels() async throws -> [Channel] {
        struct Answer: Decodable { var items: [Channel] }
        let a: Answer = try await server.get("/LiveTv/Channels", query: ["userId": uid, "enableImages": "true", "addCurrentProgram": "true", "fields": "ChannelInfo"])
        return a.items.sorted { ($0.order, $0.name) < ($1.order, $1.name) }
    }

    static func programs(channels: [String], hours: Double) async throws -> [Program] {
        struct Answer: Decodable { var items: [Program] }
        let a: Answer = try await server.get("/LiveTv/Programs", method: "POST", body: [
            "UserId": uid, "ChannelIds": channels, "MinEndDate": Date.now.ISO8601Format(), "MaxStartDate": Date.now.addingTimeInterval(hours * 3600).ISO8601Format(),
            "SortBy": ["StartDate"], "Fields": ["Overview"], "EnableTotalRecordCount": false,
        ])
        return a.items
    }

    // MARK: Pictures

    static func image(_ id: String, _ type: String, tag: String?, width: Int) -> URL? {
        server.url("/Items/\(id)/Images/\(type)", ["tag": tag, "quality": "85", "fillWidth": String(width)])
    }

    static func poster(_ it: Item, width: Int = 360) -> URL? {
        if let t = it.imageTags?["primary"], !it.isEpisode { return image(it.id, "Primary", tag: t, width: width) }
        if let s = it.seriesId, let t = it.seriesPrimaryImageTag { return image(s, "Primary", tag: t, width: width) }
        return it.imageTags?["primary"].flatMap { image(it.id, "Primary", tag: $0, width: width) }
    }

    static func still(_ it: Item, width: Int = 480) -> URL? {
        it.imageTags?["primary"].flatMap { image(it.id, "Primary", tag: $0, width: width) } ?? landscape(it, width: width).art
    }

    static func backdrop(_ it: Item, width: Int = 1280) -> URL? {
        if let t = it.backdropImageTags?.first { return image(it.id, "Backdrop/0", tag: t, width: width) }
        if let p = it.parentBackdropItemId, let t = it.parentBackdropImageTags?.first { return image(p, "Backdrop/0", tag: t, width: width) }
        return nil
    }

    static func logo(_ it: Item, width: Int = 600) -> URL? {
        if let t = it.imageTags?["logo"] { return image(it.id, "Logo", tag: t, width: width) }
        if let p = it.parentLogoItemId, let t = it.parentLogoImageTag { return image(p, "Logo", tag: t, width: width) }
        return nil
    }

    /// Wide art for a card. Art that already carries the title comes first; `needsTitle` says when it doesn't.
    static func landscape(_ it: Item, width: Int = 560) -> (art: URL?, needsTitle: Bool) {
        if !it.isEpisode, let t = it.imageTags?["thumb"] { return (image(it.id, "Thumb", tag: t, width: width), false) }
        if !it.isEpisode, let b = it.backdropImageTags?.first { return (image(it.id, "Backdrop/0", tag: b, width: width), true) }
        if let p = it.parentThumbItemId, let t = it.parentThumbImageTag { return (image(p, "Thumb", tag: t, width: width), false) }
        if let b = backdrop(it, width: width) { return (b, true) }
        return (it.imageTags?["primary"].flatMap { image(it.id, "Primary", tag: $0, width: width) }, true)
    }
}

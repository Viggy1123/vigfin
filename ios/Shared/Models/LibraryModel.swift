import Foundation

/// One library as a long grid, with its order and filters.
@MainActor
@Observable
final class LibraryModel {
    enum Sort: String, CaseIterable {
        case name = "Name", added = "Date added", released = "Release date", rating = "Rating", random = "Random"
        var by: String {
            switch self {
            case .name: "SortName"
            case .added: "DateCreated,SortName"
            case .released: "PremiereDate,SortName"
            case .rating: "CommunityRating,SortName"
            case .random: "Random"
            }
        }
        var down: Bool { self != .name && self != .random }
    }

    enum Loading: Equatable { case busy, ready, failed }
    struct Choice: Hashable { var sort = Sort.name; var unwatched = false; var genre: String?; var letter: String? }

    static let letters = ["#"] + "ABCDEFGHIJKLMNOPQRSTUVWXYZ".map(String.init)

    let library: Item
    var choice = Choice()
    private(set) var items: [Item] = []
    private(set) var total = 0
    private(set) var genres: [String] = []
    private(set) var state = Loading.busy
    private(set) var fetching = false

    init(_ library: Item) { self.library = library }

    private var types: String {
        switch library.collectionType {
        case "tvshows": "Series"
        case "boxsets": "BoxSet"
        case nil: "Movie,Series"
        default: "Movie"
        }
    }

    private func query(from: Int) -> Query {
        let c = choice
        return [
            "parentId": library.id, "includeItemTypes": types, "sortBy": c.sort.by, "sortOrder": c.sort.down ? "Descending" : "Ascending", "startIndex": String(from),
            // the server shuffles again for every request, so a random list comes in one go
            "limit": c.sort == .random ? "500" : "90",
            "filters": c.unwatched ? "IsUnplayed" : nil, "genres": c.genre,
            "nameStartsWith": c.letter == "#" ? nil : c.letter, "nameLessThan": c.letter == "#" ? "A" : nil,
        ]
    }

    func load(_ app: AppModel) async {
        guard app.online else {
            if !app.looking { state = .failed }
            return
        }
        let me = choice
        do {
            let l = try await Jellyfin.list(query(from: 0))
            guard me == choice else { return }
            items = l.items
            total = l.totalRecordCount ?? l.items.count
            state = .ready
        } catch {
            if !Task.isCancelled { state = .failed }
        }
    }

    func loadGenres() async {
        if genres.isEmpty { genres = (try? await Jellyfin.genres(in: library.id, types: types)) ?? [] }
    }

    func more() async {
        guard !fetching, choice.sort != .random, items.count < total else { return }
        fetching = true
        defer { fetching = false }
        let me = choice
        guard let l = try? await Jellyfin.list(query(from: items.count)), me == choice else { return }
        let have = Set(items.map(\.id))
        items += l.items.filter { !have.contains($0.id) }
        if l.items.isEmpty { total = items.count }
    }
}

import SwiftUI

struct LibraryView: View {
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

    let library: Item
    @Environment(AppModel.self) private var app
    @State private var items: [Item] = []
    @State private var total = 0
    @State private var sort = Sort.name
    @State private var unwatched = false
    @State private var genre: String?
    @State private var letter: String?
    @State private var genres: [String] = []
    @State private var state = Loading.busy
    @State private var fetching = false

    enum Loading: Equatable { case busy, ready, failed }
    private struct Key: Hashable { var sort: Sort; var unwatched: Bool; var genre: String?; var letter: String?; var changes: Int; var online: Bool }
    private var key: Key { Key(sort: sort, unwatched: unwatched, genre: genre, letter: letter, changes: app.changes, online: app.online) }
    private var types: String {
        switch library.collectionType {
        case "tvshows": "Series"
        case "boxsets": "BoxSet"
        case nil: "Movie,Series"
        default: "Movie"
        }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(library.name).font(.title.bold())
                    if total > 0 { Text("\(total)").foregroundStyle(app.theme.muted) }
                }
                .padding(.horizontal, 16)
                filters
                LazyVGrid(columns: .posters, spacing: 18) {
                    ForEach(items) { it in
                        PosterCard(item: it).onAppear { if it.id == items.last?.id { Task { await more() } } }
                    }
                }
                .padding(.horizontal, 16)
                if fetching, !items.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            }
            .padding(.vertical, 12)
        }
        .overlay {
            if items.isEmpty {
                switch state {
                case .busy: ProgressView()
                case .failed: Notice(title: "Can't load this library") { Task { await load() } }
                case .ready: Notice(icon: "film.stack", title: unwatched && genre == nil && letter == nil ? "You're all caught up" : "Nothing matches")
                }
            }
        }
        .refreshable { await load() }
        .task(id: key) { await load() }
        .task { genres = (try? await Jellyfin.genres(in: library.id, types: types)) ?? [] }
    }

    private var filters: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Menu { Picker("Sort", selection: $sort) { ForEach(Sort.allCases, id: \.self) { Text($0.rawValue) } } } label: { Chip(text: "\(sort.rawValue) ▾") }
                Button { unwatched.toggle() } label: { Chip(text: "Unwatched", on: unwatched) }.accessibilityAddTraits(unwatched ? .isSelected : [])
                if !genres.isEmpty {
                    Menu {
                        Picker("Genre", selection: $genre) {
                            Text("All genres").tag(String?.none)
                            ForEach(genres, id: \.self) { Text($0).tag(Optional($0)) }
                        }
                    } label: { Chip(text: genre ?? "Genre ▾", on: genre != nil) }
                }
                Menu {
                    Picker("Letter", selection: $letter) {
                        Text("All letters").tag(String?.none)
                        ForEach(["#"] + "ABCDEFGHIJKLMNOPQRSTUVWXYZ".map(String.init), id: \.self) { Text($0).tag(Optional($0)) }
                    }
                } label: { Chip(text: letter ?? "A-Z ▾", on: letter != nil) }
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 16)
        }
    }

    private func query(from: Int) -> Query {
        [
            "parentId": library.id, "includeItemTypes": types, "sortBy": sort.by, "sortOrder": sort.down ? "Descending" : "Ascending", "startIndex": String(from),
            // the server shuffles again for every request, so a random list comes in one go
            "limit": sort == .random ? "500" : "90",
            "filters": unwatched ? "IsUnplayed" : nil, "genres": genre,
            "nameStartsWith": letter == "#" ? nil : letter, "nameLessThan": letter == "#" ? "A" : nil,
        ]
    }

    private func load() async {
        guard app.online else {
            if !app.looking { state = .failed }
            return
        }
        let me = key
        do {
            let l = try await Jellyfin.list(query(from: 0))
            guard me == key else { return }
            items = l.items
            total = l.totalRecordCount ?? l.items.count
            state = .ready
        } catch {
            if !Task.isCancelled { state = .failed }
        }
    }

    private func more() async {
        guard !fetching, sort != .random, items.count < total else { return }
        fetching = true
        defer { fetching = false }
        let me = key
        guard let l = try? await Jellyfin.list(query(from: items.count)), me == key else { return }
        let have = Set(items.map(\.id))
        items += l.items.filter { !have.contains($0.id) }
        if l.items.isEmpty { total = items.count }
    }
}

/// A simple grid of posters: watchlist, favorites, collections.
struct GridPage: View {
    let title: String
    var empty: String?
    let load: @MainActor () async throws -> [Item]
    @Environment(AppModel.self) private var app
    @State private var items: [Item]?
    @State private var failed = false

    var body: some View {
        ScrollView {
            LazyVGrid(columns: .posters, spacing: 18) { ForEach(items ?? []) { PosterCard(item: $0) } }.padding(16)
        }
        .overlay {
            if failed, items == nil { Notice(title: "Can't load this") { Task { await fetch() } } } else if let items { if items.isEmpty { Notice(icon: "tray", title: "Nothing here yet", text: empty) } } else { ProgressView() }
        }
        .navigationTitle(title)
        .refreshable { await fetch() }
        .task(id: app.changes) { await fetch() }
    }

    private func fetch() async {
        do {
            items = try await load()
            failed = false
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}

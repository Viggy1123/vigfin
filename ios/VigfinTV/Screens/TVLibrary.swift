import SwiftUI

struct TVLibrary: View {
    @Environment(AppModel.self) private var app
    @State private var model: LibraryModel

    init(library: Item) { _model = State(initialValue: LibraryModel(library)) }

    private struct Key: Hashable { var choice: LibraryModel.Choice; var changes: Int; var online: Bool }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 36) {
                HStack(spacing: 18) {
                    Text(model.library.name).font(.system(size: 50, weight: .heavy))
                    if model.total > 0 { Text("\(model.total)").font(.system(size: 30)).foregroundStyle(app.theme.muted) }
                    Spacer()
                    filters
                }
                .focusSection()
                LazyVGrid(columns: .tvPosters, alignment: .leading, spacing: 44) {
                    ForEach(model.items) { it in
                        TVPoster(item: it).onAppear { if it.id == model.items.last?.id { Task { await model.more() } } }
                    }
                }
                .focusSection()
            }
            .padding(.horizontal, TV.side).padding(.top, 160).padding(.bottom, 80)
        }
        .ignoresSafeArea()
        .overlay {
            if model.items.isEmpty {
                switch model.state {
                case .busy: ProgressView()
                case .failed: Notice(title: "Can't load this library") { Task { await model.load(app) } }
                case .ready: Notice(icon: "film.stack", title: "Nothing matches")
                }
            }
        }
        .task(id: Key(choice: model.choice, changes: app.changes, online: app.online)) { await model.load(app) }
        .task { await model.loadGenres() }
    }

    @ViewBuilder
    private var filters: some View {
        @Bindable var model = model
        Menu {
            Picker("Sort", selection: $model.choice.sort) { ForEach(LibraryModel.Sort.allCases, id: \.self) { Text($0.rawValue) } }
        } label: { Label(model.choice.sort.rawValue, systemImage: "arrow.up.arrow.down") }
            .buttonStyle(TVButtonStyle())
        Button("Unwatched") { model.choice.unwatched.toggle() }.buttonStyle(TVButtonStyle(on: model.choice.unwatched)).accessibilityAddTraits(model.choice.unwatched ? .isSelected : [])
        if !model.genres.isEmpty {
            Menu {
                Picker("Genre", selection: $model.choice.genre) {
                    Text("All genres").tag(String?.none)
                    ForEach(model.genres, id: \.self) { Text($0).tag(Optional($0)) }
                }
            } label: { Text(model.choice.genre ?? "Genre") }
                .buttonStyle(TVButtonStyle(on: model.choice.genre != nil))
        }
        Menu {
            Picker("Letter", selection: $model.choice.letter) {
                Text("All letters").tag(String?.none)
                ForEach(LibraryModel.letters, id: \.self) { Text($0).tag(Optional($0)) }
            }
        } label: { Text(model.choice.letter ?? "A-Z") }
            .buttonStyle(TVButtonStyle(on: model.choice.letter != nil))
    }
}

/// A plain grid of posters.
struct TVGrid: View {
    let title: String
    var empty: String?
    let load: @MainActor () async throws -> [Item]
    @Environment(AppModel.self) private var app
    @State private var items: [Item]?
    @State private var failed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 36) {
                if !title.isEmpty { Text(title).font(.system(size: 50, weight: .heavy)) }
                LazyVGrid(columns: .tvPosters, alignment: .leading, spacing: 44) { ForEach(items ?? []) { TVPoster(item: $0) } }
            }
            .padding(.horizontal, TV.side).padding(.top, title.isEmpty ? 20 : 80).padding(.bottom, 80)
        }
        .ignoresSafeArea(edges: title.isEmpty ? [.horizontal, .bottom] : .all)
        .overlay {
            if failed, items == nil { Notice(title: "Can't load this") { Task { await fetch() } } } else if let items { if items.isEmpty { Notice(icon: "tray", title: "Nothing here yet", text: empty) } } else { ProgressView() }
        }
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

/// Watchlist, favorites, collections and requests, in one place.
struct TVMine: View {
    @State var start = Route.watchlist
    @Environment(AppModel.self) private var app
    @State private var everyone = false
    @State private var requests: [SeerrRequest]?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 18) {
                pick("Watchlist", .watchlist)
                pick("Favorites", .favorites)
                pick("Collections", .collections)
                if Seerr.available { pick("Requests", .requests) }
                if start == .requests {
                    Spacer()
                    Button("Everyone's") { everyone.toggle() }.buttonStyle(TVButtonStyle(on: everyone))
                }
            }
            .padding(.horizontal, TV.side).padding(.top, 150)
            .focusSection()
            Group {
                switch start {
                case .favorites: TVGrid(title: "", empty: "Press the heart on a movie or show to keep it here.") { try await Jellyfin.favorites() }
                case .collections: TVGrid(title: "") { try await Jellyfin.collections() }
                case .requests: requestGrid
                default: TVGrid(title: "", empty: "Press the bookmark on a movie or show to keep it here.") { try await Jellyfin.watchlist() }
                }
            }
            .id(start)
            .focusSection()
        }
        .ignoresSafeArea()
    }

    private func pick(_ name: String, _ r: Route) -> some View {
        Button(name) { start = r }.buttonStyle(TVButtonStyle(on: start == r)).accessibilityAddTraits(start == r ? .isSelected : [])
    }

    private var requestGrid: some View {
        ScrollView {
            if app.seerrUser == nil { TVSeerrSignIn() }
            LazyVGrid(columns: .tvPosters, alignment: .leading, spacing: 44) { ForEach(requests ?? []) { TVRequestCard(request: $0, showUser: everyone) } }
                .padding(.horizontal, TV.side).padding(.top, 20).padding(.bottom, 80)
        }
        .overlay { if let r = requests, r.isEmpty { Notice(icon: "tray", title: "No requests yet") } }
        .task(id: "\(everyone)\(app.seerrUser?.id ?? 0)\(app.changes)") {
            guard let me = app.seerrUser else { return }
            if let r = try? await Seerr.requests(user: everyone ? nil : me.id, take: 60) { requests = r }
        }
    }
}

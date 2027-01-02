import SwiftUI

struct LibraryView: View {
    @Environment(AppModel.self) private var app
    @State private var model: LibraryModel

    init(library: Item) { _model = State(initialValue: LibraryModel(library)) }

    private struct Key: Hashable { var choice: LibraryModel.Choice; var changes: Int; var online: Bool }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(model.library.name).font(.title.bold())
                    if model.total > 0 { Text("\(model.total)").foregroundStyle(app.theme.muted) }
                }
                .padding(.horizontal, 16)
                filters
                LazyVGrid(columns: .posters, spacing: 18) {
                    ForEach(model.items) { it in
                        PosterCard(item: it).onAppear { if it.id == model.items.last?.id { Task { await model.more() } } }
                    }
                }
                .padding(.horizontal, 16)
                if model.fetching, !model.items.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            }
            .padding(.vertical, 12)
        }
        .overlay {
            if model.items.isEmpty {
                switch model.state {
                case .busy: ProgressView()
                case .failed: Notice(title: "Can't load this library") { Task { await model.load(app) } }
                case .ready: Notice(icon: "film.stack", title: model.choice == .init(sort: model.choice.sort, unwatched: true) ? "You're all caught up" : "Nothing matches")
                }
            }
        }
        .refreshable { await model.load(app) }
        .task(id: Key(choice: model.choice, changes: app.changes, online: app.online)) { await model.load(app) }
        .task { await model.loadGenres() }
    }

    private var filters: some View {
        @Bindable var model = model
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Menu { Picker("Sort", selection: $model.choice.sort) { ForEach(LibraryModel.Sort.allCases, id: \.self) { Text($0.rawValue) } } } label: { Chip(text: "\(model.choice.sort.rawValue) ▾") }
                Button { model.choice.unwatched.toggle() } label: { Chip(text: "Unwatched", on: model.choice.unwatched) }.accessibilityAddTraits(model.choice.unwatched ? .isSelected : [])
                if !model.genres.isEmpty {
                    Menu {
                        Picker("Genre", selection: $model.choice.genre) {
                            Text("All genres").tag(String?.none)
                            ForEach(model.genres, id: \.self) { Text($0).tag(Optional($0)) }
                        }
                    } label: { Chip(text: model.choice.genre ?? "Genre ▾", on: model.choice.genre != nil) }
                }
                Menu {
                    Picker("Letter", selection: $model.choice.letter) {
                        Text("All letters").tag(String?.none)
                        ForEach(LibraryModel.letters, id: \.self) { Text($0).tag(Optional($0)) }
                    }
                } label: { Chip(text: model.choice.letter ?? "A-Z ▾", on: model.choice.letter != nil) }
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 16)
        }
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

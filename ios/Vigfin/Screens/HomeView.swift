import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var model = HomeModel()

    private var style: String { app.theme.id }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 26) {
                if !model.featured.isEmpty { FeaturedBar(items: model.featured) }
                rows
            }
            .padding(.bottom, 24)
        }
        .overlay {
            if !model.loaded, model.isEmpty { app.online || app.looking ? AnyView(ProgressView()) : AnyView(Notice(icon: "wifi.slash", title: "Can't reach the server", text: "Your downloads are in the Downloads tab.")) }
        }
        .refreshable { await load(featuredToo: true) }
        .task(id: HomeModel.key(app)) { await load(featuredToo: model.featured.isEmpty) }
    }

    @ViewBuilder
    private var rows: some View {
        let merged = model.merged
        switch style {
        case "netflix":
            wide("Continue Watching for \(app.session?.userName ?? "you")", merged, resumes: true)
            top("Top 10 Movies Today", model.topMovies)
            library("movies", "New Movies")
            wide("My List", model.list) { open(.watchlist) }
            library("tvshows", "TV Shows")
            top("Top 10 TV Shows Today", model.topShows)
            because
            FeedRow(feed: .trending, mixed: true)
        case "apple":
            wide("Up Next", merged, resumes: true)
            library("movies", "New Movies", posters: true)
            library("tvshows", "New Episodes & Shows", posters: true)
            top("Top Movies", model.topMovies)
            posters("Watchlist", model.list) { open(.watchlist) }
            because
            FeedRow(feed: .upcoming)
        case "prime":
            wide("Continue watching", merged, resumes: true)
            top("Top 10", model.topMovies)
            library("movies", "Recently added movies")
            library("tvshows", "Recently added TV")
            wide("My Stuff", model.list) { open(.watchlist) }
            because
            FeedRow(feed: .movies)
        default:
            wide("Continue Watching", model.resume, resumes: true)
            wide("Next Up", model.nextUp, resumes: true)
            ForEach(app.libraries) { l in
                wide("Recently Added \(l.name)", model.latest[l.id] ?? []) { open(.library(l)) }
            }
            because
            requestRow
            FeedRow(feed: Feed(title: "Discover Movies", path: Feed.movies.path))
            FeedRow(feed: Feed(title: "Discover TV Shows", path: Feed.shows.path))
        }
    }

    @ViewBuilder
    private func wide(_ title: String, _ items: [Item], resumes: Bool = false, more: (() -> Void)? = nil) -> some View {
        if !items.isEmpty { Row(title: title, width: 236, more: more) { ForEach(items) { WideCard(item: $0, resumes: resumes) } } }
    }

    @ViewBuilder
    private func posters(_ title: String, _ items: [Item], more: (() -> Void)? = nil) -> some View {
        if !items.isEmpty { Row(title: title, more: more) { ForEach(items) { PosterCard(item: $0) } } }
    }

    @ViewBuilder
    private func library(_ kind: String, _ title: String, posters asPosters: Bool = false) -> some View {
        if let l = app.library(kind), let items = model.latest[l.id] {
            if asPosters { posters(title, items) { open(.library(l)) } } else { wide(title, items) { open(.library(l)) } }
        }
    }

    @ViewBuilder
    private func top(_ title: String, _ items: [Item]) -> some View {
        if !items.isEmpty { Row(title: title, width: nil) { ForEach(Array(items.enumerated()), id: \.element.id) { i, it in RankCard(item: it, rank: i + 1) } } }
    }

    private var because: some View { ForEach(model.because) { b in wide(b.title, b.items) } }

    @ViewBuilder
    private var requestRow: some View {
        if !model.requests.isEmpty { Row(title: "My Requests", more: { open(.requests) }) { ForEach(model.requests) { RequestCard(request: $0) } } }
    }

    private func load(featuredToo: Bool) async {
        let classic = style == "vig" || style == "disney"
        await model.load(app, featured: featuredToo, top: !classic, list: !classic, requests: classic)
    }
}

/// The big pictures at the top of Home, changing by themselves until someone swipes.
private struct FeaturedBar: View {
    let items: [Item]
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @Environment(\.horizontalSizeClass) private var size
    @State private var at: String?
    @State private var touched = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(spacing: 0) {
                ForEach(items) { slide($0).containerRelativeFrame(.horizontal) }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $at)
        .frame(height: size == .regular ? 520 : 440)
        .overlay(alignment: .bottom) {
            HStack(spacing: 6) {
                ForEach(items) { Circle().fill(.white.opacity($0.id == (at ?? items.first?.id) ? 1 : 0.3)).frame(width: 6, height: 6) }
            }
            .padding(.bottom, 4)
            .accessibilityHidden(true)
        }
        .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { _ in touched = true })
        .task(id: at) {
            guard !touched, items.count > 1 else { return }
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled, !touched else { return }
            let i = items.firstIndex { $0.id == at } ?? 0
            withAnimation(.easeInOut(duration: 0.6)) { at = items[(i + 1) % items.count].id }
        }
    }

    private func slide(_ it: Item) -> some View {
        Color.clear
            .overlay { Picture(url: Jellyfin.backdrop(it)) }
            .overlay { LinearGradient(stops: [.init(color: .clear, location: 0.3), .init(color: app.theme.background.opacity(0.8), location: 0.72), .init(color: app.theme.background, location: 1)], startPoint: .top, endPoint: .bottom) }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 12) {
                    TitleArt(url: Jellyfin.logo(it), name: it.name)
                    HStack(spacing: 12) {
                        Stars(value: it.communityRating)
                        Text(it.years)
                        if !it.isSeries { Text(it.runtimeText) }
                        if let g = it.genres?.first { Text(g) }
                    }
                    .font(.footnote.weight(.medium)).foregroundStyle(.white.opacity(0.85))
                    HStack(spacing: 10) {
                        Button { it.type == "Movie" ? app.play(it) : open(it) } label: { Label(it.resumeTicks > 0 ? "Resume" : "Play", systemImage: "play.fill") }.buttonStyle(PlayButtonStyle())
                        Button("More info") { open(it) }.buttonStyle(PlayButtonStyle(quiet: true))
                    }
                    .frame(maxWidth: 420)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 22)
            }
            .clipped()
            .contentShape(.rect)
            .onTapGesture { open(it) }
    }
}

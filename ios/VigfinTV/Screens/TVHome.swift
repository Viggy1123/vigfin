import SwiftUI

/// Rows below, and above them the title under focus.
struct TVHome: View {
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var model = HomeModel()
    @State private var spot: Spotlight?
    @State private var next: Spotlight?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Hero(spot: spot ?? (model.resume.first ?? model.nextUp.first ?? model.featured.first).map { .item($0) })
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 44) { rows }.padding(.top, 60).padding(.bottom, 80)
            }
            // rows fade out under the story instead of being cut off
            .mask { LinearGradient(stops: [.init(color: .clear, location: 0.06), .init(color: .black, location: 0.11)], startPoint: .top, endPoint: .bottom).ignoresSafeArea() }
        }
        .ignoresSafeArea()
        .environment(\.onSpot) { next = $0 }
        .task(id: next) {
            // only once focus rests, so running along a row doesn't load a picture per card
            if spot != nil { try? await Task.sleep(for: .milliseconds(260)) }
            if !Task.isCancelled, let next { withAnimation(.easeInOut(duration: 0.3)) { spot = next } }
        }
        .overlay {
            if !model.loaded, model.isEmpty {
                if app.online || app.looking { ProgressView() } else { Notice(icon: "wifi.slash", title: "Can't reach the server", text: "Check that it is on, or change its address in Settings.") { Task { await app.connect() } } }
            }
        }
        .task(id: HomeModel.key(app)) { await model.load(app, featured: model.featured.isEmpty, top: app.theme.id == "netflix" || app.theme.id == "prime", list: true, requests: true) }
    }

    @ViewBuilder
    private var rows: some View {
        wide("Continue Watching", model.resume, resumes: true)
        wide("Next Up", model.nextUp, resumes: true)
        ForEach(app.libraries) { l in
            wide("Recently Added \(l.name)", model.latest[l.id] ?? []) { open(.library(l)) }
        }
        ForEach(model.because) { b in wide(b.title, b.items) }
        posters("Top 10 Movies", model.topMovies)
        posters("Top 10 Shows", model.topShows)
        posters("Watchlist", model.list)
        if model.resume.isEmpty, model.nextUp.isEmpty { wide("Something to watch", model.featured) }
        if !model.requests.isEmpty { TVRow(title: "My Requests") { ForEach(model.requests) { TVRequestCard(request: $0) } } }
        TVFeedRow(feed: Feed(title: "Trending, ready to request", path: Feed.trending.path))
    }

    @ViewBuilder
    private func wide(_ title: String, _ items: [Item], resumes: Bool = false, more: (() -> Void)? = nil) -> some View {
        if !items.isEmpty {
            TVRow(title: title, width: TV.wide) {
                ForEach(items) { TVWide(item: $0, resumes: resumes) }
                if let more, items.count > 7 { TVMore(ratio: 16 / 9, press: more) }
            }
        }
    }

    @ViewBuilder
    private func posters(_ title: String, _ items: [Item]) -> some View {
        if !items.isEmpty { TVRow(title: title) { ForEach(items) { TVPoster(item: $0) } } }
    }
}

/// The title under focus: its picture, name and story.
private struct Hero: View {
    let spot: Spotlight?
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Spacer(minLength: 0)
            switch spot {
            case .item(let it):
                TitleArt(url: Jellyfin.logo(it), name: it.isEpisode ? it.seriesName ?? it.name : it.name, height: 130).id(it.id)
                if it.isEpisode { Text("\(it.episodeLabel) · \(it.name)").font(.system(size: 30, weight: .semibold)).lineLimit(1) }
                TVFacts(parts: it.tvFacts, rating: it.communityRating)
                story(it.overview)
            case .title(let r):
                Text(r.label).font(.system(size: 60, weight: .heavy)).lineLimit(1).minimumScaleFactor(0.6)
                TVFacts(parts: [r.year, r.isShow ? "Series" : "Movie", MediaStatus.label(r.mediaInfo?.status)], rating: r.voteAverage)
                story(r.overview)
            case nil: EmptyView()
            }
        }
        .frame(maxWidth: 900, alignment: .leading)
        .padding(.horizontal, TV.side).padding(.bottom, 26)
        .frame(maxWidth: .infinity, alignment: .leading)
        .frame(height: 530)
        .background { TVBackdrop(url: picture).frame(height: 788).frame(height: 530, alignment: .top) }
        .zIndex(-1)
    }

    private func story(_ text: String?) -> some View {
        Text(text ?? "").font(.system(size: 26)).lineSpacing(4).foregroundStyle(.white.opacity(0.8)).lineLimit(3).frame(height: 108, alignment: .topLeading)
    }

    private var picture: URL? {
        switch spot {
        case .item(let it): Jellyfin.backdrop(it, width: 1920) ?? Jellyfin.landscape(it, width: 1280).art
        case .title(let r): Seerr.picture(r.backdropPath ?? r.posterPath, "w1280")
        case nil: nil
        }
    }
}

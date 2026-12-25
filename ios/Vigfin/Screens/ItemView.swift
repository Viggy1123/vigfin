import SwiftUI

/// A movie, show or episode page.
struct ItemView: View {
    @State var item: Item
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @Environment(\.horizontalSizeClass) private var size
    @State private var start: Item?
    @State private var similar: [Item] = []
    @State private var seasons: [Item] = []
    @State private var season: String?
    @State private var episodes: [Item] = []
    @State private var full = false
    @State private var past = false
    @State private var message: String?

    private var toPlay: Item? { item.isSeries ? start : item }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header.watchPast($past)
                VStack(alignment: .leading, spacing: 16) {
                    facts
                    actions
                    if item.isSeries, let s = start { Text("Next up: \(s.episodeLabel) \(s.name)").font(.subheadline).foregroundStyle(app.theme.muted) }
                    if let t = item.taglines?.first { Text(t).italic().foregroundStyle(app.theme.muted) }
                    if let o = item.overview {
                        Text(o).lineLimit(full ? nil : 5).lineSpacing(3).onTapGesture { withAnimation { full.toggle() } }
                    }
                    MediaFacts(item: item)
                }
                .padding(.horizontal, 16)
                .frame(maxWidth: 760, alignment: .leading)
                if item.isSeries { episodeList }
                cast
                if !similar.isEmpty { Row(title: "More Like This") { ForEach(similar) { PosterCard(item: $0) } } }
                credits.padding(.horizontal, 16)
            }
            .padding(.bottom, 30)
        }
        .pictureBar(item.name, past: past)
        .alert(message ?? "", isPresented: Binding { message != nil } set: { if !$0 { message = nil } }) {}
        .task(id: app.changes) { await load() }
        .task(id: Pick(season: season, changes: app.changes)) { await loadEpisodes() }
    }

    private struct Pick: Hashable { var season: String?; var changes: Int }

    private var header: some View {
        Color.clear
            .frame(height: size == .regular ? 480 : 360)
            .overlay { Picture(url: Jellyfin.backdrop(item) ?? Jellyfin.poster(item, width: 800)) }
            .overlay { LinearGradient(stops: [.init(color: .black.opacity(0.35), location: 0), .init(color: .clear, location: 0.3), .init(color: app.theme.background, location: 1)], startPoint: .top, endPoint: .bottom) }
            .clipped()
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 8) {
                    if item.isEpisode {
                        Button {
                            if let s = item.seriesId { open(Item(id: s, name: item.seriesName ?? "", type: "Series")) }
                        } label: { TitleArt(url: Jellyfin.logo(item), name: item.seriesName ?? "", height: 60) }.buttonStyle(.plain)
                        Text(item.episodeLabel).font(.subheadline.bold()).foregroundStyle(app.theme.muted)
                        Text(item.name).font(.title2.bold())
                    } else {
                        TitleArt(url: Jellyfin.logo(item), name: item.name, height: 110)
                    }
                }
                .padding(.horizontal, 16)
            }
    }

    private var facts: some View {
        FlowRow(spacing: 12) {
            if !item.years.isEmpty { Text(item.years) }
            if !item.isSeries, !item.runtimeText.isEmpty { Text(item.runtimeText) }
            if let r = item.officialRating { Text(r).font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2).overlay { RoundedRectangle(cornerRadius: 5).stroke(app.theme.muted) } }
            Stars(value: item.communityRating)
            if let c = item.criticRating { Text("🍅 \(Int(c))%") }
            if !item.isSeries, item.seconds > 0 { Text("Ends at \(Format.endsAt(seconds: item.seconds - Double(item.resumeTicks) / ticksPerSecond))") }
            if let s = item.mediaSources?.first?.size { Text(Format.size(s)) }
        }
        .font(.subheadline)
        .foregroundStyle(.white.opacity(0.85))
    }

    private var actions: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let p = toPlay {
                Button { app.play(p) } label: {
                    Label(p.resumeTicks > 0 ? "Resume at \(Format.clock(Double(p.resumeTicks) / ticksPerSecond))" : "Play", systemImage: "play.fill")
                }
                .buttonStyle(PlayButtonStyle())
            }
            HStack(spacing: 10) {
                if let p = toPlay, p.resumeTicks > 0 { Button("Play from start", systemImage: "arrow.counterclockwise") { app.play(p, from: 0) } }
                let u = item.userData
                mark("Watched", u?.played == true ? "checkmark.circle.fill" : "checkmark", u?.played == true, Color(0x22C55E)) { try await Jellyfin.setPlayed(item.id, !item.isPlayed) }
                mark("Favorite", u?.isFavorite == true ? "heart.fill" : "heart", u?.isFavorite == true, Color(0xF43F5E)) { try await Jellyfin.setFavorite(item.id, !(u?.isFavorite ?? false)) }
                if !item.isEpisode { mark("Watchlist", u?.likes == true ? "bookmark.fill" : "bookmark", u?.likes == true, Color(0xA78BFA)) { try await Jellyfin.setWatchlist(item.id, !(u?.likes ?? false)) } }
                if item.isSeries { SeasonDownloadButton(episodes: episodes) } else { DownloadButton(item: item) }
            }
            .buttonStyle(RoundButtonStyle())
        }
    }

    private func mark(_ name: String, _ icon: String, _ on: Bool, _ color: Color, _ act: @escaping @MainActor () async throws -> UserData) -> some View {
        Button {
            Task {
                do {
                    item.userData = try await act()
                    app.refresh()
                } catch { message = "That couldn't be saved. Try again in a moment." }
            }
        } label: { Label(name, systemImage: icon) }
            .foregroundStyle(on ? color : .white)
            .accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder
    private var episodeList: some View {
        if !seasons.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(seasons) { s in Button { season = s.id } label: { Chip(text: s.name, on: s.id == season) }.buttonStyle(.plain) }
                    }
                    .padding(.horizontal, 16)
                }
                LazyVStack(spacing: 16) { ForEach(episodes) { EpisodeRow(episode: $0) } }.padding(.horizontal, 16)
            }
        }
    }

    @ViewBuilder
    private var cast: some View {
        let people = (item.people ?? []).filter { $0.type == "Actor" || $0.type == "GuestStar" }.prefix(24)
        if !people.isEmpty {
            Row(title: "Cast", width: 92) {
                ForEach(Array(people.enumerated()), id: \.offset) { _, p in
                    Button { open(.person(id: p.id, name: p.name ?? "")) } label: {
                        VStack(spacing: 5) {
                            Picture(url: p.primaryImageTag.flatMap { Jellyfin.image(p.id, "Primary", tag: $0, width: 240) }, name: p.name?.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined())
                                .frame(width: 84, height: 84).clipShape(.circle)
                            Text(p.name ?? "").font(.caption.weight(.semibold)).lineLimit(1)
                            Text(p.role ?? "").font(.caption2).foregroundStyle(app.theme.muted).lineLimit(1)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private var credits: some View {
        let groups: [(String, [String])] = [
            ("Directors", (item.people ?? []).filter { $0.type == "Director" }.compactMap(\.name)),
            ("Writers", (item.people ?? []).filter { $0.type == "Writer" }.compactMap(\.name)),
            ("Studios", (item.studios ?? []).map(\.name)),
            ("Genres", item.genres ?? []),
        ]
        VStack(alignment: .leading, spacing: 10) {
            ForEach(groups.filter { !$0.1.isEmpty }, id: \.0) { k, v in
                HStack(alignment: .firstTextBaseline) {
                    Text(k).foregroundStyle(app.theme.muted).frame(width: 80, alignment: .leading)
                    Text(v.prefix(6).joined(separator: ", "))
                }
                .font(.subheadline)
            }
        }
    }

    private func load() async {
        // away from the server, a downloaded title still has its page
        if let d = Downloads.shared.entry(item.id) { if !app.online { item = d.item } }
        guard app.online else { return }
        let id = item.id
        if let i = try? await Jellyfin.item(id) { item = i }
        if item.isSeries {
            start = try? await Jellyfin.startEpisode(id)
            if let s = try? await Jellyfin.seasons(id) {
                seasons = s
                // open at the season being watched
                if season == nil { season = s.first { $0.id == start?.seasonId }?.id ?? s.first { ($0.indexNumber ?? 0) > 0 && !$0.isPlayed }?.id ?? s.first?.id }
            }
        }
        if similar.isEmpty, !item.isEpisode { similar = (try? await Jellyfin.similar(id)) ?? [] }
    }

    private func loadEpisodes() async {
        guard let season else { return }
        if let e = try? await Jellyfin.episodes(item.id, season: season), season == self.season { episodes = e }
    }
}

struct EpisodeRow: View {
    let episode: Item
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Button { app.play(episode) } label: {
                Color.clear.aspectRatio(16 / 9, contentMode: .fit).frame(width: 140)
                    .overlay { Picture(url: Jellyfin.still(episode, width: 420)) }
                    .overlay { Image(systemName: "play.fill").padding(9).background(.black.opacity(0.5), in: .circle) }
                    .overlay { Badges(item: episode) }
                    .clipShape(.rect(cornerRadius: min(app.theme.radius, 10)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Play \(episode.name)")
            VStack(alignment: .leading, spacing: 4) {
                Text("\(episode.indexNumber.map { "\($0). " } ?? "")\(episode.name)").font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(episode.runtimeText).font(.caption).foregroundStyle(app.theme.muted)
                Text(episode.overview ?? "").font(.caption).foregroundStyle(app.theme.muted).lineLimit(3)
            }
            Spacer(minLength: 0)
            DownloadButton(item: episode, compact: true)
        }
        .contentShape(.rect)
        .onTapGesture { open(episode) }
        .contextMenu { ItemMenu(item: episode) }
    }
}

struct MediaFacts: View {
    let item: Item
    @Environment(AppModel.self) private var app

    var body: some View {
        if let s = item.mediaSources?.first {
            let audio = s.streams("Audio")
            let subs = s.streams("Subtitle")
            VStack(spacing: 8) {
                fact("Video", s.streams("Video").first?.displayTitle)
                fact("Audio", (audio.first { $0.isDefault == true } ?? audio.first)?.displayTitle)
                fact("Subtitles", subs.isEmpty ? nil : subs.count == 1 ? subs[0].displayTitle : "\(subs.count) tracks")
            }
        }
    }

    @ViewBuilder
    private func fact(_ name: String, _ value: String?) -> some View {
        if let value {
            HStack {
                Text(name).foregroundStyle(app.theme.muted)
                Spacer()
                Text(value).fontWeight(.medium).lineLimit(1)
            }
            .font(.footnote).padding(.horizontal, 14).padding(.vertical, 11)
            .background(app.theme.card, in: .rect(cornerRadius: min(app.theme.radius, 12)))
        }
    }
}

struct PersonView: View {
    let id: String
    let name: String
    @Environment(AppModel.self) private var app
    @State private var person: Item?
    @State private var titles: [Item] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .top, spacing: 16) {
                    Picture(url: person.flatMap { Jellyfin.poster($0, width: 400) }, name: name).frame(width: 120, height: 180).clipShape(.rect(cornerRadius: app.theme.radius))
                    VStack(alignment: .leading, spacing: 8) {
                        Text(name).font(.title2.bold())
                        Text(person?.overview ?? "").font(.footnote).foregroundStyle(app.theme.muted).lineLimit(8)
                    }
                }
                if !titles.isEmpty {
                    Text("In your library").font(.title3.bold())
                    LazyVGrid(columns: .posters, spacing: 18) { ForEach(titles) { PosterCard(item: $0) } }
                }
            }
            .padding(16)
        }
        .navigationTitle(name)
        .task {
            person = try? await Jellyfin.item(id)
            titles = (try? await Jellyfin.titles(with: id)) ?? []
        }
    }
}

/// Puts its parts next to each other and starts a new line when one doesn't fit.
struct FlowRow: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let rows = place(subviews, proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? rows.width, height: rows.height)
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        for (v, p) in zip(subviews, place(subviews, bounds.width).points) { v.place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), anchor: .leading, proposal: .unspecified) }
    }

    /// Points are the middle of each part's left side, so parts of different heights line up.
    private func place(_ views: Subviews, _ width: CGFloat) -> (points: [CGPoint], width: CGFloat, height: CGFloat) {
        var points: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, widest: CGFloat = 0
        let sizes = views.map { $0.sizeThatFits(.unspecified) }
        let line = sizes.map(\.height).max() ?? 0
        for s in sizes {
            if x > 0, x + s.width > width {
                x = 0
                y += line + 6
            }
            points.append(CGPoint(x: x, y: y + line / 2))
            x += s.width + (s.width > 0 ? spacing : 0)
            widest = max(widest, x - spacing)
        }
        return (points, widest, y + line)
    }
}

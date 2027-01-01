import SwiftUI

/// A movie, show or episode page.
struct TVItem: View {
    @State var item: Item
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var start: Item?
    @State private var similar: [Item] = []
    @State private var seasons: [Item] = []
    @State private var season: String?
    @State private var episodes: [Item] = []
    @State private var reading = false
    @State private var failed = false
    @FocusState private var onPlay: Bool

    private var toPlay: Item? { item.isSeries ? start : item }

    var body: some View {
        ZStack {
            TVBackdrop(url: Jellyfin.backdrop(item, width: 1920) ?? Jellyfin.poster(item, width: 1200))
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 48) {
                    top
                    if item.isSeries { episodeList }
                    cast
                    if !similar.isEmpty { TVRow(title: "More Like This") { ForEach(similar) { TVPoster(item: $0) } } }
                    credits
                }
                .padding(.top, 150).padding(.bottom, 80)
            }
            .ignoresSafeArea()
        }
        .alert("That couldn't be saved. Try again in a moment.", isPresented: $failed) {}
        .alert(item.name, isPresented: $reading) { Button("Done") {} } message: { Text(item.overview ?? "") }
        .task(id: app.changes) { await load() }
        .task(id: Pick(season: season, changes: app.changes)) { await loadEpisodes() }
    }

    private struct Pick: Hashable { var season: String?; var changes: Int }

    private var top: some View {
        VStack(alignment: .leading, spacing: 22) {
            TitleArt(url: Jellyfin.logo(item), name: item.isEpisode ? item.seriesName ?? "" : item.name, height: 170).frame(minHeight: 120, alignment: .bottomLeading)
            if item.isEpisode { Text("\(item.episodeLabel) · \(item.name)").font(.system(size: 38, weight: .bold)).lineLimit(1) }
            TVFacts(parts: item.tvFacts + [item.criticRating.map { "🍅 \(Int($0))%" } ?? "", ends], rating: item.communityRating)
            if let o = item.overview {
                Button { reading = true } label: { Story(text: o) }.buttonStyle(CardStyle()).accessibilityLabel("Story")
            }
            actions
            if item.isSeries, let s = start { Text("Next up: \(s.episodeLabel) \(s.name)").font(.system(size: 25)).foregroundStyle(app.theme.muted) }
            if let s = item.mediaSources?.first {
                Text([s.streams("Video").first?.displayTitle, s.streams("Audio").first?.displayTitle, Format.size(s.size)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "  ·  "))
                    .font(.system(size: 22)).foregroundStyle(app.theme.muted).lineLimit(1)
            }
        }
        .frame(maxWidth: 1000, alignment: .leading)
        .padding(.horizontal, TV.side)
        .frame(maxWidth: .infinity, alignment: .leading)
        .focusSection()
    }

    private var ends: String {
        item.isSeries || item.seconds <= 0 ? "" : "Ends at \(Format.endsAt(seconds: item.seconds - Double(item.resumeTicks) / ticksPerSecond))"
    }

    private struct Story: View {
        let text: String
        @Environment(\.isFocused) private var focused
        var body: some View {
            Text(text).font(.system(size: 27)).lineSpacing(5).lineLimit(4).multilineTextAlignment(.leading).foregroundStyle(.white.opacity(focused ? 1 : 0.85))
                .padding(16).background(.white.opacity(focused ? 0.16 : 0), in: .rect(cornerRadius: 14)).padding(-16)
        }
    }

    private var actions: some View {
        HStack(spacing: 20) {
            if let p = toPlay {
                Button { app.play(p) } label: {
                    Label(p.resumeTicks > 0 ? "Resume at \(Format.clock(Double(p.resumeTicks) / ticksPerSecond))" : "Play", systemImage: "play.fill")
                }
                .buttonStyle(TVButtonStyle(on: true))
                .focused($onPlay)
                .onAppear { onPlay = true }
                if p.resumeTicks > 0 { Button("Play from start", systemImage: "arrow.counterclockwise") { app.play(p, from: 0) }.labelStyle(.iconOnly).buttonStyle(TVButtonStyle(round: true)) }
            }
            let u = item.userData
            mark("Watched", u?.played == true ? "checkmark.circle.fill" : "checkmark", u?.played == true) { try await Jellyfin.setPlayed(item.id, !item.isPlayed) }
            mark("Favorite", u?.isFavorite == true ? "heart.fill" : "heart", u?.isFavorite == true) { try await Jellyfin.setFavorite(item.id, !(u?.isFavorite ?? false)) }
            if item.isEpisode {
                if let s = item.seriesId { Button("Go to show") { open(Item(id: s, name: item.seriesName ?? "", type: "Series")) }.buttonStyle(TVButtonStyle()) }
            } else {
                mark("Watchlist", u?.likes == true ? "bookmark.fill" : "bookmark", u?.likes == true) { try await Jellyfin.setWatchlist(item.id, !(u?.likes ?? false)) }
            }
        }
    }

    private func mark(_ name: String, _ icon: String, _ on: Bool, _ act: @escaping @MainActor () async throws -> UserData) -> some View {
        Button {
            Task {
                do {
                    item.userData = try await act()
                    app.refresh()
                } catch { failed = true }
            }
        } label: { Label(name, systemImage: icon).labelStyle(.iconOnly) }
            .buttonStyle(TVButtonStyle(on: on, round: true))
            .accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder
    private var episodeList: some View {
        if !seasons.isEmpty {
            VStack(alignment: .leading, spacing: 30) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 18) {
                        ForEach(seasons) { s in Button(s.name) { season = s.id }.buttonStyle(TVButtonStyle(on: s.id == season)) }
                    }
                    .padding(.horizontal, TV.side)
                }
                .scrollClipDisabled()
                .focusSection()
                ScrollViewReader { scroll in
                    ScrollView(.horizontal, showsIndicators: false) {
                        LazyHStack(alignment: .top, spacing: 36) { ForEach(episodes) { TVEpisode(episode: $0).frame(width: TV.wide) } }.padding(.horizontal, TV.side)
                    }
                    .scrollClipDisabled()
                    // start at the episode being watched
                    .onChange(of: episodes.map(\.id)) { if let id = start?.id, episodes.contains(where: { $0.id == id }) { scroll.scrollTo(id, anchor: .center) } }
                }
                .focusSection()
            }
        }
    }

    @ViewBuilder
    private var cast: some View {
        let people = (item.people ?? []).filter { $0.type == "Actor" || $0.type == "GuestStar" }.prefix(24)
        if !people.isEmpty {
            TVRow(title: "Cast", width: 190) {
                ForEach(Array(people.enumerated()), id: \.offset) { _, p in
                    TVFace(name: p.name ?? "", role: p.role ?? "", url: p.primaryImageTag.flatMap { Jellyfin.image(p.id, "Primary", tag: $0, width: 300) }) { open(.person(id: p.id, name: p.name ?? "")) }
                }
            }
        }
    }

    @ViewBuilder
    private var credits: some View {
        let people = item.people ?? []
        let groups: [(String, [String])] = [("Directors", people.filter { $0.type == "Director" }.compactMap(\.name)), ("Writers", people.filter { $0.type == "Writer" }.compactMap(\.name)), ("Studios", (item.studios ?? []).map(\.name))]
        VStack(alignment: .leading, spacing: 12) {
            ForEach(groups.filter { !$0.1.isEmpty }, id: \.0) { k, v in
                HStack(alignment: .firstTextBaseline) {
                    Text(k).foregroundStyle(app.theme.muted).frame(width: 180, alignment: .leading)
                    Text(v.prefix(6).joined(separator: ", "))
                }
                .font(.system(size: 25))
            }
        }
        .padding(.horizontal, TV.side)
    }

    private func load() async {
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

struct TVEpisode: View {
    let episode: Item
    var playing = false
    var press: (() -> Void)?
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open

    var body: some View {
        Button { if let press { press() } else { app.play(episode) } } label: {
            VStack(alignment: .leading, spacing: 8) {
                Face(url: Jellyfin.still(episode, width: 800), ratio: 16 / 9) { Badges(item: episode) }
                Caption(title: "\(episode.indexNumber.map { "\($0). " } ?? "")\(episode.name)", text: playing ? "Playing" : episode.runtimeText)
                if press == nil { Text(episode.overview ?? "").font(.system(size: 21)).foregroundStyle(app.theme.muted).lineLimit(3).multilineTextAlignment(.leading) }
            }
        }
        .buttonStyle(CardStyle())
        .contextMenu {
            Button("Open page", systemImage: "info.circle") { open(episode) }
            ItemMenu(item: episode)
        }
        .accessibilityLabel(episode.name)
    }
}

struct TVPerson: View {
    let id: String
    let name: String
    @Environment(AppModel.self) private var app
    @State private var person: Item?
    @State private var titles: [Item] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 40) {
                HStack(alignment: .top, spacing: 40) {
                    Picture(url: person.flatMap { Jellyfin.poster($0, width: 500) }, name: name).frame(width: 240, height: 360).clipShape(.rect(cornerRadius: app.theme.radius * 1.3))
                    VStack(alignment: .leading, spacing: 18) {
                        Text(name).font(.system(size: 54, weight: .heavy))
                        Text(person?.overview ?? "").font(.system(size: 25)).lineSpacing(4).foregroundStyle(app.theme.muted).lineLimit(8)
                    }
                }
                LazyVGrid(columns: .tvPosters, alignment: .leading, spacing: 44) { ForEach(titles) { TVPoster(item: $0) } }.focusSection()
            }
            .padding(.horizontal, TV.side).padding(.vertical, 80)
        }
        .ignoresSafeArea()
        .task {
            person = try? await Jellyfin.item(id)
            titles = (try? await Jellyfin.titles(with: id)) ?? []
        }
    }
}

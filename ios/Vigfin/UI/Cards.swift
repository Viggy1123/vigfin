import SwiftUI

struct Badges: View {
    let item: Item
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            Color.clear
            if item.isPlayed {
                Image(systemName: "checkmark").font(.system(size: 10, weight: .black)).foregroundStyle(.white).padding(6).background(Color(0x16A34A), in: .circle)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).padding(6).accessibilityLabel("Watched")
            } else if let n = item.userData?.unplayedItemCount, n > 0 {
                Text(n > 99 ? "99+" : "\(n)").font(.caption2.weight(.bold)).foregroundStyle(.white).padding(.horizontal, 7).padding(.vertical, 3)
                    .background(app.theme.id == "vig" ? Color(0x3B82F6) : app.theme.fills[0].opacity(0.95), in: .capsule)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing).padding(6)
            }
            if let p = item.progress { ProgressLine(value: p).frame(maxHeight: .infinity, alignment: .bottom) }
        }
    }
}

struct ProgressLine: View {
    let value: Double
    @Environment(AppModel.self) private var app
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Rectangle().fill(.black.opacity(0.55))
                Rectangle().fill(app.theme.fill).frame(width: g.size.width * value)
            }
        }
        .frame(height: 4)
    }
}

struct Stars: View {
    let value: Double?
    var body: some View {
        if let value, value > 0 {
            HStack(spacing: 3) {
                Image(systemName: "star.fill").foregroundStyle(Color(0xFACC15)).font(.system(size: 9))
                Text(String(format: "%.1f", value))
            }
        }
    }
}

private struct CardButton: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label.scaleEffect(c.isPressed ? 0.96 : 1).animation(.easeOut(duration: 0.12), value: c.isPressed)
    }
}

struct PosterCard: View {
    let item: Item
    @Environment(\.open) private var open
    @Environment(AppModel.self) private var app

    var body: some View {
        Button { open(item) } label: {
            VStack(alignment: .leading, spacing: 5) {
                Color.clear.aspectRatio(2 / 3, contentMode: .fit)
                    .overlay { Picture(url: Jellyfin.poster(item), name: item.name) }
                    .overlay { Badges(item: item) }
                    .clipShape(.rect(cornerRadius: app.theme.radius))
                Text(item.name).font(.footnote.weight(.semibold)).lineLimit(1)
                HStack {
                    Text(item.isEpisode ? item.seriesName ?? "" : item.years).lineLimit(1)
                    Spacer(minLength: 4)
                    Stars(value: item.communityRating)
                }
                .font(.caption2).foregroundStyle(app.theme.muted)
            }
            .contentShape(.rect)
        }
        .buttonStyle(CardButton())
        .contextMenu { ItemMenu(item: item) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.name)
        .accessibilityAddTraits(.isButton)
    }
}

struct WideCard: View {
    let item: Item
    /// In Continue Watching a tap goes on watching; elsewhere it opens the page.
    var resumes = false
    @Environment(\.open) private var open
    @Environment(AppModel.self) private var app

    var body: some View {
        let art = Jellyfin.landscape(item)
        let title = item.isEpisode ? item.seriesName ?? item.name : item.name
        Button { resumes ? app.play(item) : open(item) } label: {
            VStack(alignment: .leading, spacing: 5) {
                Color.clear.aspectRatio(16 / 9, contentMode: .fit)
                    .overlay { Picture(url: art.art) }
                    .overlay(alignment: .bottomLeading) {
                        if art.needsTitle {
                            Text(title).font(.headline).shadow(radius: 4).lineLimit(2).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                                .background(LinearGradient(colors: [.clear, .black.opacity(0.75)], startPoint: .top, endPoint: .bottom))
                        }
                    }
                    .overlay { Badges(item: item) }
                    .clipShape(.rect(cornerRadius: app.theme.radius))
                Text(title).font(.footnote.weight(.semibold)).lineLimit(1)
                Text(subtitle).font(.caption2).foregroundStyle(app.theme.muted).lineLimit(1)
            }
            .contentShape(.rect)
        }
        .buttonStyle(CardButton())
        .contextMenu {
            if resumes { Button("Open page", systemImage: "info.circle") { open(item) } }
            ItemMenu(item: item, inResume: resumes)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.fullTitle)
        .accessibilityAddTraits(.isButton)
    }

    private var subtitle: String {
        if item.isEpisode { return "\(item.episodeLabel) · \(item.name)" }
        if item.resumeTicks > 0, let total = item.runTimeTicks { return "\(max(1, Int(Double(total - item.resumeTicks) / ticksPerSecond / 60))) min left" }
        return item.years
    }
}

/// Big number beside a poster, for Top 10 rows.
struct RankCard: View {
    let item: Item
    let rank: Int
    var body: some View {
        HStack(alignment: .bottom, spacing: -14) {
            Text("\(rank)").font(.system(size: 96, weight: .black)).tracking(-8).foregroundStyle(.white.opacity(0.18)).padding(.bottom, 24).accessibilityHidden(true)
            PosterCard(item: item).frame(width: 118)
        }
    }
}

struct TitleCard: View {
    let result: SeerrResult
    var mixed = false
    @Environment(\.open) private var open
    @Environment(AppModel.self) private var app

    var body: some View {
        Button { open(.title(type: result.mediaType ?? "movie", id: result.id, name: result.label)) } label: {
            VStack(alignment: .leading, spacing: 5) {
                Color.clear.aspectRatio(2 / 3, contentMode: .fit)
                    .overlay { Picture(url: Seerr.picture(result.posterPath), name: result.label) }
                    .overlay(alignment: .topTrailing) {
                        if MediaStatus.onServer(result.mediaInfo?.status) { mark("checkmark", Color(0x16A34A)) } else if MediaStatus.requested(result.mediaInfo?.status) { mark("clock", Color(0xD97706)) }
                    }
                    .overlay(alignment: .topLeading) {
                        if mixed {
                            Text(result.isShow ? "SERIES" : "MOVIE").font(.system(size: 9, weight: .bold)).padding(.horizontal, 7).padding(.vertical, 3)
                                .background(result.isShow ? Color(0x7C3AED) : Color(0x2563EB), in: .capsule).padding(6)
                        }
                    }
                    .clipShape(.rect(cornerRadius: app.theme.radius))
                Text(result.label).font(.footnote.weight(.semibold)).lineLimit(1)
                HStack {
                    Text(result.year)
                    Spacer(minLength: 4)
                    Stars(value: result.voteAverage)
                }
                .font(.caption2).foregroundStyle(app.theme.muted)
            }
            .contentShape(.rect)
        }
        .buttonStyle(CardButton())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(result.label)
        .accessibilityAddTraits(.isButton)
    }

    private func mark(_ icon: String, _ color: Color) -> some View {
        Image(systemName: icon).font(.system(size: 10, weight: .black)).foregroundStyle(.white).padding(6).background(color, in: .circle).padding(6)
    }
}

/// What a long press on a card offers.
struct ItemMenu: View {
    let item: Item
    var inResume = false
    @Environment(AppModel.self) private var app

    var body: some View {
        if ["Movie", "Episode"].contains(item.type) {
            Button(item.resumeTicks > 0 ? "Resume" : "Play", systemImage: "play.fill") { app.play(item) }
            if item.resumeTicks > 0 { Button("Play from start", systemImage: "arrow.counterclockwise") { app.play(item, from: 0) } }
            DownloadMenu(item: item)
        }
        if item.type != "BoxSet" && item.type != "Person" {
            Button(item.isPlayed ? "Mark unwatched" : "Mark watched", systemImage: "checkmark") { mark { try await Jellyfin.setPlayed(item.id, !item.isPlayed) } }
        }
        let fav = item.userData?.isFavorite ?? false
        Button(fav ? "Remove from favorites" : "Add to favorites", systemImage: fav ? "heart.slash" : "heart") { mark { try await Jellyfin.setFavorite(item.id, !fav) } }
        if ["Movie", "Series"].contains(item.type) {
            let listed = item.userData?.likes ?? false
            Button(listed ? "Remove from watchlist" : "Add to watchlist", systemImage: listed ? "bookmark.slash" : "bookmark") { mark { try await Jellyfin.setWatchlist(item.id, !listed) } }
        }
        if inResume {
            Button("Remove from Continue Watching", systemImage: "xmark") {
                mark {
                    try await Jellyfin.setUserData(item.id, ["PlaybackPositionTicks": 0])
                    return UserData()
                }
            }
        }
    }

    private func mark(_ act: @escaping @MainActor () async throws -> UserData) {
        Task {
            if (try? await act()) != nil { app.refresh() }
        }
    }
}

/// A titled row that scrolls sideways.
struct Row<Content: View>: View {
    let title: String
    var width: CGFloat? = 122
    var more: (() -> Void)?
    @ViewBuilder let content: Content
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Group {
                if let more { Button(action: more) { heading }.buttonStyle(.plain) } else { heading }
            }
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, 16)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: app.theme.gap) {
                    content.frame(width: width)
                }
                .padding(.horizontal, 16)
            }
        }
    }

    private var heading: some View {
        HStack(spacing: 9) {
            if let c = app.theme.rowMark { RoundedRectangle(cornerRadius: 2).fill(c).frame(width: 4, height: 18) }
            Text(title).font(.system(size: 19, weight: .bold)).lineLimit(1)
            if more != nil { Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(app.theme.muted) }
        }
    }
}

struct Chip: View {
    let text: String
    var on = false
    @Environment(AppModel.self) private var app
    var body: some View {
        Text(text).font(.subheadline.weight(.medium)).lineLimit(1).padding(.horizontal, 14).padding(.vertical, 7)
            .foregroundStyle(on ? .black : .white)
            .background(on ? .white : app.theme.card, in: .capsule)
            .overlay { Capsule().stroke(on ? .clear : app.theme.line) }
    }
}

/// Shown while something loads, when it failed, or when there is nothing.
struct Notice: View {
    var icon = "exclamationmark.triangle"
    let title: String
    var text: String?
    var retry: (() -> Void)?
    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: icon)
        } description: {
            if let text { Text(text) }
        } actions: {
            if let retry { Button("Try again", action: retry).buttonStyle(.bordered) }
        }
    }
}

extension Array where Element == GridItem {
    static var posters: [GridItem] { [GridItem(.adaptive(minimum: 104, maximum: 170), spacing: 14, alignment: .top)] }
}

import SwiftUI

enum TV {
    /// Distance to the left and right edge of the screen.
    static let side: CGFloat = 80
    static let poster: CGFloat = 220
    static let wide: CGFloat = 400
}

/// Tells Home which title is under focus, so its picture and story show on top.
private struct FocusedKey: EnvironmentKey { static let defaultValue: @MainActor (Spotlight) -> Void = { _ in } }
extension EnvironmentValues {
    var onSpot: @MainActor (Spotlight) -> Void {
        get { self[FocusedKey.self] }
        set { self[FocusedKey.self] = newValue }
    }
}

enum Spotlight: Hashable { case item(Item), title(SeerrResult) }

/// Cards grow a little under focus. The ring is drawn by Face, around the picture only.
struct CardStyle: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View { Grow(pressed: c.isPressed) { c.label } }

    private struct Grow<L: View>: View {
        let pressed: Bool
        @ViewBuilder let label: L
        @Environment(\.isFocused) private var focused
        var body: some View {
            label.scaleEffect(pressed ? 1.02 : focused ? 1.08 : 1).zIndex(focused ? 1 : 0)
                .animation(.easeOut(duration: 0.16), value: focused).animation(.easeOut(duration: 0.1), value: pressed)
        }
    }
}

/// A card's picture.
struct Face<Marks: View>: View {
    let url: URL?
    var name: String?
    var ratio: CGFloat = 2 / 3
    var spot: Spotlight?
    @ViewBuilder var marks: Marks
    @Environment(AppModel.self) private var app
    @Environment(\.isFocused) private var focused
    @Environment(\.onSpot) private var onSpot

    var body: some View {
        Color.clear.aspectRatio(ratio, contentMode: .fit)
            .overlay { Picture(url: url, name: name) }
            .overlay { marks }
            .clipShape(.rect(cornerRadius: radius))
            .overlay { RoundedRectangle(cornerRadius: radius + 4).stroke(.white, lineWidth: 5).padding(-5).opacity(focused ? 1 : 0) }
            .shadow(color: .black.opacity(focused ? 0.6 : 0), radius: 24, y: 14)
            .onChange(of: focused, initial: true) { if focused, let spot { onSpot(spot) } }
    }

    private var radius: CGFloat { app.theme.radius * 1.3 }
}

/// The lines under a card's picture.
struct Caption: View {
    let title: String
    var text = ""
    var rating: Double?
    @Environment(AppModel.self) private var app
    @Environment(\.isFocused) private var focused

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.system(size: 25, weight: .semibold)).lineLimit(1).foregroundStyle(focused ? .white : .white.opacity(0.85))
            HStack {
                Text(text).lineLimit(1)
                Spacer(minLength: 4)
                Stars(value: rating)
            }
            .font(.system(size: 21)).foregroundStyle(app.theme.muted)
        }
        .padding(.top, 8)
    }
}

struct TVPoster: View {
    let item: Item
    @Environment(\.open) private var open

    var body: some View {
        Button { open(item) } label: {
            VStack(alignment: .leading, spacing: 8) {
                Face(url: Jellyfin.poster(item, width: 480), name: item.name, spot: .item(item)) { Badges(item: item) }
                Caption(title: item.name, text: item.isEpisode ? item.seriesName ?? "" : item.years, rating: item.communityRating)
            }
        }
        .buttonStyle(CardStyle())
        .contextMenu { ItemMenu(item: item) }
        .accessibilityLabel(item.name)
    }
}

struct TVWide: View {
    let item: Item
    /// In Continue Watching a press goes on watching; elsewhere it opens the page.
    var resumes = false
    @Environment(\.open) private var open
    @Environment(AppModel.self) private var app

    var body: some View {
        let art = Jellyfin.landscape(item, width: 800)
        let title = item.isEpisode ? item.seriesName ?? item.name : item.name
        Button { resumes ? app.play(item) : open(item) } label: {
            VStack(alignment: .leading, spacing: 8) {
                Face(url: art.art, ratio: 16 / 9, spot: .item(item)) {
                    ZStack {
                        if art.needsTitle {
                            Text(title).font(.system(size: 30, weight: .bold)).shadow(radius: 6).lineLimit(2).padding(18).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                                .background(LinearGradient(colors: [.clear, .black.opacity(0.75)], startPoint: .center, endPoint: .bottom))
                        }
                        Badges(item: item)
                    }
                }
                Caption(title: title, text: subtitle)
            }
        }
        .buttonStyle(CardStyle())
        .contextMenu {
            if resumes { Button("Open page", systemImage: "info.circle") { open(item) } }
            ItemMenu(item: item, inResume: resumes)
        }
        .accessibilityLabel(item.fullTitle)
    }

    private var subtitle: String {
        if item.isEpisode { return "\(item.episodeLabel) · \(item.name)" }
        if item.resumeTicks > 0, let total = item.runTimeTicks { return "\(max(1, Int(Double(total - item.resumeTicks) / ticksPerSecond / 60))) min left" }
        return item.years
    }
}

/// A title from Seerr, on the server or not.
struct TVTitleCard: View {
    let result: SeerrResult
    var note: String?
    @Environment(\.open) private var open

    var body: some View {
        Button { open(.title(type: result.mediaType ?? "movie", id: result.id, name: result.label)) } label: {
            VStack(alignment: .leading, spacing: 8) {
                Face(url: Seerr.picture(result.posterPath), name: result.label, spot: .title(result)) {
                    ZStack {
                        if MediaStatus.onServer(result.mediaInfo?.status) { mark("checkmark", Color(0x16A34A)) } else if MediaStatus.requested(result.mediaInfo?.status) { mark("clock", Color(0xD97706)) }
                        if let note {
                            Text(note).font(.system(size: 18, weight: .bold)).lineLimit(1).padding(.horizontal, 12).padding(.vertical, 6).background(.black.opacity(0.75), in: .capsule)
                                .padding(10).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                        }
                    }
                }
                Caption(title: result.label, text: result.year, rating: result.voteAverage)
            }
        }
        .buttonStyle(CardStyle())
        .accessibilityLabel(result.label)
    }

    private func mark(_ icon: String, _ color: Color) -> some View {
        Image(systemName: icon).font(.system(size: 18, weight: .black)).foregroundStyle(.white).padding(11).background(color, in: .circle).padding(10)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
    }
}

/// A request only carries a number, so each card looks up its own title.
struct TVRequestCard: View {
    let request: SeerrRequest
    var showUser = false
    @State private var details: SeerrDetails?

    var body: some View {
        let who = showUser ? request.requestedBy?.displayName ?? request.requestedBy?.jellyfinUsername : nil
        TVTitleCard(result: SeerrResult(id: request.media.tmdbId ?? 0, mediaType: request.media.mediaType ?? request.type, title: details?.label ?? " ", posterPath: details?.posterPath, backdropPath: details?.backdropPath,
                                        overview: details?.overview, releaseDate: details?.year, voteAverage: details?.voteAverage, mediaInfo: request.media),
                    note: [request.statusLabel, who].compactMap { $0 }.joined(separator: " · "))
            .task { if details == nil, let id = request.media.tmdbId { details = try? await Seerr.details(request.media.mediaType ?? request.type, id) } }
    }
}

struct TVFace: View {
    let name: String
    let role: String
    let url: URL?
    var press: (() -> Void)?

    var body: some View {
        Button { press?() } label: { Inner(name: name, role: role, url: url) }.buttonStyle(CardStyle()).accessibilityLabel(name)
    }

    private struct Inner: View {
        let name: String
        let role: String
        let url: URL?
        @Environment(\.isFocused) private var focused
        @Environment(AppModel.self) private var app
        var body: some View {
            VStack(spacing: 8) {
                Picture(url: url, name: name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined()).frame(width: 150, height: 150).clipShape(.circle)
                    .overlay { Circle().stroke(.white, lineWidth: 5).opacity(focused ? 1 : 0) }
                Text(name).font(.system(size: 22, weight: .semibold)).lineLimit(1)
                Text(role).font(.system(size: 19)).foregroundStyle(app.theme.muted).lineLimit(1)
            }
        }
    }
}

/// A titled row that runs sideways.
struct TVRow<Content: View>: View {
    let title: String
    var width: CGFloat = TV.poster
    @ViewBuilder let content: Content
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 14) {
                if let c = app.theme.rowMark { RoundedRectangle(cornerRadius: 3).fill(c).frame(width: 7, height: 30) }
                Text(title).font(.system(size: 34, weight: .bold)).lineLimit(1)
            }
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, TV.side)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 36) { content.frame(width: width) }.padding(.horizontal, TV.side)
            }
            .scrollClipDisabled()
        }
        .focusSection()
    }
}

/// The last card of a row, leading to everything in it.
struct TVMore: View {
    var ratio: CGFloat = 2 / 3
    let press: () -> Void
    @Environment(AppModel.self) private var app
    var body: some View {
        Button(action: press) {
            Face(url: nil, ratio: ratio) {
                VStack(spacing: 12) {
                    Image(systemName: "chevron.right.circle").font(.system(size: 44))
                    Text("See all").font(.system(size: 25, weight: .semibold))
                }
                .foregroundStyle(app.theme.muted)
            }
        }
        .buttonStyle(CardStyle())
    }
}

/// Buttons: see-through until focused, then white. `on` marks the chosen one of a group.
struct TVButtonStyle: ButtonStyle {
    var on = false
    var round = false
    func makeBody(configuration c: Configuration) -> some View { Look(on: on, round: round, pressed: c.isPressed) { c.label } }

    private struct Look<L: View>: View {
        let on: Bool
        let round: Bool
        let pressed: Bool
        @ViewBuilder let label: L
        @Environment(\.isFocused) private var focused
        @Environment(\.isEnabled) private var enabled
        @Environment(AppModel.self) private var app

        var body: some View {
            label.font(.system(size: 28, weight: .semibold)).lineLimit(1)
                .padding(.horizontal, round ? 0 : 34).frame(minWidth: 68, minHeight: 68)
                .foregroundStyle(focused ? .black : .white)
                .background(focused ? AnyShapeStyle(.white) : on ? AnyShapeStyle(app.theme.fill) : AnyShapeStyle(.white.opacity(0.14)), in: .rect(cornerRadius: round ? 34 : min(app.theme.buttonRadius * 1.4, 34)))
                .scaleEffect(pressed ? 1 : focused ? 1.06 : 1).opacity(enabled ? 1 : 0.5)
                .animation(.easeOut(duration: 0.14), value: focused)
        }
    }
}

/// The picture behind a page, fading into the background on the left and at the bottom.
struct TVBackdrop: View {
    let url: URL?
    @Environment(AppModel.self) private var app
    var body: some View {
        let bg = app.theme.background
        Picture(url: url).id(url)
            .frame(width: 1400, height: 788).clipped()
            .overlay { LinearGradient(stops: [.init(color: bg, location: 0), .init(color: bg.opacity(0.7), location: 0.25), .init(color: bg.opacity(0), location: 0.6)], startPoint: .leading, endPoint: .trailing) }
            .overlay { LinearGradient(stops: [.init(color: bg.opacity(0), location: 0.45), .init(color: bg, location: 1)], startPoint: .top, endPoint: .bottom) }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            .ignoresSafeArea()
            .accessibilityHidden(true)
    }
}

/// Year, length, rating and so on, in one line.
struct TVFacts: View {
    let parts: [String]
    var rating: Double?
    var body: some View {
        HStack(spacing: 22) {
            Stars(value: rating)
            ForEach(parts.filter { !$0.isEmpty }, id: \.self) { Text($0) }
        }
        .font(.system(size: 27, weight: .medium)).foregroundStyle(.white.opacity(0.85))
    }
}

extension Item {
    var tvFacts: [String] { [years, isSeries ? "" : runtimeText, officialRating ?? "", (genres ?? []).prefix(2).joined(separator: ", ")] }
}

extension Array where Element == GridItem {
    static var tvPosters: [GridItem] { Array(repeating: GridItem(.fixed(TV.poster), spacing: 36, alignment: .top), count: 7) }
}

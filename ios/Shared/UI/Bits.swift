import SwiftUI

struct Badges: View {
    let item: Item
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            Color.clear
            if item.isPlayed {
                Image(systemName: "checkmark").font(.system(size: 10 * Look.scale, weight: .black)).foregroundStyle(.white).padding(6 * Look.scale).background(Color(0x16A34A), in: .circle)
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
        .frame(height: 4 * Look.scale)
    }
}

struct Stars: View {
    let value: Double?
    var body: some View {
        if let value, value > 0 {
            HStack(spacing: 3) {
                Image(systemName: "star.fill").foregroundStyle(Color(0xFACC15)).font(.system(size: 9 * Look.scale))
                Text(String(format: "%.1f", value))
            }
        }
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
            #if os(iOS)
            DownloadMenu(item: item)
            #endif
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

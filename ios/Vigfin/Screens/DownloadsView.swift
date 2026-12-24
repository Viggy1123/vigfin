import SwiftUI

struct DownloadsView: View {
    @Environment(AppModel.self) private var app
    @Environment(Downloads.self) private var downloads

    private var movies: [Download] { downloads.mine.filter { !$0.item.isEpisode } }
    private var shows: [(name: String, episodes: [Download])] {
        Dictionary(grouping: downloads.mine.filter(\.item.isEpisode), by: { $0.item.seriesName ?? "" })
            .map { ($0.key, $0.value.sorted { Downloads.order($0.item, $1.item) }) }.sorted { $0.name < $1.name }
    }

    var body: some View {
        List {
            if !movies.isEmpty { Section("Movies") { ForEach(movies) { DownloadRow(download: $0) } } }
            ForEach(shows, id: \.name) { s in Section(s.name) { ForEach(s.episodes) { DownloadRow(download: $0) } } }
            if !downloads.mine.isEmpty {
                Text("\(Format.size(downloads.mine.reduce(0) { $0 + $1.size })) used on this device").font(.footnote).foregroundStyle(.secondary).listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .overlay {
            if downloads.mine.isEmpty { Notice(icon: "arrow.down.circle", title: "No downloads", text: "Press the download button on a movie or episode to watch it without a connection.") }
        }
        .navigationTitle("Downloads")
    }
}

private struct DownloadRow: View {
    let download: Download
    @Environment(AppModel.self) private var app
    @Environment(Downloads.self) private var downloads

    var body: some View {
        let d = download
        Button { if d.state == .done { app.play(d.item, from: start) } } label: {
            HStack(spacing: 12) {
                Picture(url: d.stillURL ?? d.posterURL).frame(width: 112, height: 63).clipShape(.rect(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 4) {
                    Text(d.item.isEpisode ? "\(d.item.episodeLabel) \(d.item.name)" : d.item.name).font(.subheadline.weight(.semibold)).lineLimit(2)
                    status
                }
                Spacer(minLength: 0)
                if d.state == .done { Image(systemName: "play.circle.fill").font(.title2) }
                if d.state == .failed { Button("Retry") { Task { try? await downloads.retry(d) } }.buttonStyle(.bordered).disabled(!app.online) }
            }
        }
        .foregroundStyle(.white)
        .listRowBackground(app.theme.card)
        .swipeActions { Button("Delete", systemImage: "trash", role: .destructive) { downloads.remove(d.id) } }
        .contextMenu { Button("Delete download", systemImage: "trash", role: .destructive) { downloads.remove(d.id) } }
        .accessibilityIdentifier("download-\(d.id)")
        .accessibilityValue(d.state.rawValue)
    }

    /// Watched here without a connection counts before what the server knew when it was downloaded.
    private var start: Double { OfflineProgress.spots[download.id]?.seconds ?? Double(download.item.resumeTicks) / ticksPerSecond }

    @ViewBuilder
    private var status: some View {
        let d = download
        Group {
            switch d.state {
            case .waiting: Text("Waiting")
            case .loading:
                ProgressView(value: d.progress)
                Text("\(Format.size(d.received)) of \(d.expected > 0 ? "about \(Format.size(d.expected))" : "?")")
            case .finishing: Text("Finishing")
            case .done: Text([d.item.runtimeText, Format.size(d.size), d.missingSubtitles.isEmpty ? nil : "subtitles still loading"].compactMap { $0 }.joined(separator: " · "))
            case .failed: Text(d.error ?? "Failed").foregroundStyle(.red)
            }
        }
        .font(.caption).foregroundStyle(app.theme.muted)
    }
}

/// The two sizes, or removing it when it is already here.
struct DownloadMenu: View {
    let item: Item
    @Environment(Downloads.self) private var downloads

    var body: some View {
        if let d = downloads.entry(item.id), d.state != .failed {
            Button("Delete download", systemImage: "trash", role: .destructive) { downloads.remove(item.id) }
        } else {
            ForEach(DownloadQuality.allCases, id: \.self) { q in
                Button("Download, \(q.label.lowercased())", systemImage: "arrow.down.circle") { Task { try? await downloads.add(item, quality: q) } }
            }
        }
    }
}

struct DownloadButton: View {
    let item: Item
    var compact = false
    @Environment(AppModel.self) private var app
    @Environment(Downloads.self) private var downloads
    @State private var problem: String?

    var body: some View {
        let d = downloads.entry(item.id)
        Menu {
            if let d, d.state != .failed {
                Button("Delete download", systemImage: "trash", role: .destructive) { downloads.remove(d.id) }
            } else {
                ForEach(DownloadQuality.allCases, id: \.self) { q in
                    Button(q.label) {
                        Task {
                            do { try await downloads.add(item, quality: q) } catch { problem = error.localizedDescription }
                        }
                    }
                }
            }
        } label: {
            icon(d)
                .font(.system(size: compact ? 20 : 19, weight: .semibold))
                .frame(width: compact ? 34 : 48, height: compact ? 34 : 48)
                .background(compact ? .clear : app.theme.raised, in: .circle)
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .foregroundStyle(d?.state == .done ? Color(0x22C55E) : .white)
        .accessibilityLabel("Download")
        .accessibilityValue(d?.state.rawValue ?? "")
        .alert(problem ?? "", isPresented: Binding { problem != nil } set: { if !$0 { problem = nil } }) {}
    }

    @ViewBuilder
    private func icon(_ d: Download?) -> some View {
        switch d?.state {
        case .waiting, .loading, .finishing:
            Circle().stroke(.white.opacity(0.2), lineWidth: 3)
                .overlay { Circle().trim(from: 0, to: max(0.04, d?.progress ?? 0)).stroke(app.theme.accent, style: .init(lineWidth: 3, lineCap: .round)).rotationEffect(.degrees(-90)) }
                .frame(width: 20, height: 20)
        case .done: Image(systemName: "checkmark.circle.fill")
        case .failed: Image(systemName: "exclamationmark.arrow.circlepath")
        case nil: Image(systemName: "arrow.down.to.line")
        }
    }
}

/// Downloads the season that is showing.
struct SeasonDownloadButton: View {
    let episodes: [Item]
    @Environment(AppModel.self) private var app
    @Environment(Downloads.self) private var downloads
    @State private var problem: String?

    var body: some View {
        let missing = episodes.filter { downloads.entry($0.id).map { $0.state == .failed } ?? true }
        Menu {
            if missing.isEmpty {
                Text("This season is downloaded or on its way")
            } else {
                Section("\(missing.count) episodes of this season") {
                    ForEach(DownloadQuality.allCases, id: \.self) { q in Button(q.label) { get(missing, q) } }
                    let unwatched = missing.filter { !$0.isPlayed }
                    if !unwatched.isEmpty, unwatched.count < missing.count { Button("Only the \(unwatched.count) unwatched, original quality") { get(unwatched, .original) } }
                }
            }
        } label: {
            Image(systemName: "arrow.down.to.line").font(.system(size: 19, weight: .semibold)).frame(width: 48, height: 48).background(app.theme.raised, in: .circle)
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .foregroundStyle(.white)
        .accessibilityLabel("Download season")
        .alert(problem ?? "", isPresented: Binding { problem != nil } set: { if !$0 { problem = nil } }) {}
    }

    private func get(_ list: [Item], _ q: DownloadQuality) {
        Task {
            do { for e in list { try await downloads.add(e, quality: q) } } catch { problem = error.localizedDescription }
        }
    }
}

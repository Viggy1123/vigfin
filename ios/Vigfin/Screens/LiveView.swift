import SwiftUI

/// Every channel with what is on now and next. Tap a channel to watch, hold a program to read about it.
struct LiveView: View {
    @Environment(AppModel.self) private var app
    @State private var programs: [String: [Program]] = [:]
    @State private var now = Date.now
    @State private var shown: Program?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                Text("Live TV").font(.title.bold()).padding(.horizontal, 16)
                ForEach(app.channels) { row($0) }
            }
            .padding(.vertical, 12)
        }
        .refreshable { await load() }
        .task {
            // keep the list on time while it is open
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .alert(shown?.name ?? "", isPresented: Binding { shown != nil } set: { if !$0 { shown = nil } }) {} message: { Text([shown?.subtitle, shown?.overview].compactMap { $0 }.joined(separator: "\n")) }
    }

    private func row(_ c: Channel) -> some View {
        let list = (programs[c.id] ?? c.currentProgram.map { [$0] } ?? []).filter { $0.ends > now }
        return HStack(spacing: 10) {
            Button { app.play(c) } label: { logo(c) }.buttonStyle(.plain).accessibilityLabel("Watch \(c.name)")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    if list.isEmpty { cell(c, nil, live: true) }
                    ForEach(list) { p in cell(c, p, live: p.starts <= now) }
                }
                .padding(.trailing, 16)
            }
        }
        .padding(.leading, 16)
    }

    private func logo(_ c: Channel) -> some View {
        VStack(spacing: 2) {
            if let t = c.imageTags?["primary"] {
                Picture(url: Jellyfin.image(c.id, "Primary", tag: t, width: 200), fit: true).frame(width: 64, height: 44)
            } else {
                Text(c.name).font(.caption.bold()).lineLimit(2).multilineTextAlignment(.center).frame(width: 64, height: 44)
            }
            Text(c.label).font(.caption2).foregroundStyle(app.theme.muted)
        }
        .padding(6)
        .frame(width: 80, height: 76)
        .background(app.theme.card, in: .rect(cornerRadius: min(app.theme.radius, 10)))
    }

    private func cell(_ c: Channel, _ p: Program?, live: Bool) -> some View {
        Button {
            if live { app.play(c) } else { shown = p }
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                Text(p?.name ?? c.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(p?.subtitle ?? "").font(.caption).foregroundStyle(app.theme.muted).lineLimit(1)
                Spacer(minLength: 0)
                if let p {
                    Text(live ? "Until \(p.ends.formatted(date: .omitted, time: .shortened))" : p.starts.formatted(date: .omitted, time: .shortened)).font(.caption2).foregroundStyle(live ? app.theme.accent : app.theme.muted)
                }
            }
            .padding(10)
            .frame(width: live ? 200 : 150, height: 76, alignment: .leading)
            .background(live ? app.theme.raised : app.theme.card)
            .overlay(alignment: .bottom) {
                if live, let p { ProgressLine(value: min(1, max(0, now.timeIntervalSince(p.starts) / max(60, p.ends.timeIntervalSince(p.starts))))) }
            }
            .clipShape(.rect(cornerRadius: min(app.theme.radius, 10)))
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        now = .now
        let ids = app.channels.map(\.id)
        guard !ids.isEmpty, let all = try? await Jellyfin.programs(channels: ids, hours: 8) else { return }
        programs = Dictionary(grouping: all.filter { $0.channelId != nil }, by: { $0.channelId! }).mapValues { $0.sorted { $0.starts < $1.starts } }
    }
}

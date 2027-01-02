import SwiftUI

/// Every channel with what is on now and next. Press a channel to watch, a later program to read about it.
struct TVLive: View {
    @Environment(AppModel.self) private var app
    @State private var programs: [String: [Program]] = [:]
    @State private var now = Date.now
    @State private var shown: Program?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                Text("Live TV").font(.system(size: 50, weight: .heavy)).padding(.horizontal, TV.side)
                ForEach(app.channels) { row($0) }
            }
            .padding(.top, 150).padding(.bottom, 80)
        }
        .ignoresSafeArea()
        .task {
            // keep the list on time while it is open
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .alert(shown?.name ?? "", isPresented: Binding { shown != nil } set: { if !$0 { shown = nil } }) { Button("Done") {} } message: {
            Text([shown?.subtitle, shown?.overview].compactMap { $0 }.joined(separator: "\n"))
        }
    }

    private func row(_ c: Channel) -> some View {
        let list = (programs[c.id] ?? c.currentProgram.map { [$0] } ?? []).filter { $0.ends > now }
        return HStack(spacing: 24) {
            logo(c)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 20) {
                    if list.isEmpty { cell(c, nil, live: true) }
                    ForEach(list) { p in cell(c, p, live: p.starts <= now) }
                }
                .padding(.horizontal, 12).padding(.trailing, TV.side)
            }
            .frame(height: 150)
        }
        .padding(.leading, TV.side)
        .focusSection()
    }

    private func logo(_ c: Channel) -> some View {
        VStack(spacing: 4) {
            if let t = c.imageTags?["Primary"] {
                Picture(url: Jellyfin.image(c.id, "Primary", tag: t, width: 300), fit: true).frame(width: 130, height: 78)
            } else {
                Text(c.name).font(.system(size: 24, weight: .bold)).lineLimit(2).multilineTextAlignment(.center).frame(width: 130, height: 78)
            }
            Text(c.label).font(.system(size: 20)).foregroundStyle(app.theme.muted)
        }
        .frame(width: 160, height: 130)
        .background(app.theme.card, in: .rect(cornerRadius: 16))
    }

    private func cell(_ c: Channel, _ p: Program?, live: Bool) -> some View {
        Button { if live { app.play(c) } else { shown = p } } label: { Cell(channel: c, program: p, live: live, now: now) }
            .buttonStyle(CardStyle())
            .accessibilityLabel(live ? "Watch \(c.name)" : p?.name ?? "")
    }

    private struct Cell: View {
        let channel: Channel
        let program: Program?
        let live: Bool
        let now: Date
        @Environment(AppModel.self) private var app
        @Environment(\.isFocused) private var focused

        var body: some View {
            VStack(alignment: .leading, spacing: 5) {
                Text(program?.name ?? channel.name).font(.system(size: 26, weight: .semibold)).lineLimit(1)
                Text(program?.subtitle ?? "").font(.system(size: 21)).foregroundStyle(app.theme.muted).lineLimit(1)
                Spacer(minLength: 0)
                if let p = program {
                    Text(live ? "Until \(p.ends.formatted(date: .omitted, time: .shortened))" : p.starts.formatted(date: .omitted, time: .shortened)).font(.system(size: 20)).foregroundStyle(live ? app.theme.accent : app.theme.muted)
                }
            }
            .padding(18)
            .frame(width: live ? 460 : 320, height: 130, alignment: .leading)
            .background(live ? app.theme.raised : app.theme.card)
            .overlay(alignment: .bottom) {
                if live, let p = program { ProgressLine(value: min(1, max(0, now.timeIntervalSince(p.starts) / max(60, p.ends.timeIntervalSince(p.starts))))) }
            }
            .clipShape(.rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).stroke(.white, lineWidth: 5).opacity(focused ? 1 : 0) }
        }
    }

    private func load() async {
        now = .now
        let ids = app.channels.map(\.id)
        guard !ids.isEmpty, let all = try? await Jellyfin.programs(channels: ids, hours: 8) else { return }
        programs = Dictionary(grouping: all.filter { $0.channelId != nil }, by: { $0.channelId! }).mapValues { $0.sorted { $0.starts < $1.starts } }
    }
}

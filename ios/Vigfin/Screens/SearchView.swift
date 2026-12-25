import SwiftUI

struct SearchView: View {
    let choose: (Route) -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var searched = ""
    @State private var titles: [Item] = []
    @State private var people: [Item] = []
    @State private var outside: [SeerrResult] = []
    @State private var busy = false
    @State private var recent = UserDefaults.standard.stringArray(forKey: "searches") ?? []

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if searched.isEmpty { recents } else { results }
                }
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.immediately)
            .overlay { if busy, titles.isEmpty, outside.isEmpty { ProgressView() } }
            .background(app.theme.background.ignoresSafeArea())
            .navigationTitle("Search")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Movies, shows, people")
            .autocorrectionDisabled()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .environment(\.open, OpenAction { route in
            remember()
            choose(route)
        })
        .task(id: text) { await search() }
        .presentationBackground(app.theme.background)
    }

    @ViewBuilder
    private var recents: some View {
        if !recent.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Recent searches").font(.headline)
                    Spacer()
                    Button("Clear") {
                        recent = []
                        UserDefaults.standard.removeObject(forKey: "searches")
                    }
                    .font(.subheadline)
                }
                FlowRow { ForEach(recent, id: \.self) { r in Button { text = r } label: { Chip(text: r) }.buttonStyle(.plain) } }
            }
            .padding(.horizontal, 16)
        }
    }

    @ViewBuilder
    private var results: some View {
        if !titles.isEmpty { Row(title: "In your library") { ForEach(titles) { PosterCard(item: $0) } } }
        if !outside.isEmpty { Row(title: "Request something new") { ForEach(outside, id: \.key) { TitleCard(result: $0, mixed: true) } } }
        if !people.isEmpty { Row(title: "People") { ForEach(people) { PosterCard(item: $0) } } }
        if !busy, titles.isEmpty, outside.isEmpty, people.isEmpty { Notice(icon: "magnifyingglass", title: "Nothing found for \"\(searched)\"", text: "Check the spelling, or try part of the title.") }
    }

    private func search() async {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count > 1 else {
            searched = ""
            return
        }
        // look things up once typing pauses, not for every letter
        try? await Task.sleep(for: .milliseconds(300))
        if Task.isCancelled { return }
        busy = true
        async let a = try? Jellyfin.search(q)
        async let b = try? Jellyfin.people(q)
        async let c = app.seerrUser == nil ? nil : try? Seerr.search(q)
        let (t, p, o) = await (a, b, c)
        if Task.isCancelled { return }
        (titles, people, outside, searched, busy) = (t ?? [], p ?? [], o ?? [], q, false)
    }

    private func remember() {
        recent = Array(([searched] + recent.filter { $0.lowercased() != searched.lowercased() }).prefix(8))
        UserDefaults.standard.set(recent, forKey: "searches")
    }
}

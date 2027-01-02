import SwiftUI

struct SearchView: View {
    let choose: (Route) -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var model = SearchModel()

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if model.searched.isEmpty { recents } else { results }
                }
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.immediately)
            .overlay { if model.busy, model.isEmpty { ProgressView() } }
            .background(app.theme.background.ignoresSafeArea())
            .navigationTitle("Search")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Title, person or description")
            .autocorrectionDisabled()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .environment(\.open, OpenAction { route in
            model.remember()
            choose(route)
        })
        .task(id: text) { await model.search(text, requests: app.seerrUser != nil) }
        .presentationBackground(app.theme.background)
    }

    @ViewBuilder
    private var recents: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Or describe it").font(.headline)
            FlowRow { ForEach(Smart.examples, id: \.self) { e in Button { text = e } label: { Chip(text: e) }.buttonStyle(.plain) } }
        }
        .padding(.horizontal, 16)
        if !model.recent.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Recent searches").font(.headline)
                    Spacer()
                    Button("Clear") { model.forget() }.font(.subheadline)
                }
                FlowRow { ForEach(model.recent, id: \.self) { r in Button { text = r } label: { Chip(text: r) }.buttonStyle(.plain) } }
            }
            .padding(.horizontal, 16)
        }
    }

    @ViewBuilder
    private var results: some View {
        if !model.titles.isEmpty { Row(title: "In your library") { ForEach(model.titles) { PosterCard(item: $0) } } }
        if !model.fits.isEmpty { Row(title: model.fitsTitle) { ForEach(model.fits) { PosterCard(item: $0) } } }
        if !model.wanted.isEmpty { Row(title: "Request something that fits") { ForEach(model.wanted, id: \.key) { TitleCard(result: $0, mixed: true) } } }
        if !model.outside.isEmpty { Row(title: "Request something new") { ForEach(model.outside, id: \.key) { TitleCard(result: $0, mixed: true) } } }
        if !model.people.isEmpty { Row(title: "People") { ForEach(model.people) { PosterCard(item: $0) } } }
        if !model.busy, model.isEmpty { Notice(icon: "magnifyingglass", title: "Nothing found for \"\(model.searched)\"", text: "Check the spelling, or try part of the title.") }
    }
}

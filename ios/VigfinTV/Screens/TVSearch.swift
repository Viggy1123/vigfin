import SwiftUI

struct TVSearch: View {
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var text = ""
    @State private var model = SearchModel()

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 44) {
                if model.searched.isEmpty { ideas } else { results }
            }
            .padding(.vertical, 30)
        }
        .scrollClipDisabled()
        .searchable(text: $text, prompt: "Title, person or description")
        .autocorrectionDisabled()
        .task(id: text) { await model.search(text, requests: app.seerrUser != nil) }
        .environment(\.open, OpenAction { route in
            model.remember()
            open(route)
        })
    }

    @ViewBuilder
    private var ideas: some View {
        words("Or describe it", Smart.examples)
        if !model.recent.isEmpty { words("Recent searches", model.recent) }
    }

    private func words(_ title: String, _ list: [String]) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(title).font(.system(size: 34, weight: .bold)).padding(.horizontal, TV.side)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 18) { ForEach(list, id: \.self) { w in Button(w) { text = w }.buttonStyle(TVButtonStyle()) } }.padding(.horizontal, TV.side)
            }
            .scrollClipDisabled()
        }
        .focusSection()
    }

    @ViewBuilder
    private var results: some View {
        if !model.titles.isEmpty { TVRow(title: "In your library") { ForEach(model.titles) { TVPoster(item: $0) } } }
        if !model.fits.isEmpty { TVRow(title: model.fitsTitle) { ForEach(model.fits) { TVPoster(item: $0) } } }
        if !model.wanted.isEmpty { TVRow(title: "Request something that fits") { ForEach(model.wanted, id: \.key) { TVTitleCard(result: $0) } } }
        if !model.outside.isEmpty { TVRow(title: "Request something new") { ForEach(model.outside, id: \.key) { TVTitleCard(result: $0) } } }
        if !model.people.isEmpty { TVRow(title: "People") { ForEach(model.people) { TVPoster(item: $0) } } }
        if !model.busy, model.isEmpty { Notice(icon: "magnifyingglass", title: "Nothing found for \"\(model.searched)\"", text: "Check the spelling, or try part of the title.").frame(maxWidth: .infinity) }
    }
}

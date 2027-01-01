import SwiftUI

@main
struct VigfinTVApp: App {
    @Environment(\.scenePhase) private var phase
    private let app = AppModel.shared

    var body: some Scene {
        WindowGroup {
            TVRoot()
                .environment(app)
                .preferredColorScheme(.dark)
                .tint(app.theme.accent)
        }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await app.connect() } }
        }
    }
}

struct TVRoot: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            if app.session != nil { TVTabs() } else { TVLogin() }
        }
        .background(app.theme.background.ignoresSafeArea())
        .task(id: app.online) {
            // the first try can fail while tvOS still asks about the local network, and a server can come back
            while !app.online, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(app.session == nil ? 4 : 15))
                if !Task.isCancelled, !app.online { await app.connect() }
            }
        }
        .onChange(of: app.player.map(ObjectIdentifier.init)) { TVPlayer.shared.follow(app) }
    }
}

struct TVTabs: View {
    enum Tab: Hashable { case home, movies, shows, live, discover, mine, search, settings }
    @Environment(AppModel.self) private var app
    @State private var tab = Tab.home

    var body: some View {
        TabView(selection: $tab) {
            page(.home, "Home") { TVHome() }
            if let l = app.library("movies") { page(.movies, "Movies") { TVLibrary(library: l) } }
            if let l = app.library("tvshows") { page(.shows, "TV") { TVLibrary(library: l) } }
            if !app.channels.isEmpty { page(.live, "Live") { TVLive() } }
            if Seerr.available, app.online { page(.discover, "Discover") { TVDiscover() } }
            page(.mine, "My Stuff") { TVMine() }
            page(.search, "Search") { TVSearch() }
            page(.settings, "Settings") { TVSettings() }
        }
    }

    private func page(_ t: Tab, _ name: String, @ViewBuilder _ content: () -> some View) -> some View {
        TVPage(content: content()).tabItem { Text(name) }.tag(t)
    }
}

/// One tab with its own stack of pages. Back on the remote goes one page back.
private struct TVPage<Content: View>: View {
    @Environment(AppModel.self) private var app
    let content: Content
    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(app.theme.background.ignoresSafeArea())
                .navigationDestination(for: Route.self) { route in
                    destination(route)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(app.theme.background.ignoresSafeArea())
                        .toolbar(.hidden, for: .tabBar)
                }
        }
        .environment(\.open, OpenAction { path.append($0) })
    }

    @ViewBuilder
    private func destination(_ r: Route) -> some View {
        switch r {
        case .item(let it): TVItem(item: it)
        case .library(let it): TVLibrary(library: it)
        case .collection(let it): TVGrid(title: it.name) { try await Jellyfin.children(of: it.id) }
        case .person(let id, let name): TVPerson(id: id, name: name)
        case .title(let type, let id, let name): TVTitle(type: type, id: id, name: name)
        case .feed(let f): TVFeed(feed: f)
        case .discover: TVDiscover()
        case .live: TVLive()
        case .requests, .watchlist, .favorites, .collections: TVMine(start: r)
        }
    }
}

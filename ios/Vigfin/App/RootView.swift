import SwiftUI

/// A page that can be opened from anywhere.
enum Route: Hashable {
    case item(Item)
    case library(Item)
    case collection(Item)
    case person(id: String, name: String)
    case title(type: String, id: Int, name: String)
    case feed(Feed)
    case discover, requests, watchlist, favorites, collections, live
}

struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        Group {
            if app.session != nil { MainTabs() } else { LoginView() }
        }
        .background(app.theme.background.ignoresSafeArea())
        .task(id: app.online) {
            // the first try can fail while iOS still asks about the local network, and a server can come back
            while !app.online, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(app.session == nil ? 4 : 15))
                if !Task.isCancelled, !app.online { await app.connect() }
            }
        }
        .fullScreenCover(isPresented: $app.showPlayer) {
            if let p = app.player { PlayerView(model: p) }
        }
    }
}

struct MainTabs: View {
    enum Tab: Hashable { case home, movies, shows, live, discover, downloads }
    @Environment(AppModel.self) private var app
    @State private var tab = Tab.home

    var body: some View {
        TabView(selection: $tab) {
            page(.home, "Home", "house") { HomeView() }
            if let l = app.library("movies") { page(.movies, "Movies", "film") { LibraryView(library: l) } }
            if let l = app.library("tvshows") { page(.shows, "TV", "tv") { LibraryView(library: l) } }
            // like on the web: Live TV takes Discover's place when there are channels, and Discover stays in the menu
            if !app.channels.isEmpty {
                page(.live, "Live", "antenna.radiowaves.left.and.right") { LiveView() }
            } else if Seerr.available, app.online {
                page(.discover, "Discover", "safari") { DiscoverView() }
            }
            page(.downloads, "Downloads", "arrow.down.circle") { DownloadsView() }
        }
        .toolbarBackground(app.theme.bar, for: .tabBar)
        .onChange(of: app.looking) { _, looking in
            // nothing but downloads works without the server
            if !looking, !app.online { tab = .downloads }
        }
    }

    private func page(_ t: Tab, _ name: String, _ icon: String, @ViewBuilder _ content: () -> some View) -> some View {
        Page(content: content())
            .tabItem { Label(name, systemImage: icon) }
            .tag(t)
    }
}

/// One tab: its own stack of pages, with the menu, search and account in the bar.
private struct Page<Content: View>: View {
    @Environment(AppModel.self) private var app
    let content: Content
    @State private var path: [Route] = []
    @State private var sheet: Sheet?
    enum Sheet: Identifiable { case search, settings; var id: Self { self } }

    var body: some View {
        NavigationStack(path: $path) {
            content
                .background(app.theme.background.ignoresSafeArea())
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Menu {
                            Button("Watchlist", systemImage: "bookmark") { path.append(.watchlist) }
                            Button("Favorites", systemImage: "heart") { path.append(.favorites) }
                            Button("Collections", systemImage: "square.stack") { path.append(.collections) }
                            if Seerr.available {
                                Button("Discover", systemImage: "safari") { path.append(.discover) }
                                Button("Requests", systemImage: "arrow.down.to.line") { path.append(.requests) }
                            }
                        } label: {
                            Image("Mark").resizable().scaledToFit().frame(width: 28, height: 28)
                        }
                        .accessibilityLabel("Menu")
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button("Search", systemImage: "magnifyingglass") { sheet = .search }
                        Button("Account", systemImage: "person.crop.circle") { sheet = .settings }
                    }
                }
                .toolbarBackground(app.theme.bar, for: .navigationBar)
                .navigationDestination(for: Route.self) { route in
                    destination(route)
                        .background(app.theme.background.ignoresSafeArea())
                        .toolbarBackground(app.theme.bar, for: .navigationBar)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Search", systemImage: "magnifyingglass") { sheet = .search } } }
                }
                .navigationBarTitleDisplayMode(.inline)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if !app.online, !app.looking { OfflineBar() }
        }
        .environment(\.open, OpenAction { path.append($0) })
        .sheet(item: $sheet) { s in
            switch s {
            case .search:
                SearchView { r in
                    sheet = nil
                    path.append(r)
                }
            case .settings: SettingsView()
            }
        }
    }

    @ViewBuilder
    private func destination(_ r: Route) -> some View {
        switch r {
        case .item(let it): ItemView(item: it)
        case .library(let it): LibraryView(library: it)
        case .collection(let it): GridPage(title: it.name) { try await Jellyfin.children(of: it.id) }
        case .person(let id, let name): PersonView(id: id, name: name)
        case .title(let type, let id, let name): TitleView(type: type, id: id, name: name)
        case .feed(let f): FeedView(feed: f)
        case .discover: DiscoverView()
        case .requests: RequestsView()
        case .watchlist: GridPage(title: "Watchlist", empty: "Press the bookmark on a movie or show to keep it here.") { try await Jellyfin.watchlist() }
        case .favorites: GridPage(title: "Favorites", empty: "Press the heart on a movie or show to keep it here.") { try await Jellyfin.favorites() }
        case .collections: GridPage(title: "Collections") { try await Jellyfin.collections() }
        case .live: LiveView()
        }
    }
}

/// Opens a page in the current tab.
struct OpenAction {
    var open: (Route) -> Void = { _ in }
    func callAsFunction(_ r: Route) { open(r) }

    func callAsFunction(_ it: Item) {
        switch it.type {
        case "BoxSet": open(.collection(it))
        case "CollectionFolder", "UserView": open(.library(it))
        case "Person": open(.person(id: it.id, name: it.name))
        default: open(.item(it))
        }
    }
}

private struct OpenKey: EnvironmentKey { static let defaultValue = OpenAction() }
extension EnvironmentValues {
    var open: OpenAction {
        get { self[OpenKey.self] }
        set { self[OpenKey.self] = newValue }
    }
}

private struct OfflineBar: View {
    @Environment(AppModel.self) private var app
    @State private var trying = false

    var body: some View {
        HStack {
            Image(systemName: "wifi.slash")
            Text("Can't reach the server. Downloads still play.")
            Spacer()
            Button(trying ? "Trying..." : "Try again") {
                trying = true
                Task {
                    await app.connect()
                    trying = false
                }
            }
            .bold()
        }
        .font(.footnote)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(app.theme.raised)
    }
}

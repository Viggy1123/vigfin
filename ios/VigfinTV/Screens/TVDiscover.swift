import SwiftUI

/// A row from Seerr. It loads when it comes near the screen, because every title is looked up on the internet.
struct TVFeedRow: View {
    let feed: Feed
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var results: [SeerrResult]?

    var body: some View {
        if app.seerrUser != nil, results?.isEmpty != true {
            TVRow(title: feed.title) {
                if let results {
                    ForEach(results, id: \.key) { TVTitleCard(result: $0) }
                    TVMore { open(.feed(feed)) }
                } else {
                    ForEach(0..<7, id: \.self) { _ in app.theme.card.aspectRatio(2 / 3, contentMode: .fit).clipShape(.rect(cornerRadius: app.theme.radius * 1.3)).padding(.bottom, 76) }
                }
            }
            .task(id: feed) { if results == nil { results = (try? await feed.load().results) ?? [] } }
        }
    }
}

struct TVDiscover: View {
    @Environment(AppModel.self) private var app
    @State private var shows = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 44) {
                HStack(spacing: 18) {
                    Button("Movies") { shows = false }.buttonStyle(TVButtonStyle(on: !shows))
                    Button("Shows") { shows = true }.buttonStyle(TVButtonStyle(on: shows))
                }
                .padding(.horizontal, TV.side)
                .focusSection()
                if app.seerrUser == nil { TVSeerrSignIn() }
                ForEach(shows ? Feed.showRows : Feed.movieRows) { TVFeedRow(feed: $0) }
            }
            .padding(.top, 150).padding(.bottom, 80)
        }
        .ignoresSafeArea()
    }
}

/// Signing in with a code doesn't reach Seerr, which wants the password once.
struct TVSeerrSignIn: View {
    @Environment(AppModel.self) private var app
    @State private var password = ""
    @State private var wrong = false
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Enter your password once to connect requests and Discover.").font(.system(size: 28))
            SecureField("Password", text: $password).textContentType(.password).onSubmit(connect)
            if wrong { Text("That didn't work. Check the password.").foregroundStyle(.red) }
            Button(busy ? "Connecting..." : "Connect", action: connect).buttonStyle(TVButtonStyle()).disabled(password.isEmpty || busy)
        }
        .frame(maxWidth: 800, alignment: .leading)
        .padding(.horizontal, TV.side).padding(.bottom, 20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .focusSection()
    }

    private func connect() {
        guard !password.isEmpty, !busy else { return }
        busy = true
        Task {
            do { try await app.connectSeerr(password: password) } catch { wrong = true }
            busy = false
        }
    }
}

/// One Discover row as an endless grid.
struct TVFeed: View {
    let feed: Feed
    @State private var results: [SeerrResult] = []
    @State private var page = 0
    @State private var last = false
    @State private var busy = false
    @State private var failed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 36) {
                Text(feed.title).font(.system(size: 50, weight: .heavy))
                LazyVGrid(columns: .tvPosters, alignment: .leading, spacing: 44) {
                    ForEach(results, id: \.key) { r in
                        TVTitleCard(result: r).onAppear { if r.key == results.last?.key { Task { await more() } } }
                    }
                }
            }
            .padding(.horizontal, TV.side).padding(.vertical, 80)
        }
        .ignoresSafeArea()
        .overlay { if results.isEmpty { if failed { Notice(title: "Can't load this") { Task { await more() } } } else { ProgressView() } } }
        .task { if results.isEmpty { await more() } }
    }

    private func more() async {
        guard !busy, !last else { return }
        busy = true
        defer { busy = false }
        // a page can be empty after leaving out the other kind, so go on until there is something new
        for _ in 0..<5 {
            guard let p = try? await feed.load(page: page + 1) else {
                failed = true
                return
            }
            page += 1
            last = page >= p.totalPages
            let have = Set(results.map(\.key))
            let new = p.results.filter { !have.contains($0.key) }
            results += new
            if !new.isEmpty || last { return }
        }
    }
}

/// A movie or show that isn't (completely) on the server yet.
struct TVTitle: View {
    let type: String
    let id: Int
    let name: String
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var details: SeerrDetails?
    @State private var failed = false
    @State private var asking = false
    @State private var busy = false
    @State private var refused = false

    var body: some View {
        ZStack {
            TVBackdrop(url: Seerr.picture(details?.backdropPath ?? details?.posterPath, "w1280"))
            if let d = details {
                ScrollView {
                    VStack(alignment: .leading, spacing: 48) {
                        top(d)
                        if let cast = d.credits?.cast?.prefix(16), !cast.isEmpty {
                            TVRow(title: "Cast", width: 190) {
                                ForEach(Array(cast.enumerated()), id: \.offset) { _, c in TVFace(name: c.name, role: c.character ?? "", url: Seerr.picture(c.profilePath, "w185")) }
                            }
                        }
                    }
                    .padding(.top, 220).padding(.bottom, 80)
                }
                .ignoresSafeArea()
            } else if failed { Notice(title: "Can't load this title") { Task { await load() } } } else { ProgressView() }
        }
        .task { await load() }
        .fullScreenCover(isPresented: $asking) { if let d = details { Seasons(details: d) { request($0) } } }
        .alert("The request didn't go through. You may not have permission, or it was already requested.", isPresented: $refused) {}
    }

    private func top(_ d: SeerrDetails) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            Text(d.label).font(.system(size: 66, weight: .heavy)).lineLimit(2).minimumScaleFactor(0.6)
            TVFacts(parts: [d.year, d.runtime.map { $0 > 0 ? Format.runtime(ticks: Int64($0) * 600_000_000) : "" } ?? "", d.numberOfSeasons.map { "\($0) season\($0 == 1 ? "" : "s")" } ?? "", d.genres?.first?.name ?? "", MediaStatus.label(d.mediaInfo?.status)], rating: d.voteAverage)
            Text(d.overview ?? "").font(.system(size: 27)).lineSpacing(5).lineLimit(7)
            buttons(d)
        }
        .frame(maxWidth: 1000, alignment: .leading)
        .padding(.horizontal, TV.side)
        .frame(maxWidth: .infinity, alignment: .leading)
        .focusSection()
    }

    private func buttons(_ d: SeerrDetails) -> some View {
        let status = d.mediaInfo?.status
        return HStack(spacing: 20) {
            if MediaStatus.onServer(status), let jf = d.mediaInfo?.jellyfinMediaId {
                Button { open(Item(id: jf, name: d.label, type: type == "tv" ? "Series" : "Movie")) } label: { Label("Watch now", systemImage: "play.fill") }.buttonStyle(TVButtonStyle(on: true))
            }
            if type == "tv" {
                if (d.seasons ?? []).contains(where: { d.seasonStates[$0.seasonNumber] == nil }) {
                    Button(d.seasonStates.isEmpty ? "Request" : "Request more seasons") { asking = true }.buttonStyle(TVButtonStyle(on: true)).disabled(busy)
                }
            } else if !MediaStatus.onServer(status) {
                // stays pressable, or focus would have nowhere to be
                Button(busy ? "Requesting..." : MediaStatus.requested(status) ? "Requested" : "Request") { if !busy, !MediaStatus.requested(status) { request(nil) } }.buttonStyle(TVButtonStyle(on: true))
            }
        }
    }

    private func load() async {
        do {
            details = try await Seerr.details(type, id)
            failed = false
        } catch { failed = details == nil }
    }

    private func request(_ seasons: [Int]?) {
        busy = true
        Task {
            do { try await Seerr.request(type, id, seasons: seasons) } catch { refused = true }
            await load()
            busy = false
            app.refresh()
        }
    }
}

private struct Seasons: View {
    let details: SeerrDetails
    let request: ([Int]) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var picked: Set<Int>

    init(details: SeerrDetails, request: @escaping ([Int]) -> Void) {
        self.details = details
        self.request = request
        let states = details.seasonStates
        _picked = State(initialValue: Set((details.seasons ?? []).map(\.seasonNumber).filter { $0 > 0 && states[$0] == nil }))
    }

    /// Specials are season 0 and go last.
    private var seasons: [SeerrSeason] { (details.seasons ?? []).sorted { ($0.seasonNumber == 0 ? 999 : $0.seasonNumber) < ($1.seasonNumber == 0 ? 999 : $1.seasonNumber) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 30) {
            Text(details.label).font(.system(size: 50, weight: .heavy))
            List(seasons, id: \.seasonNumber) { s in
                let state = details.seasonStates[s.seasonNumber]
                Button {
                    if picked.remove(s.seasonNumber) == nil { picked.insert(s.seasonNumber) }
                } label: {
                    HStack(spacing: 20) {
                        Image(systemName: state != nil || picked.contains(s.seasonNumber) ? "checkmark.circle.fill" : "circle")
                        Text(s.seasonNumber == 0 ? "Specials" : "Season \(s.seasonNumber)")
                        Text("\(s.episodeCount ?? 0) episodes").foregroundStyle(.secondary)
                        Spacer()
                        if let state { Text(state).foregroundStyle(.secondary) }
                    }
                }
                .disabled(state != nil)
            }
            HStack(spacing: 20) {
                Button("Request") {
                    request(picked.sorted())
                    dismiss()
                }
                .buttonStyle(TVButtonStyle(on: true)).disabled(picked.isEmpty)
                Button("Cancel") { dismiss() }.buttonStyle(TVButtonStyle())
            }
            .focusSection()
        }
        .frame(maxWidth: 1100)
        .padding(60)
    }
}

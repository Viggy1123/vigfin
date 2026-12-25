import SwiftUI

/// A row from Seerr. It loads when it comes near the screen, because every title is looked up on the internet.
struct FeedRow: View {
    let feed: Feed
    var mixed = false
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @State private var results: [SeerrResult]?

    var body: some View {
        if app.seerrUser != nil, results?.isEmpty != true {
            Row(title: feed.title, more: { open(.feed(feed)) }) {
                if let results {
                    ForEach(results, id: \.key) { TitleCard(result: $0, mixed: mixed) }
                } else {
                    ForEach(0..<6, id: \.self) { _ in app.theme.card.aspectRatio(2 / 3, contentMode: .fit).clipShape(.rect(cornerRadius: app.theme.radius)).padding(.bottom, 38) }
                }
            }
            .task(id: feed) { if results == nil { results = (try? await feed.load().results) ?? [] } }
        }
    }
}

struct DiscoverView: View {
    @Environment(AppModel.self) private var app
    @State private var shows = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 26) {
                Picker("Kind", selection: $shows) {
                    Text("Movies").tag(false)
                    Text("Shows").tag(true)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                if app.seerrUser == nil { SeerrSignIn() }
                ForEach(shows ? Feed.showRows : Feed.movieRows) { FeedRow(feed: $0) }
            }
            .padding(.vertical, 12)
        }
        .navigationTitle("Discover")
    }
}

/// Signed in to Jellyfin but not to Seerr, for example after Quick Connect.
struct SeerrSignIn: View {
    @Environment(AppModel.self) private var app
    @State private var password = ""
    @State private var wrong = false
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Enter your password once to connect requests and discover.")
            SecureField("Password", text: $password).textContentType(.password).padding(12).background(app.theme.card, in: .rect(cornerRadius: 10))
            if wrong { Text("That didn't work. Check the password.").foregroundStyle(.red).font(.footnote) }
            Button("Connect") {
                busy = true
                Task {
                    do { try await app.connectSeerr(password: password) } catch { wrong = true }
                    busy = false
                }
            }
            .buttonStyle(PlayButtonStyle(filled: true))
            .disabled(password.isEmpty || busy)
        }
        .padding(16)
    }
}

/// One Discover row as an endless grid.
struct FeedView: View {
    let feed: Feed
    @State private var results: [SeerrResult] = []
    @State private var page = 0
    @State private var last = false
    @State private var busy = false
    @State private var failed = false

    var body: some View {
        ScrollView {
            LazyVGrid(columns: .posters, spacing: 18) {
                ForEach(results, id: \.key) { r in
                    TitleCard(result: r).onAppear { if r.key == results.last?.key { Task { await more() } } }
                }
            }
            .padding(16)
        }
        .overlay { if results.isEmpty { if failed { Notice(title: "Can't load this") { Task { await more() } } } else { ProgressView() } } }
        .navigationTitle(feed.title)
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
struct TitleView: View {
    let type: String
    let id: Int
    let name: String
    @Environment(AppModel.self) private var app
    @Environment(\.open) private var open
    @Environment(\.openURL) private var openURL
    @State private var details: SeerrDetails?
    @State private var failed = false
    @State private var asking = false
    @State private var past = false
    @State private var busy = false
    @State private var message: String?

    var body: some View {
        ScrollView {
            if let d = details { page(d) }
        }
        .overlay { if details == nil { if failed { Notice(title: "Can't load this title") { Task { await load() } } } else { ProgressView() } } }
        .pictureBar(details?.label ?? name, past: past)
        .task { await load() }
        .sheet(isPresented: $asking) { if let d = details { SeasonSheet(details: d) { request($0) } } }
        .alert(message ?? "", isPresented: Binding { message != nil } set: { if !$0 { message = nil } }) {}
    }

    private func page(_ d: SeerrDetails) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Color.clear.frame(height: 340)
                .overlay { Picture(url: Seerr.picture(d.backdropPath ?? d.posterPath, "w1280")) }
                .overlay { LinearGradient(stops: [.init(color: .black.opacity(0.35), location: 0), .init(color: .clear, location: 0.3), .init(color: app.theme.background, location: 1)], startPoint: .top, endPoint: .bottom) }
                .clipped()
                .overlay(alignment: .bottomLeading) { Text(d.label).font(.system(size: 32, weight: .heavy)).lineLimit(3).minimumScaleFactor(0.6).padding(.horizontal, 16) }
                .watchPast($past)
            VStack(alignment: .leading, spacing: 16) {
                FlowRow(spacing: 12) {
                    Text(d.year)
                    if let r = d.runtime, r > 0 { Text(Format.runtime(ticks: Int64(r) * 600_000_000)) }
                    if let n = d.numberOfSeasons { Text("\(n) season\(n == 1 ? "" : "s")") }
                    Stars(value: d.voteAverage)
                    if let g = d.genres?.first { Text(g.name) }
                    let s = MediaStatus.label(d.mediaInfo?.status)
                    if !s.isEmpty { Text(s).bold().foregroundStyle(MediaStatus.onServer(d.mediaInfo?.status) ? Color(0x22C55E) : Color(0xFBBF24)) }
                }
                .font(.subheadline)
                buttons(d)
                if let t = d.tagline, !t.isEmpty { Text(t).italic().foregroundStyle(app.theme.muted) }
                Text(d.overview ?? "").lineSpacing(3)
            }
            .padding(.horizontal, 16)
            if let cast = d.credits?.cast?.prefix(16), !cast.isEmpty {
                Row(title: "Cast", width: 92) {
                    ForEach(Array(cast.enumerated()), id: \.offset) { _, c in
                        VStack(spacing: 5) {
                            Picture(url: Seerr.picture(c.profilePath, "w185"), name: c.name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined()).frame(width: 84, height: 84).clipShape(.circle)
                            Text(c.name).font(.caption.weight(.semibold)).lineLimit(1)
                            Text(c.character ?? "").font(.caption2).foregroundStyle(app.theme.muted).lineLimit(1)
                        }
                    }
                }
            }
        }
        .padding(.bottom, 30)
    }

    @ViewBuilder
    private func buttons(_ d: SeerrDetails) -> some View {
        let status = d.mediaInfo?.status
        let moreSeasons = type == "tv" && (d.seasons ?? []).contains { d.seasonStates[$0.seasonNumber] == nil }
        VStack(spacing: 10) {
            if MediaStatus.onServer(status), let jf = d.mediaInfo?.jellyfinMediaId {
                Button { open(Item(id: jf, name: d.label, type: type == "tv" ? "Series" : "Movie")) } label: { Label("Watch now", systemImage: "play.fill") }.buttonStyle(PlayButtonStyle())
            }
            if type == "tv" {
                if moreSeasons { Button(d.seasonStates.isEmpty ? "Request" : "Request more seasons") { asking = true }.buttonStyle(PlayButtonStyle(filled: true)).disabled(busy) }
            } else if !MediaStatus.onServer(status) {
                Button(busy ? "Requesting..." : MediaStatus.requested(status) ? "Requested" : "Request") { request(nil) }
                    .buttonStyle(PlayButtonStyle(filled: true)).disabled(busy || MediaStatus.requested(status))
            }
            if let t = d.trailer { Button { openURL(t) } label: { Label("Trailer", systemImage: "play.rectangle") }.buttonStyle(PlayButtonStyle(quiet: true)) }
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
            do { try await Seerr.request(type, id, seasons: seasons) } catch { message = "The request didn't go through. You may not have permission, or it was already requested." }
            await load()
            busy = false
        }
    }
}

private struct SeasonSheet: View {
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
        NavigationStack {
            List(seasons, id: \.seasonNumber) { s in
                let state = details.seasonStates[s.seasonNumber]
                Button {
                    if picked.remove(s.seasonNumber) == nil { picked.insert(s.seasonNumber) }
                } label: {
                    HStack {
                        Image(systemName: state != nil || picked.contains(s.seasonNumber) ? "checkmark.circle.fill" : "circle")
                        VStack(alignment: .leading) {
                            Text(s.seasonNumber == 0 ? "Specials" : "Season \(s.seasonNumber)").foregroundStyle(.white)
                            Text("\(s.episodeCount ?? 0) episodes").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if let state { Text(state).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                .disabled(state != nil)
            }
            .navigationTitle(details.label)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Request") {
                        request(picked.sorted())
                        dismiss()
                    }
                    .disabled(picked.isEmpty)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

/// A request only carries a number, so each card looks up its own title.
struct RequestCard: View {
    let request: SeerrRequest
    var showUser = false
    @State private var details: SeerrDetails?
    @Environment(AppModel.self) private var app

    var body: some View {
        let type = request.media.mediaType ?? request.type
        TitleCard(result: SeerrResult(id: request.media.tmdbId ?? 0, mediaType: type, title: details?.label ?? " ", posterPath: details?.posterPath, releaseDate: details?.year, voteAverage: details?.voteAverage, mediaInfo: request.media))
            .overlay(alignment: .bottomLeading) {
                Text(showUser ? "\(request.statusLabel) · \(request.requestedBy?.displayName ?? request.requestedBy?.jellyfinUsername ?? "")" : request.statusLabel)
                    .font(.system(size: 10, weight: .bold)).lineLimit(1).padding(.horizontal, 7).padding(.vertical, 3).background(.black.opacity(0.75), in: .capsule).padding(6).padding(.bottom, 40)
            }
            .task { if details == nil, let id = request.media.tmdbId { details = try? await Seerr.details(type, id) } }
    }
}

struct RequestsView: View {
    @Environment(AppModel.self) private var app
    @State private var everyone = false
    @State private var requests: [SeerrRequest]?

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Picker("Whose", selection: $everyone) {
                    Text("Mine").tag(false)
                    Text("Everyone's").tag(true)
                }
                .pickerStyle(.segmented)
                if app.seerrUser == nil { SeerrSignIn() }
                LazyVGrid(columns: .posters, spacing: 18) { ForEach(requests ?? []) { RequestCard(request: $0, showUser: everyone) } }
            }
            .padding(16)
        }
        .overlay { if let r = requests, r.isEmpty { Notice(icon: "tray", title: "No requests yet") } }
        .navigationTitle("Requests")
        .refreshable { await load() }
        .task(id: "\(everyone)\(app.seerrUser?.id ?? 0)") { await load() }
    }

    private func load() async {
        guard let me = app.seerrUser else { return }
        if let r = try? await Seerr.requests(user: everyone ? nil : me.id, take: 60) { requests = r }
    }
}

import Foundation

// Jellyfin and Seerr answers, with only the fields the app uses.
// Jellyfin writes "RunTimeTicks", Swift says runTimeTicks: JSON.decoder lowers the first letter of every key.

let ticksPerSecond = 10_000_000.0

enum JSON {
    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .custom { path in
            let key = path[path.count - 1].stringValue
            return AnyKey(key.prefix(1).lowercased() + key.dropFirst())
        }
        return d
    }()

    struct AnyKey: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }
        init(_ s: String) { stringValue = s }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { stringValue = String(intValue) }
    }
}

struct UserData: Codable, Hashable {
    var playbackPositionTicks: Int64?
    var playedPercentage: Double?
    var unplayedItemCount: Int?
    var played: Bool?
    var isFavorite: Bool?
    var likes: Bool?
    var lastPlayedDate: String?
}

struct MediaStream: Codable, Hashable, Identifiable {
    var index: Int
    var type: String
    var codec: String?
    var codecTag: String?
    var profile: String?
    var bitDepth: Int?
    var language: String?
    var displayTitle: String?
    var title: String?
    var isDefault: Bool?
    var isForced: Bool?
    var isExternal: Bool?
    var isTextSubtitleStream: Bool?
    var deliveryMethod: String?
    var deliveryUrl: String?
    var height: Int?
    var channels: Int?
    var id: Int { index }
}

struct MediaSource: Codable, Hashable {
    var id: String
    var container: String?
    var size: Int64?
    var bitrate: Int?
    var mediaStreams: [MediaStream]?
    var supportsDirectPlay: Bool?
    var supportsDirectStream: Bool?
    var transcodingUrl: String?
    var defaultAudioStreamIndex: Int?
    var defaultSubtitleStreamIndex: Int?
    var liveStreamId: String?

    func streams(_ type: String) -> [MediaStream] { (mediaStreams ?? []).filter { $0.type == type } }
}

struct Person: Codable, Hashable {
    var id: String
    var name: String?
    var role: String?
    var type: String?
    var primaryImageTag: String?
}

struct Studio: Codable, Hashable { var name: String }

struct Chapter: Codable, Hashable { var startPositionTicks: Int64 }

struct TrickplayInfo: Codable, Hashable {
    var width: Int
    var height: Int
    var tileWidth: Int
    var tileHeight: Int
    var thumbnailCount: Int
    var interval: Int
}

struct Item: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var originalTitle: String?
    var type: String
    var collectionType: String?
    var productionYear: Int?
    var endDate: String?
    var status: String?
    var communityRating: Double?
    var criticRating: Double?
    var officialRating: String?
    var runTimeTicks: Int64?
    var overview: String?
    var taglines: [String]?
    var genres: [String]?
    var studios: [Studio]?
    var people: [Person]?
    var imageTags: [String: String]?
    var backdropImageTags: [String]?
    var parentBackdropItemId: String?
    var parentBackdropImageTags: [String]?
    var parentLogoItemId: String?
    var parentLogoImageTag: String?
    var parentThumbItemId: String?
    var parentThumbImageTag: String?
    var seriesId: String?
    var seriesName: String?
    var seriesPrimaryImageTag: String?
    var seasonId: String?
    var indexNumber: Int?
    var parentIndexNumber: Int?
    var userData: UserData?
    var mediaSources: [MediaSource]?
    var chapters: [Chapter]?
    var trickplay: [String: [String: TrickplayInfo]]?

    var isEpisode: Bool { type == "Episode" }
    var isSeries: Bool { type == "Series" }
    var isPlayed: Bool { userData?.played ?? false }
    var resumeTicks: Int64 { userData?.playbackPositionTicks ?? 0 }
    var seconds: Double { Double(runTimeTicks ?? 0) / ticksPerSecond }

    /// 0 to 1, or nil when there is nothing to show.
    var progress: Double? {
        guard let p = userData?.playedPercentage, p > 0, !isPlayed else { return nil }
        return min(p, 100) / 100
    }

    var episodeLabel: String {
        isEpisode ? "S\(parentIndexNumber.map(String.init) ?? "?"):E\(indexNumber.map(String.init) ?? "?")" : ""
    }

    var years: String {
        guard let start = productionYear else { return "" }
        guard isSeries else { return String(start) }
        if status == "Continuing" { return "\(start) - Present" }
        if let end = endDate?.prefix(4), end != String(start) { return "\(start) - \(end)" }
        return String(start)
    }

    var runtimeText: String { Format.runtime(ticks: runTimeTicks) }

    /// What the player and the lock screen call it.
    var fullTitle: String {
        isEpisode ? "\(seriesName ?? "") · \(episodeLabel) · \(name)" : name
    }
}

struct ItemList: Codable {
    var items: [Item]
    var totalRecordCount: Int?
}

/// A part that can be skipped: Intro, Outro, Recap, Preview, Commercial.
struct Segment: Codable, Hashable {
    var type: String
    var startTicks: Int64
    var endTicks: Int64
    var start: Double { Double(startTicks) / ticksPerSecond }
    var end: Double { Double(endTicks) / ticksPerSecond }
}

struct Program: Codable, Hashable, Identifiable {
    var id: String
    var channelId: String?
    var name: String
    var episodeTitle: String?
    var overview: String?
    var startDate: String?
    var endDate: String?
    var isMovie: Bool?
    var productionYear: Int?
    var parentIndexNumber: Int?
    var indexNumber: Int?

    var starts: Date { Format.date(startDate) ?? .distantPast }
    var ends: Date { Format.date(endDate) ?? .distantFuture }
    var subtitle: String {
        if isMovie == true { return productionYear.map(String.init) ?? "" }
        let se = parentIndexNumber.flatMap { s in indexNumber.map { "S\(s) E\($0)" } }
        return [se, episodeTitle].compactMap { $0 }.joined(separator: " · ")
    }
}

struct Channel: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var number: String?
    var channelNumber: String?
    var imageTags: [String: String]?
    var currentProgram: Program?

    var label: String { channelNumber ?? number ?? "" }
    var order: Double { Double(label) ?? 9999 }
}

// MARK: - Seerr

enum MediaStatus {
    static let pending = 2, processing = 3, partial = 4, available = 5
    static func onServer(_ s: Int?) -> Bool { s == partial || s == available }
    static func requested(_ s: Int?) -> Bool { s == pending || s == processing }
    static func label(_ s: Int?) -> String {
        switch s {
        case available: "Available"
        case partial: "Partially available"
        case processing: "Processing"
        case pending: "Requested"
        default: ""
        }
    }
}

struct SeerrSeasonStatus: Codable, Hashable {
    var seasonNumber: Int
    var status: Int?
}

struct SeerrMediaInfo: Codable, Hashable {
    var tmdbId: Int?
    var mediaType: String?
    var status: Int?
    var jellyfinMediaId: String?
    var seasons: [SeerrSeasonStatus]?
    var requests: [SeerrRequestInfo]?
}

struct SeerrRequestInfo: Codable, Hashable {
    var status: Int?
    var seasons: [SeerrSeasonStatus]?
}

struct SeerrResult: Codable, Hashable {
    var id: Int
    var mediaType: String?
    var title: String?
    var name: String?
    var posterPath: String?
    var backdropPath: String?
    var overview: String?
    var releaseDate: String?
    var firstAirDate: String?
    var voteAverage: Double?
    var mediaInfo: SeerrMediaInfo?

    var label: String { title ?? name ?? "" }
    var year: String { String((releaseDate ?? firstAirDate ?? "").prefix(4)) }
    var isShow: Bool { mediaType == "tv" }
    var key: String { "\(mediaType ?? "movie")\(id)" }
}

struct SeerrPage: Codable {
    var page: Int
    var totalPages: Int
    var results: [SeerrResult]
}

struct SeerrSeason: Codable, Hashable {
    var seasonNumber: Int
    var name: String?
    var episodeCount: Int?
    var airDate: String?
}

struct SeerrCastMember: Codable, Hashable {
    var id: Int
    var name: String
    var character: String?
    var profilePath: String?
}

struct SeerrDetails: Codable, Hashable {
    struct Genre: Codable, Hashable { var name: String }
    struct Credits: Codable, Hashable { var cast: [SeerrCastMember]? }
    struct Video: Codable, Hashable { var key: String?; var site: String?; var type: String? }

    var id: Int
    var title: String?
    var name: String?
    var posterPath: String?
    var backdropPath: String?
    var overview: String?
    var tagline: String?
    var runtime: Int?
    var numberOfSeasons: Int?
    var releaseDate: String?
    var firstAirDate: String?
    var voteAverage: Double?
    var genres: [Genre]?
    var seasons: [SeerrSeason]?
    var credits: Credits?
    var relatedVideos: [Video]?
    var mediaInfo: SeerrMediaInfo?

    var label: String { title ?? name ?? "" }
    var year: String { String((releaseDate ?? firstAirDate ?? "").prefix(4)) }
    var trailer: URL? {
        relatedVideos?.first { $0.site == "YouTube" && $0.type == "Trailer" }?.key
            .flatMap { URL(string: "https://www.youtube.com/watch?v=\($0)") }
    }

    /// Seasons that are on the server or already asked for, with what to call that.
    var seasonStates: [Int: String] {
        var map: [Int: String] = [:]
        for s in mediaInfo?.seasons ?? [] {
            let text = MediaStatus.label(s.status)
            if !text.isEmpty { map[s.seasonNumber] = text }
        }
        for r in mediaInfo?.requests ?? [] where r.status != 3 && r.status != 4 { // not declined or failed
            for s in r.seasons ?? [] where map[s.seasonNumber] == nil { map[s.seasonNumber] = "Requested" }
        }
        return map
    }
}

struct SeerrUser: Codable { var id: Int; var displayName: String?; var jellyfinUsername: String? }

struct SeerrRequest: Codable, Identifiable, Hashable {
    static func == (a: SeerrRequest, b: SeerrRequest) -> Bool { a.id == b.id && a.status == b.status }
    func hash(into h: inout Hasher) { h.combine(id) }
    var id: Int
    var status: Int
    var type: String
    var media: SeerrMediaInfo
    var requestedBy: SeerrUser?

    var statusLabel: String {
        if MediaStatus.onServer(media.status) { return "Available" }
        return ["", "Pending", "Approved", "Declined", "Failed", "Completed"][safe: status] ?? ""
    }
}

struct SeerrRequests: Codable { var results: [SeerrRequest] }

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}

enum Format {
    static func runtime(ticks: Int64?) -> String {
        guard let ticks, ticks > 0 else { return "" }
        let m = Int((Double(ticks) / ticksPerSecond / 60).rounded())
        return m >= 60 ? "\(m / 60)h \(m % 60)m" : "\(m)m"
    }

    static func clock(_ s: Double) -> String {
        let s = s.isFinite ? max(0, Int(s)) : 0
        let tail = String(format: "%02d", s % 60)
        return s >= 3600 ? "\(s / 3600):\(String(format: "%02d", s % 3600 / 60)):\(tail)" : "\(s / 60):\(tail)"
    }

    static func size(_ bytes: Int64?) -> String {
        guard let bytes, bytes > 0 else { return "" }
        let gb = Double(bytes) / 1_073_741_824
        return gb >= 1 ? String(format: "%.1f GB", gb) : "\(bytes / 1_048_576) MB"
    }

    static func endsAt(seconds: Double) -> String {
        Date.now.addingTimeInterval(seconds).formatted(date: .omitted, time: .shortened)
    }

    /// Jellyfin sends 7 decimals ("2026-12-24T20:00:00.0000000Z"), which the system's parser refuses.
    static func date(_ s: String?) -> Date? {
        guard let s, s.count >= 19 else { return nil }
        return try? Date(s.prefix(19) + "Z", strategy: .iso8601)
    }
}

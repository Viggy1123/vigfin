import AVFoundation
import VideoToolbox

/// Everything the player needs to start one stream.
struct PlaybackPlan {
    var url: URL
    var direct: Bool
    /// The server re-encodes the picture, which is the expensive case.
    var transcoding: Bool
    /// The subtitles are in the stream too, for a TV or Picture in Picture.
    var systemSubtitles = false
    var playSessionId: String
    var source: MediaSource
    var streams: [MediaStream] { source.mediaStreams ?? [] }
    var liveStreamId: String?
    var method: String { direct ? "DirectPlay" : transcoding ? "Transcode" : "DirectStream" }
}

/// Asks Jellyfin for streams Apple's player can play, and tells it how watching goes.
/// Files Apple plays by itself (MP4) are used as they are. MKV and the like are repacked by the server without
/// touching the picture, which costs it almost nothing. Only odd formats and lower qualities are re-encoded.
@MainActor
enum Playback {
    nonisolated static let original = 120_000_000
    private static var server: Server { .shared }

    private static let av1 = VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1)

    static func profile(live: Bool = false, systemSubtitles: Bool = false, segment: Int? = nil) -> [String: Any] {
        let video = ["hevc", "h264"]
        let direct = (video + (av1 ? ["av1"] : [])).joined(separator: ",")
        var transcoding: [[String: Any]] = [[
            "Container": "mp4", "Type": "Video", "Protocol": "hls", "Context": "Streaming", "VideoCodec": video.joined(separator: ","),
            "AudioCodec": "aac,ac3,eac3", "MaxAudioChannels": "6", "MinSegments": 1, "BreakOnNonKeyFrames": true,
            "EnableSubtitlesInManifest": systemSubtitles,
        ]]
        if let segment { transcoding[0]["SegmentLength"] = segment }
        if live {
            // for live TV Jellyfin only looks at MPEG-TS profiles
            transcoding.insert(["Container": "ts", "Type": "Video", "Protocol": "hls", "Context": "Streaming", "VideoCodec": "h264", "AudioCodec": "aac",
                                "MaxAudioChannels": "2", "MinSegments": 1, "SegmentLength": 2, "BreakOnNonKeyFrames": true], at: 0)
        }
        return [
            "MaxStreamingBitrate": original,
            "MaxStaticBitrate": original,
            "DirectPlayProfiles": live ? [] : [["Container": "mp4,m4v,mov", "Type": "Video", "VideoCodec": direct, "AudioCodec": "aac,mp3,ac3,eac3,alac,flac"]],
            "TranscodingProfiles": transcoding,
            "ContainerProfiles": [],
            "CodecProfiles": [
                // a file played as it is starts with its first audio track, so any other one goes through the server
                ["Type": "VideoAudio", "Conditions": [["Condition": "Equals", "Property": "IsSecondaryAudio", "Value": "false", "IsRequired": false]]],
                // 10-bit H.264 (common for anime) can't be decoded here
                ["Type": "Video", "Codec": "h264", "Conditions": [["Condition": "EqualsAny", "Property": "VideoProfile", "Value": "high|main|baseline|constrained baseline", "IsRequired": false]]],
            ],
            "SubtitleProfiles": ["vtt", "srt", "subrip"].map { ["Format": $0, "Method": systemSubtitles ? "Hls" : "External"] } + ["pgssub", "dvdsub"].map { ["Format": $0, "Method": "Encode"] },
        ]
    }

    /// How long the pieces of a stream should be. The server's last piece is broken when less than a moment is left
    /// for it (it holds an earlier part of the video, and the player stops as soon as it has loaded that far), so
    /// this picks a length that leaves a proper one. nil is the server's own choice.
    nonisolated static func segmentLength(for ticks: Int64?) -> Int? {
        guard let ticks, ticks > 0 else { return nil }
        let left = { (length: Int) in ticks % (Int64(length) * Int64(ticksPerSecond)) }
        let fine = { (length: Int) in left(length) == 0 || Double(left(length)) >= ticksPerSecond }
        // the server takes 3 seconds when it encodes and 6 when it copies
        if fine(3), fine(6) { return nil }
        return [6, 5, 4, 7, 8, 9].first(where: fine)
    }

    struct Options {
        /// The length of the video.
        var runtime: Int64?
        var startTicks: Int64 = 0
        var audio: Int?
        var subtitle: Int?
        var sourceId: String?
        var maxBitrate = Playback.original
        /// Go through the server even if the file could be used as it is.
        var avoidDirect = false
        /// Put the text subtitles into the stream, for when the system has to draw them.
        var systemSubtitles = false
        /// The file turned out not to play, so have it re-encoded.
        var reencode = false
        /// Another address for the video, when a TV fetches it by itself.
        var base: String?
    }

    private struct Info: Decodable {
        var mediaSources: [MediaSource]
        var playSessionId: String?
    }

    static func plan(_ id: String, _ o: Options) async throws -> PlaybackPlan {
        let uid = server.session?.userId ?? ""
        let picked = o.audio != nil || o.subtitle != nil
        var body: [String: Any] = [
            "UserId": uid,
            "DeviceProfile": profile(systemSubtitles: o.systemSubtitles, segment: segmentLength(for: o.runtime)),
            "StartTimeTicks": o.startTicks,
            "MaxStreamingBitrate": o.maxBitrate,
            "EnableDirectPlay": !o.avoidDirect && !o.reencode && !o.systemSubtitles,
            "EnableDirectStream": !o.reencode,
            "EnableTranscoding": true,
            "AllowVideoStreamCopy": !o.reencode,
            "AllowAudioStreamCopy": true,
            "AutoOpenLiveStream": true,
        ]
        body["AudioStreamIndex"] = o.audio
        body["SubtitleStreamIndex"] = o.subtitle
        // Jellyfin ignores the track choice unless it is told which file it is for. The main file has the item's id.
        body["MediaSourceId"] = o.sourceId ?? (picked ? id : nil)
        let info: Info = try await server.get("/Items/\(id)/PlaybackInfo", method: "POST", query: ["userId": uid], body: body)
        guard let source = info.mediaSources.first else { throw NotPlayable() }
        let session = info.playSessionId ?? ""

        NSLog("VIGTRACE plan reencode=%@ avoid=%@ %@", "\(o.reencode)", "\(o.avoidDirect)", source.transcodingUrl?.replacing(/ApiKey=[^&]*/, with: "") ?? "direct")
        if let path = source.transcodingUrl {
            guard let url = server.url(path, base: o.base) else { throw NotReachable() }
            return PlaybackPlan(url: url, direct: false, transcoding: path.contains(/TranscodeReasons=[^&]*(Video|Bitrate|Subtitle)/), systemSubtitles: o.systemSubtitles, playSessionId: session, source: source)
        }
        // Apple's player shows nothing for HEVC marked "hev1"; the server can repack it with the right mark
        if !o.avoidDirect, source.streams("Video").contains(where: { $0.codecTag == "hev1" }) {
            var again = o
            again.avoidDirect = true
            return try await plan(id, again)
        }
        guard let url = server.signedURL("/Videos/\(id)/stream.\(source.container?.split(separator: ",").first.map(String.init) ?? "mp4")",
                                         ["static": "true", "mediaSourceId": source.id, "playSessionId": session], base: o.base) else { throw NotReachable() }
        return PlaybackPlan(url: url, direct: true, transcoding: false, playSessionId: session, source: source)
    }

    struct NotPlayable: LocalizedError { var errorDescription: String? { "The server has no playable file for this." } }
    struct ChannelDown: LocalizedError { var errorDescription: String? { "This channel is not available right now." } }

    static func openChannel(_ id: String) async throws -> PlaybackPlan {
        let uid = server.session?.userId ?? ""
        let info: Info = try await server.get("/Items/\(id)/PlaybackInfo", method: "POST", query: ["userId": uid], body: [
            "UserId": uid, "DeviceProfile": profile(live: true), "MaxStreamingBitrate": original, "EnableDirectPlay": false, "EnableDirectStream": false,
            "EnableTranscoding": true, "AllowVideoStreamCopy": true, "AllowAudioStreamCopy": true, "AutoOpenLiveStream": true,
        ])
        guard let source = info.mediaSources.first, let path = source.transcodingUrl, let url = server.url(path) else { throw ChannelDown() }
        return PlaybackPlan(url: url, direct: false, transcoding: true, playSessionId: info.playSessionId ?? "", source: source, liveStreamId: source.liveStreamId)
    }

    // MARK: Telling the server

    struct Report {
        var itemId: String
        var sourceId: String
        var playSessionId: String
        var ticks: Int64
        var paused: Bool
        var method: String
        var audio: Int?
        var subtitle: Int?
        var liveStreamId: String?

        var body: [String: Any] {
            var b: [String: Any] = ["ItemId": itemId, "MediaSourceId": sourceId, "PlaySessionId": playSessionId, "PositionTicks": ticks,
                                    "IsPaused": paused, "PlayMethod": method, "CanSeek": true]
            b["AudioStreamIndex"] = audio
            b["SubtitleStreamIndex"] = subtitle
            b["LiveStreamId"] = liveStreamId
            return b
        }
    }

    enum Moment: String { case start = "", progress = "/Progress", stopped = "/Stopped" }

    @discardableResult
    static func report(_ moment: Moment, _ r: Report) async -> Bool {
        (try? await server.send("/Sessions/Playing" + moment.rawValue, method: "POST", body: r.body)) != nil
    }

    static func stopEncoding(_ playSessionId: String) async {
        _ = try? await server.send("/Videos/ActiveEncodings", method: "DELETE", query: ["deviceId": Server.deviceId, "playSessionId": playSessionId])
    }

    static func closeLive(_ id: String) async {
        _ = try? await server.send("/LiveStreams/Close", method: "POST", query: ["liveStreamId": id])
    }

    /// The real speed from the server to here in bits per second, by reading a few MB of the file itself.
    static func measureNetwork(_ itemId: String, sourceId: String) async -> Double? {
        guard let url = server.signedURL("/Videos/\(itemId)/stream", ["static": "true", "mediaSourceId": sourceId]) else { return nil }
        func read(_ range: String) async -> Int? {
            var r = URLRequest(url: url, timeoutInterval: 8)
            r.setValue("bytes=\(range)", forHTTPHeaderField: "Range")
            guard let (file, response) = try? await Server.http.download(for: r) else { return nil }
            defer { try? FileManager.default.removeItem(at: file) }
            guard (response as? HTTPURLResponse)?.statusCode == 206 else { return nil }
            return try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int
        }
        // a small read first, so opening the connection isn't counted as slowness
        guard await read("0-65535") != nil else { return nil }
        let from = Date.now
        guard let size = await read("65536-4259839"), size > 256_000 else { return nil }
        return Double(size * 8) / max(Date.now.timeIntervalSince(from), 0.05)
    }

    // MARK: AirPlay

    /// The address a TV fetches the video from. The TV uses its own connection, so names only this phone knows
    /// (Tailscale, for example) are no good to it. Vigfin's server says which addresses work, see src/lib/config.ts.
    static func tvBase() async -> String? {
        guard let e = server.endpoint, e.isVigfin, let url = URL(string: e.origin + "/config.json") else { return nil }
        struct Config: Decodable { var lanOrigin: String?; var publicOrigin: String? }
        guard let (data, _) = try? await Server.http.data(from: url), let c = try? JSON.decoder.decode(Config.self, from: data) else { return nil }
        for origin in [c.lanOrigin, c.publicOrigin].compactMap({ $0 }) where !origin.isEmpty {
            if let found = await Server.probe(origin, timeout: 2.5) { return found.jellyfin }
        }
        return nil
    }
}

/// The steps for picture quality, and the rule Auto follows. Same as src/lib/autoQuality.ts.
enum Quality {
    static let ladder: [(label: String, bps: Int)] = [
        ("Original", 120_000_000), ("40 Mbps", 40_000_000), ("20 Mbps", 20_000_000), ("10 Mbps", 10_000_000), ("8 Mbps", 8_000_000), ("6 Mbps", 6_000_000),
        ("4 Mbps", 4_000_000), ("3 Mbps", 3_000_000), ("2 Mbps", 2_000_000), ("1 Mbps", 1_000_000), ("500 kbps", 500_000),
    ]
    private static let floor = 4_000_000

    static func label(_ bps: Int) -> String { ladder.first { $0.bps == bps }?.label ?? "\(bps / 1_000_000) Mbps" }

    /// The highest step that fits comfortably in the measured connection.
    static func cap(forNetwork bps: Double) -> Int {
        let room = bps * 0.7
        let fit = ladder.first { Double($0.bps) <= room }?.bps ?? ladder[ladder.count - 1].bps
        return room >= Double(floor) ? max(fit, floor) : fit
    }
}

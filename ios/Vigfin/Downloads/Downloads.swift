import AVFoundation
import Foundation
import Network
import UIKit

/// The download list. Videos load in a background session, so they go on while the app is closed.
@MainActor
@Observable
final class Downloads: NSObject {
    static let shared = Downloads()

    private(set) var all: [Download] = []
    var cellular = UserDefaults.standard.bool(forKey: "cellularDownloads") {
        didSet { UserDefaults.standard.set(cellular, forKey: "cellularDownloads") }
    }

    @ObservationIgnored var backgroundDone: (() -> Void)?
    @ObservationIgnored private lazy var session: URLSession = {
        let c = URLSessionConfiguration.background(withIdentifier: "io.github.viggy1123.vigfin.downloads")
        c.isDiscretionary = false
        c.sessionSendsLaunchEvents = true
        // one at a time: the server may have to repack each of them
        c.httpMaximumConnectionsPerHost = 1
        // the server can take a while before the first byte
        c.timeoutIntervalForRequest = 600
        return URLSession(configuration: c, delegate: self, delegateQueue: .main)
    }()
    @ObservationIgnored private var lastSave = Date.distantPast
    @ObservationIgnored private var fetchingSubtitles = false

    private var userId: String { Server.shared.session?.userId ?? "" }
    /// What this account sees.
    var mine: [Download] { all.filter { $0.userId == userId } }

    func entry(_ id: String) -> Download? { all.first { $0.id == id && $0.userId == userId } }
    func finished(_ id: String) -> Download? { entry(id).flatMap { $0.state == .done ? $0 : nil } }

    func episode(after e: Item) -> Item? {
        mine.filter { $0.state == .done && $0.item.seriesId == e.seriesId && $0.item.isEpisode }.map(\.item).sorted(by: Self.order)
            .first { Self.order(e, $0) }
    }

    static func order(_ a: Item, _ b: Item) -> Bool { (a.parentIndexNumber ?? 0, a.indexNumber ?? 0) < (b.parentIndexNumber ?? 0, b.indexNumber ?? 0) }

    /// At launch: read the list, and pick up what was going on.
    func start() {
        guard all.isEmpty else { return }
        all = Download.loadAll()
        session.getAllTasks { tasks in
            let running = Set(tasks.compactMap(\.taskDescription))
            Task { @MainActor in
                for d in self.all where !running.contains(d.id) {
                    if d.state == .finishing { await self.finish(d.id) }
                    if d.state == .loading || d.state == .waiting { self.fail(d.id, "The download stopped. Try again.") }
                }
                await self.fetchSubtitles()
            }
        }
    }

    // MARK: Adding and removing

    struct NoSource: LocalizedError { var errorDescription: String? { "The server has no file for this." } }

    func add(_ item: Item, quality: DownloadQuality) async throws {
        if let old = entry(item.id), old.state != .failed { return }
        let full = try await Jellyfin.item(item.id)
        guard let source = full.mediaSources?.first else { throw NoSource() }
        let audio = source.defaultAudioStreamIndex ?? source.streams("Audio").first?.index
        var d = Download(item: full, sourceId: source.id, audio: audio, quality: quality, userId: userId)
        d.missingSubtitles = d.subtitleStreams.filter { Subtitles.isEnglish($0) || ($0.language ?? "und") == "und" }.prefix(6).map(\.index)
        let plan = Self.request(d, source)
        d.expected = plan.expected
        guard let url = plan.url else { throw NotReachable() }
        if let free = try? URL.applicationSupportDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage,
           free < d.expected + 500_000_000 { throw NoRoom(needed: d.expected) }
        all.removeAll { $0.id == d.id }
        try? FileManager.default.removeItem(at: d.folder)
        d.save()
        all.append(d)
        var r = URLRequest(url: url)
        r.allowsCellularAccess = cellular
        let task = session.downloadTask(with: r)
        task.taskDescription = d.id
        task.countOfBytesClientExpectsToReceive = d.expected
        task.resume()
        await savePictures(d)
    }

    struct NoRoom: LocalizedError {
        var needed: Int64
        var errorDescription: String? { "Not enough space on this device. This needs about \(Format.size(needed))." }
    }

    /// What to ask the server for: the file as it is when Apple can play it, otherwise repacked, or re-encoded smaller.
    static func request(_ d: Download, _ source: MediaSource) -> (url: URL?, expected: Int64) {
        let video = source.streams("Video").first
        let audio = source.streams("Audio").first { $0.index == d.audio }
        let codec = video?.codec?.lowercased() ?? ""
        let tenBitH264 = codec == "h264" && ((video?.bitDepth ?? 8) > 8 || video?.profile?.contains("10") == true)
        let copies = (codec == "h264" && !tenBitH264) || codec == "hevc"
        let isMP4 = (source.container ?? "").split(separator: ",").contains { ["mp4", "m4v", "mov"].contains($0) }
        let playableAudio = audio == nil || ["aac", "ac3", "eac3", "mp3", "alac", "flac"].contains(audio?.codec?.lowercased() ?? "")
        let firstAudio = audio == nil || source.streams("Audio").first?.index == audio?.index
        let path = "/Videos/\(d.id)/stream.mp4"
        let small = d.quality == .small && (source.bitrate ?? .max) > 4_000_000

        if !small, copies, isMP4, playableAudio, firstAudio {
            return (Server.shared.signedURL(path, ["static": "true", "mediaSourceId": source.id]), source.size ?? 0)
        }
        var q: Query = ["mediaSourceId": source.id, "deviceId": Server.deviceId, "playSessionId": UUID().uuidString, "audioStreamIndex": audio.map { String($0.index) }, "context": "Streaming"]
        let seconds = d.item.seconds
        if !small, copies {
            q.merge(["videoCodec": codec, "audioCodec": "aac,ac3,eac3", "maxAudioChannels": "6"]) { $1 }
            return (Server.shared.signedURL(path, q), source.size ?? 0)
        }
        let rate = small ? 3_000_000 : min(source.bitrate ?? 8_000_000, 8_000_000)
        q.merge(["videoCodec": "h264", "allowVideoStreamCopy": "false", "videoBitRate": String(rate), "audioCodec": "aac", "audioBitRate": "160000", "maxAudioChannels": "2",
                 "maxHeight": small ? "720" : "1080", "maxWidth": small ? "1280" : "1920"]) { $1 }
        return (Server.shared.signedURL(path, q), Int64(Double(rate + 160_000) / 8 * seconds))
    }

    func remove(_ id: String) {
        session.getAllTasks { tasks in tasks.filter { $0.taskDescription == id }.forEach { $0.cancel() } }
        all.removeAll { $0.id == id }
        try? FileManager.default.removeItem(at: Download.folder(id))
    }

    func retry(_ d: Download) async throws { try await add(d.item, quality: d.quality) }

    // MARK: Steps

    private func change(_ id: String, save: Bool = true, _ edit: (inout Download) -> Void) {
        guard let i = all.firstIndex(where: { $0.id == id }) else { return }
        edit(&all[i])
        if save { all[i].save() }
    }

    private func fail(_ id: String, _ why: String) {
        change(id) {
            $0.state = .failed
            $0.error = why
        }
    }

    private func savePictures(_ d: Download) async {
        for (name, url) in [("poster.jpg", Jellyfin.poster(d.item, width: 500)), ("still.jpg", d.item.isEpisode ? Jellyfin.still(d.item) : Jellyfin.landscape(d.item).art)] {
            guard let url, let (data, r) = try? await Server.http.data(from: url), (r as? HTTPURLResponse)?.statusCode == 200, entry(d.id) != nil else { continue }
            try? data.write(to: d.folder.appending(path: name))
        }
    }

    private func finish(_ id: String) async {
        guard let d = all.first(where: { $0.id == id }) else { return }
        do {
            let url = d.videoURL
            try await Task.detached { try VideoFile.fixHEVCMark(url) }.value
            try await VideoFile.check(url, expected: d.item.seconds)
            let size = try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64 ?? 0
            change(id) {
                $0.state = .done
                $0.error = nil
                $0.size = size
            }
            await fetchSubtitles()
        } catch {
            try? FileManager.default.removeItem(at: d.videoURL)
            fail(id, (error as? LocalizedError)?.errorDescription ?? "This file can't be played.")
        }
    }

    /// Where each one was watched to since it was downloaded, here or on another device.
    func updateWatched() async {
        let ids = mine.filter { $0.state == .done }.map(\.id)
        for from in stride(from: 0, to: ids.count, by: 50) {
            guard let l = try? await Jellyfin.list(["ids": ids[from..<min(from + 50, ids.count)].joined(separator: ",")]) else { return }
            for it in l.items where entry(it.id)?.item.userData != it.userData { change(it.id) { $0.item.userData = it.userData } }
        }
    }

    /// Subtitles come after the video, one track at a time: the server reads the whole file to pull them out.
    func fetchSubtitles() async {
        guard !fetchingSubtitles, Server.shared.endpoint != nil else { return }
        fetchingSubtitles = true
        defer { fetchingSubtitles = false }
        for d in mine where d.state == .done {
            for index in d.missingSubtitles {
                do {
                    let file = try await WebVTT.fetch(item: d.id, source: d.sourceId, index: index)
                    guard entry(d.id) != nil else { break }
                    try file.write(to: d.folder.appending(path: "subtitles-\(index).vtt"), atomically: true, encoding: .utf8)
                } catch let e as HTTPError where e.status != 401 {
                    // the server can't read this track, so stop asking for it
                } catch {
                    return // no connection: next time
                }
                change(d.id) { $0.missingSubtitles.removeAll { $0 == index } }
            }
        }
    }
}

extension Downloads: URLSessionDownloadDelegate {
    // The session calls back on the main queue.
    nonisolated func urlSession(_: URLSession, downloadTask task: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten got: Int64, totalBytesExpectedToWrite total: Int64) {
        MainActor.assumeIsolated {
            guard let id = task.taskDescription, let d = all.first(where: { $0.id == id }) else { return }
            // a few updates a second are enough for a progress bar
            guard d.state != .loading || Date.now.timeIntervalSince(lastSave) > 0.5 else { return }
            lastSave = .now
            change(id, save: d.state != .loading) {
                $0.state = .loading
                $0.received = got
                if total > 0 { $0.expected = total }
            }
        }
    }

    nonisolated func urlSession(_: URLSession, downloadTask task: URLSessionDownloadTask, didFinishDownloadingTo file: URL) {
        // the file is gone as soon as this returns, so it is moved right here
        MainActor.assumeIsolated {
            guard let id = task.taskDescription, let d = all.first(where: { $0.id == id }) else { return }
            let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else { return fail(id, "The server answered with error \(status).") }
            do {
                try? FileManager.default.removeItem(at: d.videoURL)
                try FileManager.default.moveItem(at: file, to: d.videoURL)
            } catch {
                return fail(id, "The file couldn't be saved.")
            }
            change(id) { $0.state = .finishing }
            Task { await finish(id) }
        }
    }

    nonisolated func urlSession(_: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error, (error as? URLError)?.code != .cancelled else { return }
        MainActor.assumeIsolated {
            if let id = task.taskDescription { fail(id, error.localizedDescription) }
        }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession _: URLSession) {
        MainActor.assumeIsolated {
            backgroundDone?()
            backgroundDone = nil
        }
    }
}

/// Where downloads were watched to without a connection. Sent to the server once it answers again.
@MainActor
enum OfflineProgress {
    struct Spot: Codable { var seconds: Double; var played: Bool; var at: Date }
    private static let key = "offlineProgress"
    private static var store: String { key + "." + (Server.shared.session?.userId ?? "") }

    static var spots: [String: Spot] {
        get { UserDefaults.standard.data(forKey: store).flatMap { try? JSONDecoder().decode([String: Spot].self, from: $0) } ?? [:] }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: store) }
    }

    /// The same rule Jellyfin uses: nearly at the end counts as watched, the first moments don't count.
    static func spot(_ seconds: Double, of duration: Double) -> Spot? {
        guard duration > 0, seconds > duration * 0.05 || seconds > 300 else { return nil }
        let played = seconds > duration * 0.9
        return Spot(seconds: played ? 0 : seconds, played: played, at: .now)
    }

    static func save(_ id: String, seconds: Double, of duration: Double) { if let s = spot(seconds, of: duration) { spots[id] = s } }
    static func clear(_ id: String) { spots[id] = nil }

    static func send() async {
        guard Server.shared.endpoint != nil else { return }
        for (id, s) in spots {
            guard let now = try? await Jellyfin.userData(id) else { continue }
            // watched further on another device since
            if let other = Format.date(now.lastPlayedDate), other > s.at {
                clear(id)
                continue
            }
            var body: [String: Any] = ["PlaybackPositionTicks": Int64(s.seconds * ticksPerSecond), "LastPlayedDate": s.at.ISO8601Format()]
            if s.played { body["Played"] = true }
            if (try? await Jellyfin.setUserData(id, body)) != nil { clear(id) }
        }
        NotificationCenter.default.post(name: .watchedChanged, object: nil)
    }
}

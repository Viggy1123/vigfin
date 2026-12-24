import AVFoundation
import Foundation

enum DownloadQuality: String, Codable, CaseIterable {
    case original, small
    var label: String { self == .original ? "Original quality" : "Smaller file (720p)" }
}

/// One downloaded or downloading title. Everything about it is in its own folder, described by info.json.
struct Download: Codable, Identifiable, Hashable {
    enum State: String, Codable { case waiting, loading, finishing, done, failed }

    var item: Item
    var sourceId: String
    var audio: Int?
    var quality: DownloadQuality
    var state: State = .waiting
    var error: String?
    var received: Int64 = 0
    /// Known for files taken as they are, a guess for repacked ones.
    var expected: Int64 = 0
    var size: Int64 = 0
    /// Who downloaded it, so another account on the same phone doesn't see it.
    var userId: String
    /// Text subtitle tracks still to be fetched.
    var missingSubtitles: [Int] = []
    var added = Date.now

    var id: String { item.id }
    var progress: Double { expected > 0 ? min(Double(received) / Double(expected), 0.99) : 0 }

    static let root: URL = {
        var u = URL.applicationSupportDirectory.appending(path: "Downloads", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        var v = URLResourceValues()
        v.isExcludedFromBackup = true // gigabytes of video don't belong in an iCloud backup
        try? u.setResourceValues(v)
        return u
    }()

    static func folder(_ id: String) -> URL { root.appending(path: id, directoryHint: .isDirectory) }
    var folder: URL { Self.folder(id) }
    var videoURL: URL { folder.appending(path: "video.mp4") }
    var posterURL: URL? { existing("poster.jpg") }
    var stillURL: URL? { existing("still.jpg") }
    private func existing(_ name: String) -> URL? {
        let u = folder.appending(path: name)
        return FileManager.default.fileExists(atPath: u.path) ? u : nil
    }

    var subtitleStreams: [MediaStream] {
        (item.mediaSources?.first { $0.id == sourceId } ?? item.mediaSources?.first)?.streams("Subtitle").filter(Subtitles.isText) ?? []
    }

    func captions(_ index: Int) -> [Cue] {
        (try? String(contentsOf: folder.appending(path: "subtitles-\(index).vtt"), encoding: .utf8)).map(WebVTT.parse) ?? []
    }

    func save() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? JSONEncoder().encode(self).write(to: folder.appending(path: "info.json"), options: .atomic)
    }

    static func loadAll() -> [Download] {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return folders.compactMap { try? JSONDecoder().decode(Download.self, from: Data(contentsOf: $0.appending(path: "info.json"))) }.sorted { $0.added < $1.added }
    }
}

enum VideoFile {
    /// Apple's player only shows HEVC marked "hvc1". The server's repacked MP4 says "hev1", although its decoder
    /// settings are where "hvc1" wants them, so renaming the mark in the file's header is all it takes.
    static func fixHEVCMark(_ url: URL) throws {
        let f = try FileHandle(forUpdating: url)
        defer { try? f.close() }
        var at: UInt64 = 0
        // walk the top-level boxes up to the header ("moov")
        while let head = try f.read(upToCount: 16), head.count >= 8 {
            var size = UInt64(be32(head, 0))
            if size == 1, head.count == 16 { size = UInt64(be32(head, 8)) << 32 | UInt64(be32(head, 12)) }
            guard size >= 8 else { return }
            if head[4..<8].elementsEqual("moov".utf8) {
                try f.seek(toOffset: at)
                guard size < 64 << 20, let moov = try f.read(upToCount: Int(size)) else { return }
                // sample description: size, "stsd", version, count, entry size, entry type
                var from = moov.startIndex
                while let r = moov.range(of: Data("stsd".utf8), in: from..<moov.endIndex) {
                    let type = r.upperBound + 12
                    if type + 4 <= moov.endIndex, moov[type..<type + 4].elementsEqual("hev1".utf8) {
                        try f.seek(toOffset: at + UInt64(type - moov.startIndex))
                        try f.write(contentsOf: Data("hvc1".utf8))
                    }
                    from = r.upperBound
                }
                return
            }
            at += size
            try f.seek(toOffset: at)
        }
    }

    private static func be32(_ d: Data, _ i: Int) -> UInt32 { d[d.startIndex + i..<d.startIndex + i + 4].reduce(0) { $0 << 8 | UInt32($1) } }

    struct CutShort: LocalizedError { var errorDescription: String? { "The download was cut short. Try again." } }
    struct Unplayable: LocalizedError { var errorDescription: String? { "This file doesn't play on an iPhone. Try the smaller size." } }

    /// The server can stop halfway without saying so, so look at what really arrived.
    static func check(_ url: URL, expected: Double) async throws {
        let asset = AVURLAsset(url: url)
        guard try await asset.load(.isPlayable), try await !asset.loadTracks(withMediaType: .video).isEmpty else { throw Unplayable() }
        let seconds = try await asset.load(.duration).seconds
        if expected > 0, seconds < expected * 0.95 - 5 { throw CutShort() }
    }
}

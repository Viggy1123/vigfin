import Foundation

/// Which subtitle track to use; the same rules as src/lib/subtitles.ts. "Off" still shows the English lines for
/// foreign dialogue when the video has them (a "forced" track), like the big streaming apps do.
enum Subtitles {
    static let off = -1
    private static let key = "subtitles" // remembered choice: "off", "on" (a track without a language), or a language

    static func isEnglish(_ s: MediaStream) -> Bool { s.language.map { $0.lowercased() == "en" || $0.lowercased() == "eng" || $0.lowercased().hasPrefix("en-") } ?? false }
    static func isText(_ s: MediaStream) -> Bool { s.isTextSubtitleStream ?? (s.deliveryMethod == "External" || s.deliveryMethod == "Hls") }

    /// Only the foreign-language lines. Many files say so in the track's name instead of setting the flag.
    static func isForced(_ s: MediaStream) -> Bool {
        let name = "\(s.title ?? "") \(s.displayTitle ?? "")".lowercased()
        return s.isForced == true || (name.contains(/\bforced\b|foreign (parts|dialog|audio)/) && !name.contains(/\b(non|not)[- ]?forced\b/))
    }

    private static func subs(_ streams: [MediaStream]) -> [MediaStream] { streams.filter { $0.type == "Subtitle" } }

    /// What shows while subtitles are off: the forced English track, one without a language, or nothing.
    static func offTrack(_ streams: [MediaStream]) -> Int {
        let forced = subs(streams).filter { isForced($0) && isText($0) }
        return (forced.first(where: isEnglish) ?? forced.first { ($0.language ?? "und") == "und" })?.index ?? off
    }

    /// The tracks to offer next to Off.
    static func listed(_ streams: [MediaStream]) -> [MediaStream] {
        let quiet = offTrack(streams)
        return subs(streams).filter { $0.index != quiet && !(isForced($0) && isEnglish($0) && isText($0)) }
    }

    static func isOff(_ index: Int, _ streams: [MediaStream]) -> Bool { index == off || index == offTrack(streams) }

    /// The track a video starts with: the remembered language, else what Jellyfin picked, else off.
    static func starting(_ streams: [MediaStream], serverPick: Int?, remembered: String? = UserDefaults.standard.string(forKey: key)) -> Int {
        if remembered == "off" { return offTrack(streams) }
        let full = subs(streams).filter { !isForced($0) }
        if let r = remembered, r != "on", let s = full.first(where: { $0.language == r && isText($0) }) { return s.index }
        return full.first { $0.index == serverPick }?.index ?? offTrack(streams)
    }

    static func remember(_ index: Int, _ streams: [MediaStream]) {
        let s = subs(streams).first { $0.index == index }
        UserDefaults.standard.set(s.map { isForced($0) ? "off" : $0.language ?? "on" } ?? "off", forKey: key)
    }

    /// Is this track drawn into the picture by the server?
    static func isBurned(_ index: Int?, _ streams: [MediaStream]) -> Bool {
        subs(streams).first { $0.index == index }.map { !isText($0) } ?? false
    }

    /// Jellyfin's own label without the file details: "English - SUBRIP - External" becomes "English".
    static func label(_ s: MediaStream) -> String {
        let noise = Set(["subrip", "srt", "ass", "ssa", "webvtt", "vtt", "mov_text", "ttml", "external", "default", "forced"])
        let full = s.displayTitle ?? ""
        let name = full.components(separatedBy: " - ").filter { !noise.contains($0.trimmingCharacters(in: .whitespaces).lowercased()) }.joined(separator: " - ")
        let language = s.language.flatMap { $0 == "und" ? nil : Locale(identifier: "en").localizedString(forLanguageCode: $0) }
        let base = !name.isEmpty ? name : language ?? (full.isEmpty ? "Track \(s.index)" : full)
        return base + (s.type == "Subtitle" && isForced(s) ? " (foreign parts only)" : "")
    }
}

/// One line of a subtitle file and when it shows.
struct Cue: Equatable {
    var start: Double
    var end: Double
    var text: String
    var top: Bool
}

enum WebVTT {
    static func parse(_ file: String) -> [Cue] {
        let blocks = file.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n\n")
        return blocks.compactMap { block -> Cue? in
            let lines = block.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
            guard let at = lines.firstIndex(where: { $0.contains("-->") }) else { return nil }
            let times = lines[at].components(separatedBy: "-->")
            guard let start = seconds(times[0]), let end = seconds(times[1]) else { return nil }
            let raw = lines[(at + 1)...].joined(separator: "\n")
            // Jellyfin leaves the "top of the picture" tag of SRT and ASS files in the text
            let top = raw.contains(/\{\\an[789]\}/) || isHigh(settings: times[1])
            let text = raw.replacing(/\{\\[^}]*\}/, with: "").replacing(/<[^>]*>/, with: "")
                .replacing("&lt;", with: "<").replacing("&gt;", with: ">").replacing("&nbsp;", with: " ").replacing("&lrm;", with: "").replacing("&rlm;", with: "").replacing("&amp;", with: "&")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return text.isEmpty ? nil : Cue(start: start, end: end, text: text, top: top)
        }.sorted { $0.start < $1.start }
    }

    private static func isHigh(settings: String) -> Bool {
        guard let m = settings.firstMatch(of: /line:(\d+)(\.\d+)?(%?)/), let n = Int(m.1) else { return false }
        return n < (m.3.isEmpty ? 5 : 40)
    }

    /// "01:02:03.500 line:90%" and "02:03.500"
    static func seconds(_ s: String) -> Double? {
        guard let clock = s.split(whereSeparator: { $0 == " " || $0 == "\t" }).first else { return nil }
        let parts = clock.replacingOccurrences(of: ",", with: ".").split(separator: ":").map { Double($0) }
        guard parts.count >= 2, !parts.contains(where: { $0 == nil }) else { return nil }
        return parts.reduce(0) { $0 * 60 + $1! }
    }

    /// Fetches a subtitle file, and keeps trying while the server is still preparing it. The first time, Jellyfin
    /// reads the whole video to pull its subtitles out, which takes minutes on a big file.
    @MainActor
    static func fetch(item: String, source: String, index: Int) async throws -> String {
        guard let url = Server.shared.signedURL("/Videos/\(item)/\(source)/Subtitles/\(index)/0/Stream.vtt") else { throw NotReachable() }
        var wait = 3.0
        var refusals = 0
        for _ in 0..<60 {
            var r = URLRequest(url: url, timeoutInterval: 300)
            r.setValue(Server.shared.authorization, forHTTPHeaderField: "Authorization")
            var status = 0
            if let (data, response) = try? await Server.http.data(for: r) {
                status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if status == 200 { return String(decoding: data, as: UTF8.self) }
            }
            try Task.checkCancellation()
            // a 500 means Jellyfin itself gave up, and every retry makes it read the whole video again
            if status == 500 { refusals += 1 }
            if ((400..<500).contains(status) && status != 408 && status != 429) || refusals >= 3 { throw HTTPError(status: status) }
            try await Task.sleep(for: .seconds(wait))
            wait = min(wait * 2, 20)
        }
        throw NotReachable()
    }
}

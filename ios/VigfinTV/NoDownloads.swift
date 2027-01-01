import Foundation

// An Apple TV has nowhere to keep downloads, so for the shared code there simply are none.

struct Download {
    var sourceId = ""
    var subtitleStreams: [MediaStream] { [] }
    var videoURL: URL { URL(filePath: "/") }
    func captions(_: Int) -> [Cue] { [] }
}

@MainActor
final class Downloads {
    static let shared = Downloads()
    func start() {}
    func fetchSubtitles() async {}
    func finished(_: String) -> Download? { nil }
    func episode(after _: Item) -> Item? { nil }
}

@MainActor
enum OfflineProgress {
    struct Spot { var seconds: Double }
    static let spots: [String: Spot] = [:]
    static func save(_: String, seconds _: Double, of _: Double) {}
    static func clear(_: String) {}
    static func send() async {}
}

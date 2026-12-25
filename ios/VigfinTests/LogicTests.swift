import XCTest
@testable import Vigfin

final class LogicTests: XCTestCase {
    private func sub(_ i: Int, _ language: String?, _ title: String, forced: Bool = false, text: Bool = true) -> MediaStream {
        MediaStream(index: i, type: "Subtitle", language: language, displayTitle: title, isForced: forced, isTextSubtitleStream: text)
    }

    func testReadsJellyfinAnswers() throws {
        let json = #"{"Items":[{"Id":"a","Name":"Pilot","Type":"Episode","ParentIndexNumber":1,"IndexNumber":2,"RunTimeTicks":36000000000,"SeriesName":"Show","UserData":{"PlayedPercentage":50,"PlaybackPositionTicks":18000000000,"Played":false},"ImageTags":{"Primary":"x"},"Trickplay":{"a1":{"320":{"Width":320,"Height":180,"TileWidth":10,"TileHeight":10,"ThumbnailCount":5,"Interval":10000}}}}],"TotalRecordCount":1}"#
        let it = try JSON.decoder.decode(ItemList.self, from: Data(json.utf8)).items[0]
        XCTAssertEqual(it.episodeLabel, "S1:E2")
        XCTAssertEqual(it.progress, 0.5)
        XCTAssertEqual(it.runtimeText, "1h 0m")
        XCTAssertEqual(it.imageTags?["Primary"], "x")
        XCTAssertEqual(it.trickplay?["a1"]?["320"]?.width, 320)
        XCTAssertNotNil(Format.date("2026-12-24T20:00:00.0000000Z"))
    }

    func testOffStillShowsForcedEnglish() {
        let all = [sub(2, "eng", "English - SUBRIP"), sub(3, "eng", "Forced - English - SUBRIP", forced: true), sub(4, "spa", "Spanish"), sub(5, "eng", "English - PGSSUB", text: false)]
        XCTAssertEqual(Subtitles.offTrack(all), 3)
        XCTAssertEqual(Subtitles.listed(all).map(\.index), [2, 4, 5])
        XCTAssertTrue(Subtitles.isOff(3, all))
        XCTAssertEqual(Subtitles.starting(all, serverPick: 2, remembered: "off"), 3)
        XCTAssertEqual(Subtitles.starting(all, serverPick: nil, remembered: "spa"), 4)
        XCTAssertEqual(Subtitles.starting(all, serverPick: 2, remembered: nil), 2)
        XCTAssertEqual(Subtitles.starting(all, serverPick: 3, remembered: nil), 3)
        XCTAssertTrue(Subtitles.isBurned(5, all))
        XCTAssertFalse(Subtitles.isForced(sub(1, "eng", "English (non-forced)")))
        XCTAssertEqual(Subtitles.label(all[0]), "English")
    }

    func testLeavesNoTinyLastPiece() {
        XCTAssertNil(Playback.segmentLength(for: 1_800_000_000))
        XCTAssertNil(Playback.segmentLength(for: 1_820_000_000))
        XCTAssertEqual(Playback.segmentLength(for: 1_800_210_000), 7)
        XCTAssertEqual(Playback.segmentLength(for: 1_830_210_000), 6)
        XCTAssertNil(Playback.segmentLength(for: nil))
    }

    func testReadsSubtitleFiles() {
        let file = "WEBVTT\n\nRegion: id:subtitle width:80%\n\n00:00:01.000 --> 00:00:02.500 region:subtitle line:90%\nHello <i>there</i>\nsecond &amp; line\n\n1\n01:00:03.000 --> 01:00:04.000\n{\\an8}Up here\n"
        XCTAssertEqual(WebVTT.parse(file), [Cue(start: 1, end: 2.5, text: "Hello there\nsecond & line", top: false), Cue(start: 3603, end: 3604, text: "Up here", top: true)])
        XCTAssertEqual(WebVTT.seconds("02:03.500"), 123.5)
    }

    func testSearchKeepsCloseNames() {
        let items = ["Spider-Man", "Schindler's List", "The Spy"].map { Item(id: $0, name: $0, type: "Movie") }
        XCTAssertEqual(Search.closeMatches(items, "spiderman").map(\.name), ["Spider-Man"])
        XCTAssertEqual(Search.closeMatches(items, "schindlers").map(\.name), ["Schindler's List"])
        XCTAssertEqual(Search.closeMatches(items, "sp").count, 2)
    }

    func testAddresses() {
        XCTAssertEqual(Server.tidy(" 192.168.1.5:8097/ "), "http://192.168.1.5:8097")
        XCTAssertEqual(Server.tidy("my-server:8097"), "http://my-server:8097")
        XCTAssertEqual(Server.tidy("media.example.com"), "https://media.example.com")
        XCTAssertEqual(Server.tidy("http://media.example.com/"), "http://media.example.com")
    }

    func testAutoQuality() {
        XCTAssertEqual(Quality.cap(forNetwork: 15_000_000), 10_000_000)
        XCTAssertEqual(Quality.cap(forNetwork: 6_000_000), 4_000_000)
        XCTAssertEqual(Quality.cap(forNetwork: 3_000_000), 2_000_000)
    }

    @MainActor
    func testOfflineSpots() {
        XCTAssertNil(OfflineProgress.spot(20, of: 6000))
        XCTAssertEqual(OfflineProgress.spot(3000, of: 6000)?.seconds, 3000)
        XCTAssertEqual(OfflineProgress.spot(5900, of: 6000)?.played, true)
    }

    @MainActor
    func testWhatADownloadAsksFor() {
        Server.shared.endpoint = Endpoint(origin: "http://x", isVigfin: true)
        func ask(_ container: String, _ video: MediaStream, audio: String = "aac", quality: DownloadQuality = .original) -> String {
            let s = MediaSource(id: "s", container: container, size: 9, bitrate: 20_000_000, mediaStreams: [video, MediaStream(index: 1, type: "Audio", codec: audio)])
            let d = Download(item: Item(id: "i", name: "", type: "Movie"), sourceId: "s", audio: 1, quality: quality, userId: "")
            return Downloads.request(d, s).url?.query() ?? ""
        }
        let h264 = MediaStream(index: 0, type: "Video", codec: "h264", profile: "High")
        let anime = MediaStream(index: 0, type: "Video", codec: "h264", profile: "High 10")
        let hevc = MediaStream(index: 0, type: "Video", codec: "hevc")
        XCTAssertTrue(ask("mov,mp4,m4a", h264).contains("static=true"))
        XCTAssertTrue(ask("mkv", hevc, audio: "dts").contains("videoCodec=hevc"))
        XCTAssertFalse(ask("mkv", hevc).contains("allowVideoStreamCopy=false"))
        XCTAssertTrue(ask("mkv", anime).contains("allowVideoStreamCopy=false"))
        XCTAssertTrue(ask("mp4", h264, quality: .small).contains("maxHeight=720"))
    }

    func testRenamesTheHEVCMark() throws {
        func box(_ type: String, _ body: Data) -> Data {
            var d = Data()
            withUnsafeBytes(of: UInt32(body.count + 8).bigEndian) { d.append(contentsOf: $0) }
            return d + Data(type.utf8) + body
        }
        let stsd = box("stsd", Data(count: 4) + Data([0, 0, 0, 1]) + box("hev1", Data(count: 20)))
        let file = box("ftyp", Data(count: 12)) + box("moov", box("trak", stsd)) + box("mdat", Data("hev1 stsd".utf8))
        let url = URL.temporaryDirectory.appending(path: "mark.mp4")
        try file.write(to: url)
        try VideoFile.fixHEVCMark(url)
        let now = try Data(contentsOf: url)
        XCTAssertEqual(now.count, file.count)
        XCTAssertNotNil(now.range(of: Data("hvc1".utf8)))
        // the video data itself is left alone
        XCTAssertEqual(now.suffix(9), Data("hev1 stsd".utf8))
    }
}

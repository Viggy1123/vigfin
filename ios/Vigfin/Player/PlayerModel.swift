import AVFoundation
import AVKit
import Combine
import SwiftUI

extension Notification.Name {
    /// Something was watched or marked, so rows like Continue Watching are out of date.
    static let watchedChanged = Notification.Name("vigfin.watchedChanged")
}

/// One playing video: what is loaded, where it is, and everything around it (subtitles, next episode, lock screen,
/// Picture in Picture, AirPlay). Lives outside the player screen, so playback goes on in Picture in Picture.
@MainActor
@Observable
final class PlayerModel: NSObject {
    let player = AVPlayer()
    private(set) var item: Item
    let channel: Channel?
    /// Set when the video plays from a download.
    private(set) var download: Download?

    // What the screen shows
    private(set) var time = 0.0
    private(set) var duration = 0.0
    private(set) var buffered = 0.0
    private(set) var playing = false
    private(set) var waiting = true
    private(set) var error: String?
    private(set) var toast: String?
    private(set) var streams: [MediaStream] = []
    private(set) var audio: Int?
    private(set) var subtitle = Subtitles.off
    private(set) var plan: PlaybackPlan?
    private(set) var segments: [Segment] = []
    private(set) var trickplay: TrickplayInfo?
    private(set) var episodes: [Item] = []
    private(set) var next: Item?
    private(set) var onTV = false
    private(set) var inPiP = false
    private(set) var cues: [Cue] = []
    private(set) var captions: [Cue] = []
    private(set) var captionNote: String?
    var speed: Float = 1 {
        didSet {
            player.defaultRate = speed
            if playing { player.rate = speed }
        }
    }
    /// nil is Auto.
    private(set) var quality = UserDefaults.standard.object(forKey: "quality") as? Int
    private(set) var autoCap = Playback.original
    var fill = false { didSet { surface.playerLayer.videoGravity = fill ? .resizeAspectFill : .resizeAspect } }

    var onClose: () -> Void = {}
    /// Show the player screen again, after Picture in Picture.
    var onRestore: () -> Void = {}
    var onMinimize: () -> Void = {}

    @ObservationIgnored let surface = PlayerSurfaceView()
    @ObservationIgnored private var pip: AVPictureInPictureController?
    @ObservationIgnored private var restoring = false
    @ObservationIgnored private var watchers: Set<AnyCancellable> = []
    @ObservationIgnored private var itemWatchers: Set<AnyCancellable> = []
    @ObservationIgnored private var ticker: Any?
    /// The real position. Not read from the player when saving, because its clock says 0 until a stream has loaded,
    /// which would erase the resume point.
    @ObservationIgnored private var position = 0.0
    /// Goes up with every load, so an answer that arrives late is dropped.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var jumping = false
    @ObservationIgnored private var tries = Tries()
    @ObservationIgnored private var tvAddress: String?
    @ObservationIgnored private var lastReport = Date.distantPast
    @ObservationIgnored private var loadedAt = Date.distantPast
    @ObservationIgnored private var stalls: [Date] = []
    /// When the stream broke off lately.
    @ObservationIgnored private var breaks: [Date] = []
    @ObservationIgnored private var measuring = false
    @ObservationIgnored private var captionTask: Task<Void, Never>?
    @ObservationIgnored private var toastTask: Task<Void, Never>?
    @ObservationIgnored private var closed = false
    @ObservationIgnored private lazy var nowPlaying = NowPlaying(self)

    /// What was already tried because a stream didn't play.
    private struct Tries { var avoidDirect = false; var reencode = false }

    var isLive: Bool { channel != nil }
    var isOffline: Bool { download != nil }
    var canPiP: Bool { AVPictureInPictureController.isPictureInPictureSupported() }

    init(item: Item, from start: Double? = nil) {
        self.item = item
        channel = nil
        super.init()
        begin()
        open(at: start ?? Self.resume(item))
    }

    init(channel: Channel) {
        self.channel = channel
        item = Item(id: channel.id, name: channel.name, type: "TvChannel")
        super.init()
        begin()
        Task { await loadChannel() }
    }

    private func begin() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        // subtitles are drawn by the app; the system must not switch on its own
        player.appliesMediaSelectionCriteriaAutomatically = false
        player.allowsExternalPlayback = true
        player.usesExternalPlaybackWhileExternalScreenIsActive = true
        if UserDefaults.standard.bool(forKey: "playLocked") { player.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible }
        surface.playerLayer.player = player
        if canPiP {
            pip = AVPictureInPictureController(playerLayer: surface.playerLayer)
            pip?.canStartPictureInPictureAutomaticallyFromInline = true
            pip?.delegate = self
        }
        player.publisher(for: \.timeControlStatus).receive(on: DispatchQueue.main).sink { [weak self] s in
            guard let self else { return }
            let was = playing
            playing = s != .paused
            waiting = s == .waitingToPlayAtSpecifiedRate
            if was != playing {
                report(.progress)
                nowPlaying.update()
            }
        }.store(in: &watchers)
        player.publisher(for: \.isExternalPlaybackActive).removeDuplicates().dropFirst().receive(on: DispatchQueue.main).sink { [weak self] on in
            self?.tvChanged(on)
        }.store(in: &watchers)
        let center = NotificationCenter.default
        center.publisher(for: AVAudioSession.interruptionNotification).receive(on: DispatchQueue.main).sink { [weak self] n in
            // a phone call ended: carry on if the system says so
            guard let type = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, type == AVAudioSession.InterruptionType.ended.rawValue,
                  let raw = n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt, AVAudioSession.InterruptionOptions(rawValue: raw).contains(.shouldResume) else { return }
            self?.player.play()
        }.store(in: &watchers)
        center.publisher(for: AVPlayer.rateDidChangeNotification, object: player).sink { n in
            NSLog("VIGTRACE rate \(String(describing: (n.object as? AVPlayer)?.rate)) \(n.userInfo ?? [:]) \((n.object as? AVPlayer)?.currentTime().seconds ?? -1)")
        }.store(in: &watchers)
        center.publisher(for: UIApplication.didEnterBackgroundNotification).sink { [weak self] _ in self?.report(.progress) }.store(in: &watchers)
        ticker = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] t in
            MainActor.assumeIsolated { self?.tick(t.seconds) }
        }
        nowPlaying.start()
    }

    // MARK: Loading

    /// Watched here without a connection counts before what the server knew.
    static func resume(_ item: Item) -> Double { OfflineProgress.spots[item.id]?.seconds ?? Double(item.resumeTicks) / ticksPerSecond }

    private func open(at start: Double) {
        position = start
        time = start
        duration = item.seconds
        let id = item.id
        if let d = Downloads.shared.finished(id) {
            openDownload(d, at: start)
        } else {
            Task { await load() }
        }
        Task {
            // the list a video was opened from carries less than its own page
            if let full = try? await Jellyfin.item(id), id == item.id {
                item = full
                duration = duration > 0 ? duration : full.seconds
                nowPlaying.update()
            }
            guard id == item.id else { return }
            segments = await Jellyfin.segments(id)
            await loadTrickplay()
            await loadEpisodes()
        }
    }

    private func openDownload(_ d: Download, at start: Double) {
        download = d
        streams = d.subtitleStreams
        subtitle = Subtitles.starting(streams, serverPick: nil)
        put(AVURLAsset(url: d.videoURL), startAt: start, autoplay: true)
        loadCaptions()
    }

    /// Loads the stream, or loads it again after a change of track, quality or TV.
    private func load(audio: Int? = nil, subtitle: Int? = nil, autoplay: Bool = true) async {
        generation += 1
        let me = generation
        error = nil
        waiting = true
        let old = plan
        var o = Playback.Options(startTicks: Int64(position * ticksPerSecond))
        o.runtime = item.runTimeTicks
        o.audio = audio ?? self.audio
        // the first time, let the server pick; -1 asks for none
        o.subtitle = subtitle ?? (old != nil || UserDefaults.standard.string(forKey: "subtitles") == "off" ? self.subtitle : nil)
        o.sourceId = old?.source.id
        o.maxBitrate = quality ?? autoCap
        o.reencode = tries.reencode
        o.base = tvAddress
        o.avoidDirect = tries.avoidDirect
        o.systemSubtitles = wantsSystemCaptions(o.subtitle)
        do {
            var p = try await Playback.plan(item.id, o)
            var pick = o.subtitle ?? Subtitles.off
            if old == nil, subtitle == nil {
                let served = p.source.defaultSubtitleStreamIndex
                pick = Subtitles.starting(p.streams, serverPick: served)
                // the server was about to draw a different track into the picture: ask again without it
                if pick != served, Subtitles.isBurned(served, p.streams) || Subtitles.isBurned(pick, p.streams) {
                    o.subtitle = pick
                    p = try await Playback.plan(item.id, o)
                }
            }
            if let old, !old.direct, old.playSessionId != p.playSessionId { Task { await Playback.stopEncoding(old.playSessionId) } }
            guard me == generation, !closed else {
                await Playback.stopEncoding(p.playSessionId)
                return
            }
            plan = p
            streams = p.streams
            self.audio = o.audio ?? p.source.defaultAudioStreamIndex
            let changed = self.subtitle != pick || cues.isEmpty
            self.subtitle = pick
            put(AVURLAsset(url: p.url), startAt: position, autoplay: autoplay)
            report(.start)
            if changed { loadCaptions() }
            pickTrickplaySource()
        } catch {
            if me == generation { self.error = error.localizedDescription }
        }
    }

    private func loadChannel() async {
        guard let channel else { return }
        do {
            let p = try await Playback.openChannel(channel.id)
            guard !closed else {
                await Playback.stopEncoding(p.playSessionId)
                if let l = p.liveStreamId { await Playback.closeLive(l) }
                return
            }
            plan = p
            put(AVURLAsset(url: p.url), startAt: nil, autoplay: true)
            report(.start)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func put(_ asset: AVURLAsset, startAt: Double?, autoplay: Bool) {
        itemWatchers = []
        loadedAt = .now
        jumping = (startAt ?? 0) > 1
        let i = AVPlayerItem(asset: asset)
        i.publisher(for: \.status).receive(on: DispatchQueue.main).sink { [weak self, weak i] s in
            guard let self, let i, player.currentItem === i else { return }
            if s == .failed { NSLog("VIGTRACE item failed %@", String(describing: i.error)); failed(i) }
            if s == .readyToPlay {
                if let startAt, startAt > 1 {
                    i.seek(to: CMTime(seconds: startAt, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600)) { [weak self] _ in
                        Task { @MainActor in self?.jumping = false }
                    }
                }
                if autoplay { player.play() }
                showSystemCaptions()
                nowPlaying.update()
            }
        }.store(in: &itemWatchers)
        i.publisher(for: \.duration).receive(on: DispatchQueue.main).sink { [weak self] d in
            if d.seconds.isFinite, d.seconds > 0 { self?.duration = d.seconds }
        }.store(in: &itemWatchers)
        i.publisher(for: \.loadedTimeRanges).receive(on: DispatchQueue.main).sink { [weak self] ranges in
            guard let self else { return }
            let now = CMTime(seconds: time, preferredTimescale: 600)
            buffered = ranges.map(\.timeRangeValue).first { $0.containsTime(now) }?.end.seconds ?? 0
        }.store(in: &itemWatchers)
        let center = NotificationCenter.default
        center.publisher(for: AVPlayerItem.didPlayToEndTimeNotification, object: i).receive(on: DispatchQueue.main).sink { [weak self] _ in self?.ended() }.store(in: &itemWatchers)
        center.publisher(for: AVPlayerItem.failedToPlayToEndTimeNotification, object: i).receive(on: DispatchQueue.main).sink { [weak self, weak i] n in
            let e = n.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
            NSLog("VIGTRACE failed %@ %@", String(describing: e), (i?.errorLog()?.events ?? []).map { "\($0.errorStatusCode) \($0.errorDomain) \($0.errorComment ?? "") \($0.uri ?? "")" }.joined(separator: " | "))
            self?.broke(e)
        }.store(in: &itemWatchers)
        center.publisher(for: AVPlayerItem.playbackStalledNotification, object: i).receive(on: DispatchQueue.main).sink { [weak self] _ in self?.stalled() }.store(in: &itemWatchers)
        player.replaceCurrentItem(with: i)
    }

    /// A stream that doesn't play is asked for again in a simpler form before giving up.
    private func failed(_ i: AVPlayerItem) {
        if isLive || isOffline {
            error = isLive ? "The channel stopped. Try again in a moment." : "This download can't be played. Delete it and download it again."
        } else if plan?.direct == true, !tries.avoidDirect {
            tries.avoidDirect = true
            Task { await load() }
        } else if !tries.reencode {
            tries.reencode = true
            Task { await load() }
        } else {
            error = i.error?.localizedDescription ?? "The video stopped loading."
        }
    }

    /// The stream stopped halfway, for a lost connection or a server that gave up on it: go on from the same spot.
    private func broke(_ e: Error?) {
        guard !isLive, !isOffline else {
            error = isLive ? "The channel stopped. Try again in a moment." : "This download can't be played. Delete it and download it again."
            return
        }
        breaks = breaks.filter { Date.now.timeIntervalSince($0) < 120 } + [.now]
        if breaks.count > 3 {
            error = e?.localizedDescription ?? "The video stopped loading."
        } else {
            Task { await load() }
        }
    }

    func retry() {
        error = nil
        breaks = []
        tries = Tries()
        Task { isLive ? await loadChannel() : await load() }
    }

    // MARK: Playing

    private func tick(_ t: Double) {
        guard t.isFinite, player.currentItem?.status == .readyToPlay else { return }
        if jumping { return } // on its way to the start position, the clock still says 0
        if playing || abs(t - time) > 0.4 { position = t }
        if abs(t - time) >= 0.25 { time = t }
        let showing = cues.isEmpty ? [] : cues.filter { $0.start <= t && t < $0.end }
        if showing != captions { captions = showing }
        if playing, Date.now.timeIntervalSince(lastReport) > 10 { report(.progress) }
    }

    func toggle() { NSLog("VIGTRACE toggle"); playing ? player.pause() : player.play() }

    func seek(to t: Double) {
        let t = max(0, duration > 0 ? min(t, duration - 1) : t)
        time = t
        position = t
        jumping = false
        captions = []
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: CMTime(seconds: 0.5, preferredTimescale: 600), toleranceAfter: CMTime(seconds: 0.5, preferredTimescale: 600)) { [weak self] _ in
            Task { @MainActor in self?.nowPlaying.update() }
        }
    }

    func skip(_ s: Double) { seek(to: time + s) }

    /// The skippable part being watched. Credits lead to the next episode when there is one.
    var segment: Segment? { segments.first { time >= $0.start && time < $0.end - 0.5 } }

    var skipLabel: String? {
        switch segment?.type {
        case "Intro": "Skip Intro"
        case "Recap": "Skip Recap"
        case "Preview": "Skip Preview"
        case "Commercial": "Skip Ad"
        case "Outro": next == nil ? "Skip Credits" : "Next Episode"
        default: next != nil && duration > 60 && time > duration - 45 ? "Next Episode" : nil
        }
    }

    func skipPart() {
        if skipLabel == "Next Episode", let next { go(to: next) } else if let s = segment { seek(to: s.end) }
    }

    func go(to e: Item) {
        finishCurrent()
        generation += 1
        item = e
        download = nil
        plan = nil
        streams = []
        audio = nil
        subtitle = Subtitles.off
        cues = []
        captions = []
        segments = []
        trickplay = nil
        next = nil
        tries = Tries()
        stalls = []
        error = nil
        buffered = 0
        open(at: e.isPlayed ? 0 : Self.resume(e))
    }

    private func ended() {
        position = duration
        if let next, UserDefaults.standard.object(forKey: "autoplayNext") as? Bool ?? true {
            go(to: next)
        } else {
            close()
        }
    }

    /// Ends playback and leaves the player.
    func close() {
        guard !closed else { return }
        finishCurrent()
        closed = true
        generation += 1
        captionTask?.cancel()
        if let ticker { player.removeTimeObserver(ticker) }
        ticker = nil
        watchers = []
        itemWatchers = []
        pip?.stopPictureInPicture()
        pip = nil
        player.pause()
        player.replaceCurrentItem(with: nil)
        nowPlaying.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        onClose()
    }

    // MARK: Telling the server

    private func report(_ moment: Playback.Moment) {
        guard let r = currentReport else { return }
        lastReport = .now
        if isOffline, moment != .start { OfflineProgress.save(item.id, seconds: position, of: duration) }
        Task { await Playback.report(moment, r) }
    }

    private var currentReport: Playback.Report? {
        guard plan != nil || isOffline else { return nil }
        return Playback.Report(itemId: item.id, sourceId: plan?.source.id ?? download?.sourceId ?? item.id, playSessionId: plan?.playSessionId ?? "download-\(item.id)",
                               ticks: isLive ? 0 : Int64(position * ticksPerSecond), paused: !playing, method: plan?.method ?? "DirectPlay",
                               audio: audio, subtitle: isOffline ? nil : subtitle, liveStreamId: plan?.liveStreamId)
    }

    private func finishCurrent() {
        guard let r = currentReport else { return }
        let plan = plan
        let offline = isOffline
        let id = item.id
        if offline { OfflineProgress.save(id, seconds: position, of: duration) }
        // the last position must arrive even when the app is being closed
        let task = UIApplication.shared.beginBackgroundTask()
        Task {
            let told = await Playback.report(.stopped, r)
            if offline, told { OfflineProgress.clear(id) }
            if let plan, !plan.direct { await Playback.stopEncoding(plan.playSessionId) }
            if let live = plan?.liveStreamId { await Playback.closeLive(live) }
            NotificationCenter.default.post(name: .watchedChanged, object: nil)
            UIApplication.shared.endBackgroundTask(task)
        }
    }

    // MARK: Tracks and quality

    var audios: [MediaStream] { isOffline ? [] : streams.filter { $0.type == "Audio" } }

    func choose(audio index: Int) {
        guard index != audio else { return }
        audio = index
        Task { await load(audio: index, autoplay: playing) }
    }

    func choose(subtitle picked: Int) {
        let index = picked == Subtitles.off ? Subtitles.offTrack(streams) : picked
        let redraw = Subtitles.isBurned(index, streams) || Subtitles.isBurned(subtitle, streams)
        subtitle = index
        if picked == Subtitles.off || !Subtitles.isBurned(index, streams) { Subtitles.remember(index, streams) }
        loadCaptions()
        if isOffline { return }
        // picture subtitles are drawn by the server, so the stream itself changes
        if redraw {
            Task { await load(subtitle: index, autoplay: playing) }
        } else {
            updateSystemCaptions()
        }
    }

    func choose(quality bps: Int?) {
        quality = bps
        UserDefaults.standard.set(bps, forKey: "quality")
        if bps == nil { UserDefaults.standard.removeObject(forKey: "quality") }
        tries.reencode = false
        Task { await load(autoplay: playing) }
    }

    /// Auto starts at Original. After repeated stalls it measures the connection, and lowers the quality only if
    /// that is what is slow: a lower quality means re-encoding, which makes a busy server slower still.
    private func stalled() {
        guard quality == nil, !isLive, !isOffline, !onTV, let plan, Date.now.timeIntervalSince(loadedAt) > 6 else { return }
        stalls = stalls.filter { Date.now.timeIntervalSince($0) < 90 } + [.now]
        guard stalls.count >= 2, !measuring else { return }
        stalls = []
        measuring = true
        Task {
            defer { measuring = false }
            let current = Double(min(autoCap, plan.source.bitrate ?? autoCap))
            guard let speed = await Playback.measureNetwork(item.id, sourceId: plan.source.id), plan.playSessionId == self.plan?.playSessionId else { return }
            let shown = "\(Int((speed / 1_000_000).rounded())) Mbps"
            if speed > current * 1.5 {
                say("Buffering is coming from the server, not your connection (\(shown)).")
                return
            }
            let cap = Quality.cap(forNetwork: speed)
            guard Double(cap) < current * 0.97 else { return }
            autoCap = cap
            say("Your connection measured \(shown), so quality was set to \(Quality.label(cap)).")
            await load(autoplay: playing)
        }
    }

    private func say(_ text: String) {
        toast = text
        toastTask?.cancel()
        toastTask = Task {
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { toast = nil }
        }
    }

    // MARK: Subtitles

    private func loadCaptions() {
        captionTask?.cancel()
        cues = []
        captions = []
        captionNote = nil
        guard subtitle != Subtitles.off, !Subtitles.isBurned(subtitle, streams) else { return }
        let index = subtitle
        if let download {
            cues = download.captions(index)
            return
        }
        guard let source = plan?.source.id else { return }
        let quiet = Subtitles.isOff(index, streams)
        let id = item.id
        captionTask = Task {
            let slow = Task {
                try await Task.sleep(for: .seconds(3))
                if !quiet { captionNote = "Getting subtitles ready. The first time can take a few minutes." }
            }
            do {
                let file = try await WebVTT.fetch(item: id, source: source, index: index)
                slow.cancel()
                guard !Task.isCancelled else { return }
                cues = WebVTT.parse(file)
                captionNote = nil
            } catch {
                slow.cancel()
                guard !Task.isCancelled else { return }
                captionNote = nil
                if !quiet { say("The server couldn't load these subtitles. Try another track.") }
            }
        }
    }

    private func wantsSystemCaptions(_ index: Int?) -> Bool {
        guard onTV || inPiP, !isLive, !isOffline, let index, index != Subtitles.off else { return false }
        return !Subtitles.isBurned(index, streams)
    }

    /// The first time they are needed the stream is loaded again with them inside.
    private func updateSystemCaptions() {
        if wantsSystemCaptions(subtitle), plan?.systemSubtitles == false { Task { await load(autoplay: playing) } } else { showSystemCaptions() }
    }

    /// On a TV and in Picture in Picture only the system can draw subtitles, from the tracks inside the stream.
    private func showSystemCaptions() {
        guard let i = player.currentItem, plan?.systemSubtitles == true else { return }
        let texts = streams.filter { $0.type == "Subtitle" && Subtitles.isText($0) }
        let wanted = wantsSystemCaptions(subtitle) ? texts.firstIndex { $0.index == subtitle } : nil
        Task {
            guard let group = try? await i.asset.loadMediaSelectionGroup(for: .legible) else { return }
            // the server lists them in the file's own order
            i.select(wanted.flatMap { group.options.count == texts.count ? group.options[$0] : nil }, in: group)
        }
    }

    // MARK: Around the video

    private func loadTrickplay() async {
        if item.trickplay == nil, !isOffline { item.trickplay = await Jellyfin.trickplay(item.id) }
        pickTrickplaySource()
    }

    /// Only the thumbnails of the file that is playing: another version of the same movie has other timing.
    private func pickTrickplaySource() {
        guard let source = plan?.source.id else { return }
        trickplay = item.trickplay?[source]?.values.min { abs($0.width - 320) < abs($1.width - 320) }
    }

    func trickplaySheet(_ n: Int) -> URL? {
        guard let source = plan?.source.id, let trickplay else { return nil }
        return Server.shared.signedURL("/Videos/\(item.id)/Trickplay/\(trickplay.width)/\(n).jpg", ["MediaSourceId": source])
    }

    private func loadEpisodes() async {
        guard item.isEpisode, let series = item.seriesId else { return }
        let id = item.id
        if let season = item.seasonId, let list = try? await Jellyfin.episodes(series, season: season), id == item.id { episodes = list }
        let after = try? await Jellyfin.episode(after: id, series: series)
        // away from the server, the next one can only be another download
        if id == item.id { next = after ?? Downloads.shared.episode(after: item) }
    }

    private func tvChanged(_ on: Bool) {
        onTV = on
        guard !isLive, !isOffline, let plan else { return }
        Task {
            let address = on ? await Playback.tvBase() : nil
            guard onTV == on else { return }
            // load again only for a real change; a new stream makes the system report the TV anew, which must not loop
            let here = plan.url.absoluteString.hasPrefix(Server.shared.endpoint?.jellyfin ?? "-")
            let moves = on ? address.map { !plan.url.absoluteString.hasPrefix($0) } ?? false : !here
            tvAddress = address
            if moves { await load(autoplay: true) } else { updateSystemCaptions() }
        }
    }

    func startPiP() { pip?.startPictureInPicture() }
}

extension PlayerModel: AVPictureInPictureControllerDelegate {
    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_: AVPictureInPictureController) {
        MainActor.assumeIsolated {
            inPiP = true
            // started from the button: go back to browsing. When the app was left instead, keep the player as it is.
            if UIApplication.shared.applicationState == .active { onMinimize() }
            updateSystemCaptions()
        }
    }

    nonisolated func pictureInPictureController(_: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        MainActor.assumeIsolated {
            restoring = true
            onRestore()
        }
        done(true)
    }

    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_: AVPictureInPictureController) {
        MainActor.assumeIsolated {
            inPiP = false
            updateSystemCaptions()
            // closed with its own X while browsing: that ends the video
            if !restoring, surface.window == nil { close() }
            restoring = false
        }
    }
}

/// The view the picture is drawn in.
final class PlayerSurfaceView: UIView {
    override static var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

struct PlayerSurface: UIViewRepresentable {
    let view: PlayerSurfaceView
    func makeUIView(context _: Context) -> PlayerSurfaceView { view }
    func updateUIView(_: PlayerSurfaceView, context _: Context) {}
}

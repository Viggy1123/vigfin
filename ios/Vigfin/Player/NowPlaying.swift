import AVFoundation
import MediaPlayer

/// The lock screen, Control Center, headphones and car buttons.
@MainActor
final class NowPlaying {
    private unowned let model: PlayerModel
    private var targets: [(MPRemoteCommand, Any)] = []
    private var artwork: (id: String, art: MPMediaItemArtwork)?
    private var stopped = false

    init(_ model: PlayerModel) { self.model = model }

    func start() {
        let c = MPRemoteCommandCenter.shared()
        c.skipForwardCommand.preferredIntervals = [10]
        c.skipBackwardCommand.preferredIntervals = [10]
        on(c.playCommand) { $0.player.play() }
        on(c.pauseCommand) { $0.player.pause() }
        on(c.togglePlayPauseCommand) { $0.toggle() }
        if model.isLive { return }
        on(c.skipForwardCommand) { $0.skip(10) }
        on(c.skipBackwardCommand) { $0.skip(-10) }
        on(c.nextTrackCommand) { m in if let n = m.next { m.go(to: n) } }
        let seek = c.changePlaybackPositionCommand
        targets.append((seek, seek.addTarget { [weak self] e in
            guard let e = e as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            let t = e.positionTime
            Task { @MainActor in self?.model.seek(to: t) }
            return .success
        }))
    }

    private func on(_ command: MPRemoteCommand, _ act: @escaping @MainActor (PlayerModel) -> Void) {
        command.isEnabled = true
        targets.append((command, command.addTarget { [weak self] _ in
            Task { @MainActor in if let self, !self.stopped { act(self.model) } }
            return .success
        }))
    }

    func update() {
        guard !stopped else { return }
        let it = model.item
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: it.name,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue,
            MPNowPlayingInfoPropertyPlaybackRate: model.playing ? Double(model.speed) : 0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: Double(model.speed),
            MPNowPlayingInfoPropertyIsLiveStream: model.isLive,
        ]
        if !model.isLive {
            info[MPMediaItemPropertyPlaybackDuration] = model.duration
            info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = model.time
        }
        if it.isEpisode { info[MPMediaItemPropertyArtist] = "\(it.seriesName ?? "") · \(it.episodeLabel)" }
        if let artwork, artwork.id == it.id { info[MPMediaItemPropertyArtwork] = artwork.art }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPRemoteCommandCenter.shared().nextTrackCommand.isEnabled = model.next != nil
        if artwork?.id != it.id { loadArtwork(it) }
    }

    private func loadArtwork(_ it: Item) {
        let local = model.download?.posterURL
        guard let url = local ?? Jellyfin.poster(it, width: 600) else { return }
        Task {
            guard let image = await Pictures.shared.load(url), !stopped, model.item.id == it.id else { return }
            artwork = (it.id, Self.artwork(image))
            update()
        }
    }

    /// Outside the main actor on purpose: the system asks for the picture from its own thread.
    private nonisolated static func artwork(_ image: UIImage) -> MPMediaItemArtwork {
        MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    func stop() {
        stopped = true
        for (command, target) in targets { command.removeTarget(target) }
        targets = []
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }
}

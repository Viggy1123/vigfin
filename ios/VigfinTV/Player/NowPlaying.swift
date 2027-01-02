import AVFoundation
import UIKit

/// Title, story and picture for the player screen's info tab. The system does the rest of what the iPhone version of this does.
@MainActor
final class NowPlaying {
    private unowned let model: PlayerModel
    private var artwork: (id: String, data: Data)?
    private var loading: String?
    /// What was filled in last, so the same isn't written again on every pause.
    private var done = ""

    init(_ model: PlayerModel) { self.model = model }

    func start() {}
    func stop() { loading = "stopped" }

    func update() {
        guard loading != "stopped", let playing = model.player.currentItem else { return }
        let it = model.item
        let picture = artwork.flatMap { $0.id == it.id ? $0.data : nil }
        if picture == nil, loading != it.id { load(it) }
        let now = "\(ObjectIdentifier(playing).hashValue) \(it.id) \(it.overview != nil) \(picture != nil)"
        guard now != done else { return }
        done = now
        var list: [(AVMetadataIdentifier, Any?)] = [
            (.commonIdentifierTitle, it.isEpisode ? it.seriesName ?? it.name : it.name),
            (.iTunesMetadataTrackSubTitle, it.isEpisode ? "\(it.episodeLabel) · \(it.name)" : it.years),
            (.commonIdentifierDescription, it.overview),
            (.iTunesMetadataContentRating, it.officialRating),
            (.quickTimeMetadataGenre, it.genres?.first),
        ]
        list.append((.commonIdentifierArtwork, picture))
        playing.externalMetadata = list.compactMap { id, value in
            guard let value = value as? NSCopying & NSObjectProtocol else { return nil }
            let m = AVMutableMetadataItem()
            m.identifier = id
            m.value = value
            m.extendedLanguageTag = "und"
            if id == .commonIdentifierArtwork { m.dataType = kCMMetadataBaseDataType_JPEG as String }
            return m
        }
    }

    private func load(_ it: Item) {
        loading = it.id
        guard let url = Jellyfin.poster(it, width: 600) else { return }
        Task {
            guard let data = await Pictures.shared.load(url)?.jpegData(compressionQuality: 0.9), loading == it.id else { return }
            artwork = (it.id, data)
            update()
        }
    }
}

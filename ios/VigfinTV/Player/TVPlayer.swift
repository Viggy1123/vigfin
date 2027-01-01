import AVKit
import SwiftUI

/// The system's own player screen around a PlayerModel, so the remote, Siri and matching the TV's frame rate and HDR
/// work the way people know. Subtitles are drawn by the app in the web player's look, and the track, quality and
/// channel menus sit in the bar next to the system's buttons.
@MainActor
final class TVPlayer: NSObject {
    static let shared = TVPlayer()
    private var screen: AVPlayerViewController?
    private var overlay: UIHostingController<AnyView>?
    private weak var model: PlayerModel?
    private let bar = Bar()

    /// The bar with the controls is showing, so subtitles move up.
    @MainActor @Observable final class Bar { var shown = false }

    /// Shows what the app wants to play, or takes the player away.
    func follow(_ app: AppModel) {
        guard let m = app.player else {
            if let screen, !screen.isBeingDismissed { screen.dismiss(animated: true) }
            (screen, overlay, model) = (nil, nil, nil)
            return
        }
        model = m
        let s = screen ?? AVPlayerViewController()
        s.player = m.player
        s.delegate = self
        // leaving the player ends the video, so there is nothing to keep in a corner
        s.allowsPictureInPicturePlayback = false
        // the app has its own subtitle menu; the system's would show a second, empty one
        s.allowedSubtitleOptionLanguages = []
        s.contextualActions = []
        s.customInfoViewControllers = []
        let view = AnyView(TVPlayerLayer(model: m, bar: bar, player: self).environment(app))
        if let overlay { overlay.rootView = view } else {
            let h = UIHostingController(rootView: view)
            h.view.backgroundColor = .clear
            h.view.isUserInteractionEnabled = false
            h.view.frame = s.view.bounds
            h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            s.addChild(h)
            s.contentOverlayView?.addSubview(h.view)
            h.didMove(toParent: s)
            overlay = h
        }
        let fresh = screen == nil
        screen = s
        buildMenus(m, app)
        guard fresh else { return }
        bar.shown = false
        var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
        while let c = top?.presentedViewController, !c.isBeingDismissed { top = c }
        top?.present(s, animated: true)
    }

    // MARK: Around the video

    func showSkip(_ label: String?, _ m: PlayerModel) {
        guard m === model else { return }
        screen?.contextualActions = label.map { [UIAction(title: $0) { [weak m] _ in m?.skipPart() }] } ?? []
    }

    func showEpisodes(_ m: PlayerModel, _ app: AppModel) {
        guard m === model, let screen else { return }
        guard m.episodes.count > 1 else {
            screen.customInfoViewControllers = []
            return
        }
        guard screen.customInfoViewControllers.isEmpty else { return }
        let h = UIHostingController(rootView: TVEpisodeTab(model: m).environment(app))
        h.title = "Episodes"
        h.view.backgroundColor = .clear
        h.preferredContentSize = CGSize(width: 0, height: 380)
        screen.customInfoViewControllers = [h]
    }

    func buildMenus(_ m: PlayerModel, _ app: AppModel) {
        guard m === model else { return }
        if m.isLive {
            let list = app.channels.map { c in UIAction(title: "\(c.label) \(c.name)", state: c.id == m.channel?.id ? .on : .off) { _ in if c.id != m.channel?.id { app.play(c) } } }
            screen?.transportBarCustomMenuItems = [UIMenu(title: "Channels", image: UIImage(systemName: "list.bullet.rectangle"), options: .singleSelection, children: list)]
            return
        }
        var menus: [UIMenuElement] = []
        let off = Subtitles.isOff(m.subtitle, m.streams)
        let tracks = Subtitles.listed(m.streams)
        if !tracks.isEmpty {
            let none = UIAction(title: "Off", state: off ? .on : .off) { [weak m] _ in m?.choose(subtitle: Subtitles.off) }
            menus.append(UIMenu(title: "Subtitles", image: UIImage(systemName: "captions.bubble"), options: .singleSelection,
                                children: [none] + tracks.map { s in UIAction(title: Subtitles.label(s), state: !off && s.index == m.subtitle ? .on : .off) { [weak m] _ in m?.choose(subtitle: s.index) } }))
        }
        if m.audios.count > 1 {
            menus.append(UIMenu(title: "Audio", image: UIImage(systemName: "waveform"), options: .singleSelection,
                                children: m.audios.map { a in UIAction(title: Subtitles.label(a), state: a.index == m.audio ? .on : .off) { [weak m] _ in m?.choose(audio: a.index) } }))
        }
        let auto = UIAction(title: m.autoCap == Playback.original ? "Auto" : "Auto (\(Quality.label(m.autoCap)))", state: m.quality == nil ? .on : .off) { [weak m] _ in m?.choose(quality: nil) }
        menus.append(UIMenu(title: "Quality", image: UIImage(systemName: "gearshape"), options: .singleSelection,
                            children: [auto] + Quality.ladder.map { q in UIAction(title: q.label, state: m.quality == q.bps ? .on : .off) { [weak m] _ in m?.choose(quality: q.bps) } }))
        if let n = m.next {
            menus.append(UIAction(title: "Next episode", image: UIImage(systemName: "forward.end")) { [weak m] _ in m?.go(to: n) })
        }
        screen?.transportBarCustomMenuItems = menus
    }

    func showError(_ text: String?, _ m: PlayerModel) {
        guard m === model, let screen else { return }
        if let a = screen.presentedViewController as? UIAlertController { a.dismiss(animated: false) }
        guard let text else { return }
        let a = UIAlertController(title: "This didn't play", message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Try again", style: .default) { [weak m] _ in m?.retry() })
        a.addAction(UIAlertAction(title: "Close", style: .cancel) { [weak m] _ in m?.close() })
        screen.present(a, animated: true)
    }
}

extension TVPlayer: AVPlayerViewControllerDelegate {
    /// Back on the remote took the player away.
    nonisolated func playerViewControllerDidEndDismissalTransition(_ s: AVPlayerViewController) {
        MainActor.assumeIsolated { if s === screen { model?.close() } }
    }

    nonisolated func playerViewController(_: AVPlayerViewController, willTransitionToVisibilityOfTransportBar visible: Bool, with _: any AVPlayerViewControllerAnimationCoordinator) {
        MainActor.assumeIsolated { bar.shown = visible }
    }
}

/// Lies between the picture and the controls: draws the subtitles, and passes changes on to the player screen.
private struct TVPlayerLayer: View {
    let model: PlayerModel
    let bar: TVPlayer.Bar
    let player: TVPlayer
    @Environment(AppModel.self) private var app

    private struct Menus: Equatable { var streams: [MediaStream]; var audio: Int?; var subtitle: Int; var quality: Int?; var cap: Int; var next: String? }

    var body: some View {
        ZStack {
            CaptionLayer(model: model, raised: bar.shown)
            if let t = model.toast {
                Text(t).font(.system(size: 28)).multilineTextAlignment(.center).padding(.horizontal, 32).padding(.vertical, 18).background(.black.opacity(0.8), in: .rect(cornerRadius: 22))
                    .frame(maxWidth: 1000).frame(maxHeight: .infinity, alignment: .top).padding(.top, 60)
            }
        }
        .foregroundStyle(.white)
        .onChange(of: model.skipLabel, initial: true) { player.showSkip(model.skipLabel, model) }
        .onChange(of: model.episodes.map(\.id), initial: true) { player.showEpisodes(model, app) }
        .onChange(of: model.error) { player.showError(model.error, model) }
        .onChange(of: Menus(streams: model.streams, audio: model.audio, subtitle: model.subtitle, quality: model.quality, cap: model.autoCap, next: model.next?.id)) { player.buildMenus(model, app) }
    }
}

/// The season, in a tab under the controls.
private struct TVEpisodeTab: View {
    let model: PlayerModel

    var body: some View {
        ScrollViewReader { scroll in
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 32) {
                    ForEach(model.episodes) { e in
                        TVEpisode(episode: e, playing: e.id == model.item.id) { if e.id != model.item.id { model.go(to: e) } }.frame(width: 360).id(e.id)
                    }
                }
                .padding(.horizontal, TV.side).padding(.vertical, 30)
            }
            .onAppear { scroll.scrollTo(model.item.id, anchor: .center) }
        }
    }
}

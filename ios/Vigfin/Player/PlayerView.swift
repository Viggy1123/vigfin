import AVKit
import SwiftUI

struct PlayerView: View {
    let model: PlayerModel
    @Environment(AppModel.self) private var app
    @State private var controls = true
    @State private var hideAt = Date.now.addingTimeInterval(PlayerView.stay)
    @State private var scrub: Double?
    @State private var showEpisodes = false
    @State private var showTracks = false
    @State private var hint: (text: String, right: Bool)?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            PlayerSurface(view: model.surface).ignoresSafeArea()
            if model.onTV { onTV }
            CaptionLayer(model: model, raised: controls)
            touches
            if model.waiting, model.error == nil { ProgressView().controlSize(.large).tint(.white).allowsHitTesting(false) }
            if controls { overlay.transition(.opacity) } else if model.skipLabel != nil { corner }
            if let t = model.toast { toast(t) }
            if let e = model.error { failure(e) }
        }
        .foregroundStyle(.white)
        .statusBarHidden(!controls)
        .persistentSystemOverlays(controls ? .automatic : .hidden)
        .onAppear {
            AppDelegate.turn(watching: true)
            UIApplication.shared.isIdleTimerDisabled = true
        }
        .onDisappear {
            AppDelegate.turn(watching: false)
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .task(id: hideAt) {
            try? await Task.sleep(until: .now + .seconds(max(0, hideAt.timeIntervalSinceNow)))
            if !Task.isCancelled, model.playing, scrub == nil, !showTracks, !showEpisodes { withAnimation { controls = false } }
        }
        .onChange(of: model.playing) { poke() }
        .sheet(isPresented: $showEpisodes, onDismiss: poke) { EpisodeSheet(model: model) }
        .sheet(isPresented: $showTracks, onDismiss: poke) { TrackSheet(model: model) }
    }

    /// How long the controls stay. A simulator on a busy test machine needs longer to reach a button.
    private static let stay: TimeInterval = {
        #if DEBUG
        if ProcessInfo.processInfo.environment["VIGFIN_TEST_SERVER"] != nil { return 15 }
        #endif
        return 4
    }()

    private func poke() { hideAt = .now.addingTimeInterval(Self.stay) }

    // MARK: Touching the picture

    private var touches: some View {
        HStack(spacing: 0) {
            half(right: false)
            half(right: true)
        }
        .ignoresSafeArea()
        .gesture(MagnifyGesture().onEnded { model.fill = $0.magnification > 1 })
        .simultaneousGesture(DragGesture(minimumDistance: 60).onEnded { g in
            // pull down to leave, like the photo viewer
            if g.translation.height > 120, abs(g.translation.width) < 80 { model.close() }
        })
    }

    private func half(right: Bool) -> some View {
        Color.clear.contentShape(.rect)
            .overlay {
                if let hint, hint.right == right {
                    Label(hint.text, systemImage: right ? "goforward.10" : "gobackward.10").font(.headline).padding(14).background(.black.opacity(0.55), in: .capsule).transition(.opacity)
                }
            }
            .onTapGesture(count: 2) {
                guard !model.isLive else { return }
                model.skip(right ? 10 : -10)
                withAnimation { hint = ("10 s", right) }
                Task {
                    try? await Task.sleep(for: .milliseconds(700))
                    withAnimation { hint = nil }
                }
            }
            .onTapGesture {
                withAnimation(.easeOut(duration: 0.2)) { controls.toggle() }
                poke()
            }
            .accessibilityIdentifier(right ? "player-right" : "player-left")
    }

    // MARK: Controls

    private var overlay: some View {
        VStack(spacing: 0) {
            top.padding(.bottom, 30).background(LinearGradient(colors: [.black.opacity(0.7), .clear], startPoint: .top, endPoint: .bottom).ignoresSafeArea().allowsHitTesting(false))
            Spacer()
            bottom.padding(.top, 40).background(LinearGradient(colors: [.clear, .black.opacity(0.8)], startPoint: .top, endPoint: .bottom).ignoresSafeArea().allowsHitTesting(false))
        }
        .overlay { if scrub == nil { middle } }
    }

    private var top: some View {
        HStack(spacing: 16) {
            button("Close", "chevron.down") { model.close() }
            VStack(alignment: .leading, spacing: 1) {
                Text(model.item.isEpisode ? model.item.seriesName ?? "" : model.item.name).font(.headline).lineLimit(1)
                if model.item.isEpisode { Text("\(model.item.episodeLabel) · \(model.item.name)").font(.footnote).opacity(0.8).lineLimit(1) }
            }
            Spacer()
            button(model.fill ? "Show the whole picture" : "Fill the screen", model.fill ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") {
                model.fill.toggle()
                poke()
            }
            if model.canPiP { button("Picture in Picture", "pip.enter") { model.startPiP() } }
            AirPlayButton().frame(width: 40, height: 40)
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
    }

    private var middle: some View {
        HStack(spacing: 54) {
            if !model.isLive { button("Back 10 seconds", "gobackward.10", 30) { skip(-10) } }
            Button {
                model.toggle()
                poke()
            } label: { Image(systemName: model.playing ? "pause.fill" : "play.fill").font(.system(size: 44)).frame(width: 76, height: 76).contentShape(.rect) }
                .accessibilityLabel(model.playing ? "Pause" : "Play")
                .opacity(model.waiting ? 0 : 1)
            if !model.isLive { button("Forward 10 seconds", "goforward.10", 30) { skip(10) } }
        }
        .buttonStyle(.plain)
    }

    private func skip(_ s: Double) {
        model.skip(s)
        poke()
    }

    private var bottom: some View {
        VStack(alignment: .trailing, spacing: 10) {
            if scrub == nil { skipButton }
            if model.isLive {
                HStack {
                    Text("LIVE").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 4).background(.red, in: .rect(cornerRadius: 4))
                    Spacer()
                }
            } else {
                SeekBar(model: model, scrub: $scrub) { poke() }
                HStack(spacing: 22) {
                    Button { showTracks = true } label: { Label("Audio & Subtitles", systemImage: "captions.bubble") }.accessibilityLabel("Audio & Subtitles")
                    if !model.isOffline { qualityMenu }
                    speedMenu
                    if model.episodes.count > 1 { Button { showEpisodes = true } label: { Label("Episodes", systemImage: "rectangle.stack") }.accessibilityLabel("Episodes") }
                    if let n = model.next { Button { model.go(to: n) } label: { Label("Next", systemImage: "forward.end") }.accessibilityLabel("Next episode") }
                    Spacer()
                }
                .labelStyle(PlayerLabel())
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 14)
    }

    private var qualityMenu: some View {
        Menu {
            Picker("Quality", selection: Binding { model.quality } set: { model.choose(quality: $0) }) {
                Text(model.autoCap == Playback.original ? "Auto" : "Auto (\(Quality.label(model.autoCap)))").tag(Int?.none)
                ForEach(Quality.ladder, id: \.bps) { Text($0.label).tag(Optional($0.bps)) }
            }
        } label: { Label("Quality", systemImage: "gearshape") }.accessibilityLabel("Quality")
    }

    private var speedMenu: some View {
        Menu {
            Picker("Speed", selection: Binding { model.speed } set: { model.speed = $0 }) {
                ForEach([0.5, 0.75, 1, 1.25, 1.5, 2] as [Float], id: \.self) { Text($0 == 1 ? "Normal" : "\($0.formatted())x").tag($0) }
            }
        } label: { Label("Speed", systemImage: "speedometer") }.accessibilityLabel("Speed")
    }

    @ViewBuilder
    private var skipButton: some View {
        if let l = model.skipLabel {
            Button(l) { model.skipPart() }
                .font(.subheadline.weight(.semibold)).padding(.horizontal, 18).padding(.vertical, 11)
                .foregroundStyle(.black).background(.white, in: .rect(cornerRadius: app.theme.buttonRadius)).buttonStyle(.plain)
        }
    }

    private var corner: some View { skipButton.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing).padding(24) }

    private func button(_ name: String, _ icon: String, _ size: CGFloat = 19, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.system(size: size, weight: .semibold)).frame(width: size + 21, height: size + 21).contentShape(.rect) }
            .buttonStyle(.plain).accessibilityLabel(name)
    }

    // MARK: Messages

    private var onTV: some View {
        VStack(spacing: 10) {
            Image(systemName: "airplayvideo").font(.system(size: 54))
            Text("Playing on your TV").font(.headline)
        }
        .foregroundStyle(.secondary)
        .padding(.bottom, 150)
    }

    private func toast(_ t: String) -> some View {
        Text(t).font(.subheadline).multilineTextAlignment(.center).padding(.horizontal, 18).padding(.vertical, 11).background(.black.opacity(0.8), in: .rect(cornerRadius: 14))
            .frame(maxWidth: 480).frame(maxHeight: .infinity, alignment: .top).padding(.top, 70).allowsHitTesting(false)
    }

    private func failure(_ e: String) -> some View {
        VStack(spacing: 16) {
            Text("This didn't play").font(.title3.bold())
            Text(e).multilineTextAlignment(.center).foregroundStyle(.secondary)
            HStack(spacing: 12) {
                Button("Close") { model.close() }.buttonStyle(.bordered)
                if !model.isOffline { Button("Try again") { model.retry() }.buttonStyle(.borderedProminent).foregroundStyle(.black).tint(.white) }
            }
        }
        .padding(28).frame(maxWidth: 420).background(.black.opacity(0.9), in: .rect(cornerRadius: 20))
    }
}

private struct PlayerLabel: LabelStyle {
    @Environment(\.horizontalSizeClass) private var size
    @Environment(\.verticalSizeClass) private var height
    func makeBody(configuration c: Configuration) -> some View {
        HStack(spacing: 7) {
            c.icon.font(.system(size: 17, weight: .semibold))
            // upright phones have no room for words
            if size == .regular || height == .compact { c.title.font(.footnote.weight(.semibold)).lineLimit(1).fixedSize() }
        }
        .frame(minHeight: 36)
        .contentShape(.rect)
    }
}

/// The time line. The knob follows the finger at once, with a small picture of that moment; the video jumps on release.
private struct SeekBar: View {
    let model: PlayerModel
    @Binding var scrub: Double?
    let touched: () -> Void
    @Environment(AppModel.self) private var app

    var body: some View {
        let shown = scrub ?? model.time
        VStack(spacing: 4) {
            GeometryReader { g in
                let w = g.size.width
                let x = { (t: Double) in model.duration > 0 ? w * min(1, max(0, t / model.duration)) : 0 }
                ZStack(alignment: .leading) {
                    Capsule().fill(.white.opacity(0.25)).frame(height: 5)
                    Capsule().fill(.white.opacity(0.35)).frame(width: x(model.buffered), height: 5)
                    Capsule().fill(app.theme.fill).frame(width: x(shown), height: 5)
                    ForEach(model.item.chapters ?? [], id: \.startPositionTicks) { c in
                        if c.startPositionTicks > 0 { Rectangle().fill(.black.opacity(0.6)).frame(width: 2, height: 5).offset(x: x(Double(c.startPositionTicks) / ticksPerSecond)) }
                    }
                    Circle().fill(.white).frame(width: scrub == nil ? 14 : 20, height: scrub == nil ? 14 : 20).offset(x: x(shown) - (scrub == nil ? 7 : 10))
                    if let scrub {
                        VStack(spacing: 5) {
                            TrickplayThumb(model: model, time: scrub)
                            Text(Format.clock(scrub)).font(.subheadline.bold().monospacedDigit())
                        }
                        .frame(width: 200)
                        .offset(x: min(max(x(scrub) - 100, 0), w - 200), y: -92)
                    }
                }
                .frame(maxHeight: .infinity)
                .contentShape(.rect)
                .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                    guard model.duration > 0 else { return }
                    scrub = min(1, max(0, v.location.x / w)) * model.duration
                    touched()
                }.onEnded { _ in
                    if let scrub { model.seek(to: scrub) }
                    scrub = nil
                    touched()
                })
            }
            .frame(height: 26)
            .accessibilityElement()
            .accessibilityLabel("Position")
            .accessibilityIdentifier("seekbar")
            .accessibilityValue(Format.clock(shown))
            .accessibilityAdjustableAction { model.skip($0 == .increment ? 10 : -10) }
            HStack {
                Text(Format.clock(shown))
                Spacer()
                Text("Ends at \(Format.endsAt(seconds: (model.duration - shown) / Double(model.speed)))").opacity(0.7)
                Spacer()
                Text("-\(Format.clock(model.duration - shown))")
            }
            .font(.caption.monospacedDigit())
        }
    }
}

/// One small picture out of the sheets of thumbnails the server made.
private struct TrickplayThumb: View {
    let model: PlayerModel
    let time: Double
    @State private var sheet: (n: Int, image: UIImage)?

    var body: some View {
        if let t = model.trickplay {
            let per = t.tileWidth * t.tileHeight
            let n = min(t.thumbnailCount - 1, max(0, Int(time * 1000) / max(1, t.interval)))
            let scale = 200 / CGFloat(t.width)
            Color.black
                .frame(width: 200, height: CGFloat(t.height) * scale)
                .overlay(alignment: .topLeading) {
                    if let sheet, sheet.n == n / per {
                        Image(uiImage: sheet.image).resizable()
                            .frame(width: sheet.image.size.width * sheet.image.scale * scale, height: sheet.image.size.height * sheet.image.scale * scale)
                            .offset(x: -CGFloat(n % per % t.tileWidth * t.width) * scale, y: -CGFloat(n % per / t.tileWidth * t.height) * scale)
                    }
                }
                .clipShape(.rect(cornerRadius: 8))
                .overlay { RoundedRectangle(cornerRadius: 8).stroke(.white.opacity(0.5)) }
                .task(id: n / per) {
                    let wanted = n / per
                    if let url = model.trickplaySheet(wanted), let i = await Pictures.shared.load(url) { sheet = (wanted, i) }
                }
        }
    }
}

/// Subtitles in the look of the web player: white, semibold, in a rounded see-through box.
private struct CaptionLayer: View {
    let model: PlayerModel
    let raised: Bool
    @AppStorage("captionSize") private var size = CaptionSize.medium

    var body: some View {
        GeometryReader { g in
            // the picture is 16:9 or wider, whatever the screen is
            let picture = min(g.size.height, g.size.width * 9 / 16)
            let edge = (g.size.height - picture) / 2
            let font = max(15, picture * size.scale)
            if !model.onTV, !model.inPiP {
                ZStack {
                    lines(model.captions.filter(\.top), font).frame(maxHeight: .infinity, alignment: .top).padding(.top, edge + picture * 0.08)
                    lines(model.captions.filter { !$0.top }, font).frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, max(edge + picture * 0.092, raised ? 110 : 0))
                    if let n = model.captionNote { line(n, font * 0.8).frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, max(edge + picture * 0.092, 110)) }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }

    private func lines(_ cues: [Cue], _ font: CGFloat) -> some View {
        VStack(spacing: font * 0.2) { ForEach(Array(cues.enumerated()), id: \.offset) { line($0.element.text, font) } }
    }

    private func line(_ text: String, _ font: CGFloat) -> some View {
        Text(text).font(.system(size: font, weight: .semibold)).multilineTextAlignment(.center)
            .padding(.horizontal, font * 0.42).padding(.vertical, font * 0.17)
            .background(.black.opacity(0.55), in: .rect(cornerRadius: font * 0.24))
            .containerRelativeFrame(.horizontal) { w, _ in w * 0.8 }
            .accessibilityIdentifier("caption")
    }
}

private struct TrackSheet: View {
    let model: PlayerModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if model.audios.count > 0 {
                    Section("Audio") {
                        ForEach(model.audios) { a in choice(Subtitles.label(a), a.index == model.audio) { model.choose(audio: a.index) } }
                    }
                }
                Section("Subtitles") {
                    let off = Subtitles.isOff(model.subtitle, model.streams)
                    choice("Off", off) { model.choose(subtitle: Subtitles.off) }
                    ForEach(Subtitles.listed(model.streams)) { s in choice(Subtitles.label(s), !off && s.index == model.subtitle) { model.choose(subtitle: s.index) } }
                }
            }
            .navigationTitle("Audio & Subtitles")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func choice(_ name: String, _ on: Bool, _ pick: @escaping () -> Void) -> some View {
        Button {
            pick()
            dismiss()
        } label: {
            HStack {
                Text(name).foregroundStyle(.white)
                Spacer()
                if on { Image(systemName: "checkmark") }
            }
        }
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private struct EpisodeSheet: View {
    let model: PlayerModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroll in
                List(model.episodes) { e in
                    Button {
                        dismiss()
                        if e.id != model.item.id { model.go(to: e) }
                    } label: {
                        HStack(spacing: 12) {
                            Picture(url: Jellyfin.still(e, width: 300)).frame(width: 112, height: 63).overlay { Badges(item: e) }.clipShape(.rect(cornerRadius: 6))
                            VStack(alignment: .leading, spacing: 3) {
                                Text("\(e.indexNumber.map { "\($0). " } ?? "")\(e.name)").font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                                Text(e.id == model.item.id ? "Playing" : e.runtimeText).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .id(e.id)
                }
                .onAppear { scroll.scrollTo(model.item.id, anchor: .center) }
            }
            .navigationTitle("Episodes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

struct AirPlayButton: UIViewRepresentable {
    func makeUIView(context _: Context) -> AVRoutePickerView {
        let v = AVRoutePickerView()
        v.prioritizesVideoDevices = true // TVs first, not speakers
        v.tintColor = .white
        v.activeTintColor = UIColor(Color(0x22D3EE))
        return v
    }

    func updateUIView(_: AVRoutePickerView, context _: Context) {}
}

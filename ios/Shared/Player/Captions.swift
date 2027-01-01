import SwiftUI

enum CaptionSize: String, CaseIterable {
    case small, medium, large
    /// Part of the picture's height, like the web player.
    var scale: Double { self == .small ? 0.031 : self == .medium ? 0.041 : 0.056 }
}

/// Subtitles in the look of the web player: white, semibold, in a rounded see-through box.
struct CaptionLayer: View {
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
                    lines(model.captions.filter { !$0.top }, font).frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, max(edge + picture * 0.092, raised ? Look.controls : 0))
                    if let n = model.captionNote { line(n, font * 0.8).frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, max(edge + picture * 0.092, Look.controls)) }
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

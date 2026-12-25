import SwiftUI

extension Color {
    init(_ hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
}

/// The web app's five looks, with the same colors as src/styles.css.
struct Theme: Identifiable, Equatable {
    static func == (a: Theme, b: Theme) -> Bool { a.id == b.id }

    let id: String
    let name: String
    let background: Color
    let card: Color
    let raised: Color
    let line: Color
    let muted: Color
    let accent: Color
    let fills: [Color]
    let bar: Color
    /// Color of the mark next to row titles; only the default look has one.
    let rowMark: Color?
    let radius: CGFloat
    let gap: CGFloat
    /// Corners of the main buttons.
    let buttonRadius: CGFloat

    var fill: LinearGradient { LinearGradient(colors: fills, startPoint: .leading, endPoint: .trailing) }

    static let all = [
        Theme(id: "vig", name: "Vig's", background: Color(0x0D0D10), card: Color(0x16161B), raised: Color(0x1F1F26), line: Color(0x2A2A33), muted: Color(0x9A9AA6),
              accent: Color(0x22D3EE), fills: [Color(0x8B5CF6), Color(0x22D3EE)], bar: Color(0x0D0D10), rowMark: Color(0x3B82F6), radius: 14, gap: 12, buttonRadius: 24),
        Theme(id: "netflix", name: "Netflix style", background: Color(0x141414), card: Color(0x1F1F1F), raised: Color(0x2B2B2B), line: Color(0x333333), muted: Color(0xA3A3A3),
              accent: Color(0xE50914), fills: [Color(0xE50914), Color(0xE50914)], bar: Color(0x141414), rowMark: nil, radius: 4, gap: 7, buttonRadius: 4),
        Theme(id: "apple", name: "Apple TV style", background: .black, card: Color(0x1C1C1E), raised: Color(0x2C2C2E), line: Color(0x38383A), muted: Color(0x8E8E93),
              accent: Color(0xF5F5F7), fills: [Color(0xF5F5F7), Color(0xD1D1D6)], bar: .black, rowMark: nil, radius: 14, gap: 16, buttonRadius: 24),
        Theme(id: "prime", name: "Prime Video style", background: Color(0x0F171E), card: Color(0x1B2530), raised: Color(0x263241), line: Color(0x33404F), muted: Color(0x8197A4),
              accent: Color(0x1A98FF), fills: [Color(0x1A98FF), Color(0x79B8F3)], bar: Color(0x0F171E), rowMark: nil, radius: 8, gap: 12, buttonRadius: 8),
        Theme(id: "disney", name: "Disney+ style", background: Color(0x1A1D29), card: Color(0x252833), raised: Color(0x31343E), line: Color(0x3D404A), muted: Color(0xCACACA),
              accent: Color(0xF9F9F9), fills: [Color(0x0063E5), Color(0x0063E5)], bar: Color(0x090B13), rowMark: nil, radius: 6, gap: 14, buttonRadius: 6),
    ]

    static func named(_ id: String) -> Theme { all.first { $0.id == id } ?? all[0] }
}

struct PlayButtonStyle: ButtonStyle {
    @Environment(AppModel.self) private var app
    @Environment(\.isEnabled) private var enabled
    /// Filled with the theme's color, for requests and signing in. White otherwise.
    var filled = false
    var quiet = false

    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 16)
            .foregroundStyle(filled ? (app.theme.id == "apple" ? .black : .white) : quiet ? .white : .black)
            .background(quiet ? AnyShapeStyle(app.theme.raised) : filled ? AnyShapeStyle(app.theme.fill) : AnyShapeStyle(.white), in: .rect(cornerRadius: app.theme.buttonRadius))
            .opacity(enabled ? 1 : 0.5)
            .scaleEffect(c.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: c.isPressed)
    }
}

struct RoundButtonStyle: ButtonStyle {
    @Environment(AppModel.self) private var app
    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .labelStyle(.iconOnly)
            .font(.system(size: 19, weight: .semibold))
            .frame(width: 48, height: 48)
            .background(app.theme.raised, in: .circle)
            .contentShape(.circle)
            .scaleEffect(c.isPressed ? 0.92 : 1)
    }
}

private struct SolidTabBar: ViewModifier {
    @Environment(AppModel.self) private var app
    func body(content: Content) -> some View {
        // iOS 26 has its own glass bar
        if #available(iOS 26, *) { content } else {
            content.toolbarBackground(app.theme.bar, for: .tabBar).toolbarBackground(.visible, for: .tabBar)
        }
    }
}

/// For pages that start with a big picture: the bar is see-through on the picture and gets a background and a title below it.
private struct PictureBar: ViewModifier {
    let title: String
    let past: Bool
    private var background: Visibility { if #available(iOS 26, *) { .hidden } else { past ? .visible : .hidden } }
    func body(content: Content) -> some View {
        content
            .ignoresSafeArea(edges: .top)
            .navigationTitle(past ? title : "")
            .toolbarBackground(background, for: .navigationBar)
    }
}

extension View {
    func solidTabBar() -> some View { modifier(SolidTabBar()) }
    func pictureBar(_ title: String, past: Bool) -> some View { modifier(PictureBar(title: title, past: past)) }
    /// On the picture at the top of the page: tells when it has been scrolled away.
    func watchPast(_ past: Binding<Bool>) -> some View {
        onGeometryChange(for: Bool.self) { $0.frame(in: .global).maxY < 110 } action: { past.wrappedValue = $0 }
    }
}

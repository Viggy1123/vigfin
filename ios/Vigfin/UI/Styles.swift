import SwiftUI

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
    @Environment(AppModel.self) private var app
    func body(content: Content) -> some View {
        content
            .ignoresSafeArea(edges: .top)
            .overlay(alignment: .top) {
                // drawn here, because the system doesn't reliably show its own behind a page that starts under the bar
                if #unavailable(iOS 26), past { Color.clear.frame(height: 0).background(app.theme.bar.ignoresSafeArea(edges: .top)) }
            }
            .navigationTitle(past ? title : "")
            .toolbarBackground(.hidden, for: .navigationBar)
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

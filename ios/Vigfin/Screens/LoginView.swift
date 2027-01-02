import SwiftUI

struct LoginView: View {
    @Environment(AppModel.self) private var app
    @State private var user = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var quick = QuickSignIn()
    @FocusState private var typing: Field?
    private enum Field { case user, password }

    var body: some View {
        @Bindable var app = app
        ScrollView {
            VStack(spacing: 16) {
                Image("Mark").resizable().scaledToFit().frame(width: 72, height: 72).padding(.top, 50)
                Text("Please sign in").font(.title.bold())
                field { TextField("Server address", text: $app.home).addressField().onSubmit { Task { await app.connect() } } }
                HStack(spacing: 6) {
                    Image(systemName: app.online ? "checkmark.circle.fill" : app.looking ? "ellipsis.circle" : "xmark.circle.fill")
                    Text(app.online ? "Server found" : app.looking ? "Looking for the server" : "No server answers at this address")
                }
                .font(.footnote).foregroundStyle(app.online ? Color(0x22C55E) : app.theme.muted)
                field { TextField("User", text: $user).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($typing, equals: .user).submitLabel(.next).onSubmit { typing = .password } }
                field { SecureField("Password", text: $password).textContentType(.password).focused($typing, equals: .password).submitLabel(.go).onSubmit(signIn) }
                if let problem = problem ?? quick.problem { Text(problem).foregroundStyle(Color(0xFCA5A5)).font(.subheadline) }
                Button(busy ? "Signing in..." : "Sign In", action: signIn).buttonStyle(PlayButtonStyle(filled: true)).disabled(user.isEmpty || busy)
                if let code = quick.code {
                    Text("Enter code **\(code)** in Vigfin on a device that is signed in (Settings, or the profile picture, then Quick Connect).").multilineTextAlignment(.center)
                } else if quick.allowed {
                    Button("Use Quick Connect") { Task { await quick.start() } }.buttonStyle(PlayButtonStyle(quiet: true))
                }
            }
            .padding(24)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
        }
        .background(app.theme.background.ignoresSafeArea())
        .task(id: app.home) {
            // look again once typing pauses
            try? await Task.sleep(for: .milliseconds(600))
            if !Task.isCancelled { await app.connect() }
        }
        .task(id: app.endpoint) { await quick.check(app) }
        .task(id: quick.code) { await quick.wait(app) }
    }

    private func field(@ViewBuilder _ content: () -> some View) -> some View {
        content().padding(14).background(app.theme.card, in: .rect(cornerRadius: 12)).overlay { RoundedRectangle(cornerRadius: 12).stroke(app.theme.line) }
    }

    private func signIn() {
        guard !user.isEmpty, !busy else { return }
        busy = true
        problem = nil
        Task {
            if !app.online { await app.connect() }
            do { try await app.signIn(user: user.trimmingCharacters(in: .whitespaces), password: password) } catch let e as HTTPError where e.status == 401 {
                problem = "Wrong username or password."
            } catch { problem = "Can't reach the server right now. Try again in a moment." }
            busy = false
        }
    }
}

import SwiftUI

/// A code to type in on a phone on one side, a name and password on the other.
struct TVLogin: View {
    @Environment(AppModel.self) private var app
    @State private var user = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var quick = QuickSignIn()

    var body: some View {
        VStack(spacing: 60) {
            HStack(spacing: 24) {
                Image("Mark").resizable().scaledToFit().frame(width: 96, height: 96)
                Text("Vigfin").font(.system(size: 70, weight: .heavy))
            }
            HStack(alignment: .top, spacing: 120) {
                code.frame(width: 640, alignment: .leading)
                form.frame(width: 640).focusSection()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task(id: app.home) {
            try? await Task.sleep(for: .milliseconds(600))
            if !Task.isCancelled { await app.connect() }
        }
        .task(id: app.endpoint) {
            await quick.check(app)
            if quick.allowed { await quick.start() }
        }
        .task(id: quick.code) { await quick.wait(app) }
    }

    private var code: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text("Sign in with your phone").font(.system(size: 40, weight: .bold))
            if let c = quick.code {
                Text(c).font(.system(size: 110, weight: .heavy, design: .rounded)).tracking(8).foregroundStyle(app.theme.fill).accessibilityIdentifier("code")
                Text("Open Vigfin on a phone or computer that is signed in. Press your profile picture (Settings in the iPhone app), then Quick Connect, and type this code.")
                    .font(.system(size: 28)).lineSpacing(5).foregroundStyle(app.theme.muted)
            } else if quick.allowed {
                Text(quick.problem ?? "Getting a code...").foregroundStyle(app.theme.muted)
                Button("Get a new code") { Task { await quick.start() } }.buttonStyle(TVButtonStyle())
            } else {
                Text(app.online ? "Quick Connect is off on this server. Use your name and password." : "The code shows here once the server is found.").foregroundStyle(app.theme.muted)
            }
        }
    }

    private var form: some View {
        @Bindable var app = app
        return VStack(alignment: .leading, spacing: 22) {
            Text("Or with your password").font(.system(size: 40, weight: .bold))
            TextField("Server address", text: $app.home).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            HStack(spacing: 10) {
                Image(systemName: app.online ? "checkmark.circle.fill" : app.looking ? "ellipsis.circle" : "xmark.circle.fill")
                Text(app.online ? "Server found" : app.looking ? "Looking for the server" : "No server answers at this address")
            }
            .font(.system(size: 24)).foregroundStyle(app.online ? Color(0x22C55E) : app.theme.muted)
            TextField("User", text: $user).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField("Password", text: $password).textContentType(.password)
            if let problem { Text(problem).foregroundStyle(Color(0xFCA5A5)).font(.system(size: 26)) }
            Button(busy ? "Signing in..." : "Sign In", action: signIn).buttonStyle(TVButtonStyle(on: true)).disabled(user.isEmpty || busy)
        }
    }

    private func signIn() {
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

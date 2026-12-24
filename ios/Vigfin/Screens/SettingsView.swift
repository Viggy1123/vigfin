import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var app
    @Environment(Downloads.self) private var downloads
    @Environment(\.dismiss) private var dismiss
    @AppStorage("autoplayNext") private var autoplay = true
    @AppStorage("playLocked") private var playLocked = false
    @AppStorage("captionSize") private var captionSize = CaptionSize.medium
    @State private var code = ""
    @State private var codeResult: String?
    @State private var leaving = false

    var body: some View {
        @Bindable var app = app
        @Bindable var downloads = downloads
        NavigationStack {
            Form {
                Section("Look") {
                    ForEach(Theme.all) { t in
                        Button { app.theme = t } label: {
                            HStack {
                                Circle().fill(t.fill).frame(width: 22, height: 22)
                                Text(t.name).foregroundStyle(.white)
                                Spacer()
                                if t == app.theme { Image(systemName: "checkmark") }
                            }
                        }
                    }
                }
                Section("Watching") {
                    Toggle("Play the next episode by itself", isOn: $autoplay)
                    Toggle("Keep the sound on when the phone is locked", isOn: $playLocked)
                    Picker("Subtitle size", selection: $captionSize) { ForEach(CaptionSize.allCases, id: \.self) { Text($0.rawValue.capitalized) } }
                    Toggle("Download over cellular", isOn: $downloads.cellular)
                }
                Section {
                    TextField("At home", text: $app.home).addressField()
                    TextField("Away from home (optional)", text: $app.away).addressField()
                    Button("Connect") { Task { await app.connect() } }
                } header: { Text("Server") } footer: {
                    Text(app.looking ? "Looking for the server." : app.endpoint.map { "Connected to \($0.origin)." } ?? "Neither address answers right now.")
                }
                Section {
                    TextField("Code", text: $code).keyboardType(.numberPad)
                    Button("Approve") {
                        Task {
                            do {
                                try await Jellyfin.quickConnectApprove(code: code.trimmingCharacters(in: .whitespaces))
                                codeResult = "Signed in on the other device."
                                code = ""
                            } catch { codeResult = "That code didn't work. Check it on the other device." }
                        }
                    }
                    .disabled(code.count < 6)
                } header: { Text("Sign in on a TV") } footer: { Text(codeResult ?? "Type the Quick Connect code the TV shows.") }
                Section {
                    Button("Sign out", role: .destructive) { leaving = true }
                } header: { Text("Signed in as \(app.session?.userName ?? "")") } footer: { Text("Vigfin \(Server.version)") }
            }
            .scrollContentBackground(.hidden)
            .background(app.theme.background.ignoresSafeArea())
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .confirmationDialog("Sign out? Downloads stay on this device.", isPresented: $leaving, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await app.signOut() } }
            }
        }
        .tint(app.theme.accent)
    }
}

enum CaptionSize: String, CaseIterable {
    case small, medium, large
    /// Part of the picture's height, like the web player.
    var scale: Double { self == .small ? 0.031 : self == .medium ? 0.041 : 0.056 }
}

extension View {
    func addressField() -> some View { keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled() }
}

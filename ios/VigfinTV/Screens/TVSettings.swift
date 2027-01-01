import SwiftUI

struct TVSettings: View {
    @Environment(AppModel.self) private var app
    @AppStorage("autoplayNext") private var autoplay = true
    @AppStorage("captionSize") private var captionSize = CaptionSize.medium
    @State private var leaving = false

    var body: some View {
        @Bindable var app = app
        HStack(alignment: .top, spacing: 80) {
            VStack(spacing: 24) {
                Image("Mark").resizable().scaledToFit().frame(width: 200, height: 200)
                Text("Vigfin \(Server.version)").foregroundStyle(app.theme.muted)
                Text("Signed in as \(app.session?.userName ?? "")").font(.system(size: 26, weight: .semibold))
            }
            .frame(width: 480).padding(.top, 120)
            Form {
                Section("Look") {
                    ForEach(Theme.all) { t in
                        Button { app.theme = t } label: {
                            HStack(spacing: 20) {
                                Circle().fill(t.fill).frame(width: 34, height: 34)
                                Text(t.name)
                                Spacer()
                                if t == app.theme { Image(systemName: "checkmark") }
                            }
                        }
                    }
                }
                Section("Watching") {
                    Toggle("Play the next episode by itself", isOn: $autoplay)
                    Picker("Subtitle size", selection: $captionSize) { ForEach(CaptionSize.allCases, id: \.self) { Text($0.rawValue.capitalized) } }
                }
                Section {
                    TextField("At home", text: $app.home).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("Away from home (optional)", text: $app.away).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Connect") { Task { await app.connect() } }
                } header: { Text("Server") } footer: {
                    Text(app.looking ? "Looking for the server." : app.endpoint.map { "Connected to \($0.origin)." } ?? "Neither address answers right now.")
                }
                Section {} header: { Text("Privacy") } footer: {
                    Text("No analytics, ads or tracking. What you watch and search for goes only to your own server. Posters on Discover come from The Movie Database. The whole text is in docs/privacy.md at github.com/Viggy1123/vigfin.")
                }
                Section { Button("Sign out", role: .destructive) { leaving = true } }
            }
            .scrollClipDisabled()
        }
        .padding(.horizontal, TV.side)
        .confirmationDialog("Sign out of Vigfin on this Apple TV?", isPresented: $leaving, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { Task { await app.signOut() } }
        }
    }
}

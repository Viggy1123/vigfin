import Foundation

/// Search by title, person or description, in the library and outside it.
@MainActor
@Observable
final class SearchModel {
    /// What the results on screen belong to; empty while nothing was searched.
    private(set) var searched = ""
    private(set) var titles: [Item] = []
    private(set) var people: [Item] = []
    /// Not in the library, by name.
    private(set) var outside: [SeerrResult] = []
    /// What fits a description, next to the names that match.
    private(set) var fits: [Item] = []
    private(set) var fitsTitle = ""
    private(set) var wanted: [SeerrResult] = []
    private(set) var busy = false
    private(set) var recent = UserDefaults.standard.stringArray(forKey: "searches") ?? []

    var isEmpty: Bool { titles.isEmpty && people.isEmpty && outside.isEmpty && fits.isEmpty && wanted.isEmpty }

    /// Run in a task that is cancelled when the text changes.
    func search(_ text: String, requests: Bool) async {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count > 1 else {
            (searched, busy) = ("", false)
            return
        }
        // look things up once typing pauses, not for every letter
        try? await Task.sleep(for: .milliseconds(300))
        if Task.isCancelled { return }
        busy = true
        async let a = try? Jellyfin.search(q)
        async let b = try? Jellyfin.people(q)
        async let c = requests ? try? Seerr.search(q) : nil
        async let d = try? Smart.search(q)
        let (t, p, o) = await (a ?? [], b ?? [], c ?? [])
        if Task.isCancelled { return }
        (titles, people, outside, searched) = (t, p, o, q)
        (fits, wanted) = ([], [])
        // working out a description takes longer, so it doesn't hold up the rest
        let f = await d
        if Task.isCancelled { return }
        busy = false
        guard let f, f.active else { return }
        fitsTitle = f.labels.isEmpty ? "Sounds like" : "In your library: \(f.labels.joined(separator: " · "))"
        fits = f.items.filter { i in !t.contains { $0.id == i.id } }
        wanted = f.wanted
        // for a description, a title search finds unrelated names: keep only those that really say it
        outside = o.filter { Search.matches([$0.label], q) }
    }

    func remember() {
        guard !searched.isEmpty else { return }
        recent = Array(([searched] + recent.filter { $0.lowercased() != searched.lowercased() }).prefix(8))
        UserDefaults.standard.set(recent, forKey: "searches")
    }

    func forget() {
        recent = []
        UserDefaults.standard.removeObject(forKey: "searches")
    }
}

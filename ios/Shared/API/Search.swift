import Foundation

enum Search {
    static func plain(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en"))
            .replacing(/['’‘`]/, with: "")
            .replacing("&", with: " and ")
            .replacing(/[^\p{L}\p{N}]+/, with: " ")
            .trimmingCharacters(in: .whitespaces)
    }

    /// Jellyfin also matches loosely (any word, overviews), so keep only names that have every word typed.
    static func closeMatches(_ items: [Item], _ text: String) -> [Item] {
        items.filter { matches([$0.name, $0.originalTitle].compactMap { $0 }, text) }
    }

    static func matches(_ names: [String], _ text: String) -> Bool {
        let want = plain(text).split(separator: " ")
        let joined = want.joined()
        return names.contains { name in
            let have = plain(name).split(separator: " ")
            return want.allSatisfy { w in have.contains { $0.hasPrefix(w) } }
                // names typed without their dash or space, like "spiderman"
                || have.indices.contains { have[$0...].joined().hasPrefix(joined) }
        }
    }
}

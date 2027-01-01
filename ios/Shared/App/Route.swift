import SwiftUI

/// A page that can be opened from anywhere.
enum Route: Hashable {
    case item(Item)
    case library(Item)
    case collection(Item)
    case person(id: String, name: String)
    case title(type: String, id: Int, name: String)
    case feed(Feed)
    case discover, requests, watchlist, favorites, collections, live
}

/// Opens a page in the current tab.
struct OpenAction {
    var open: (Route) -> Void = { _ in }
    func callAsFunction(_ r: Route) { open(r) }

    func callAsFunction(_ it: Item) {
        switch it.type {
        case "BoxSet": open(.collection(it))
        case "CollectionFolder", "UserView": open(.library(it))
        case "Person": open(.person(id: it.id, name: it.name))
        default: open(.item(it))
        }
    }
}

private struct OpenKey: EnvironmentKey { static let defaultValue = OpenAction() }
extension EnvironmentValues {
    var open: OpenAction {
        get { self[OpenKey.self] }
        set { self[OpenKey.self] = newValue }
    }
}

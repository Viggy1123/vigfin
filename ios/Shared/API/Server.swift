import Foundation
import UIKit

struct Session: Codable, Equatable {
    var token: String
    var userId: String
    var userName: String
}

struct HTTPError: LocalizedError {
    var status: Int
    var errorDescription: String? { "The server answered with error \(status)." }
}

struct NotReachable: LocalizedError {
    var errorDescription: String? { "Can't reach the server right now." }
}

/// Where Jellyfin and Seerr answer. Vigfin's own address serves both; a plain Jellyfin address has no Seerr.
struct Endpoint: Codable, Equatable {
    var origin: String
    var isVigfin: Bool
    var jellyfin: String { isVigfin ? origin + "/jf" : origin }
    var seerr: String? { isVigfin ? origin + "/seerr/api/v1" : nil }
}

typealias Query = [String: String?]

/// The connection to the server: address, sign-in and requests.
@MainActor
final class Server {
    static let shared = Server()

    var endpoint: Endpoint?
    var session: Session?
    /// Called when the server no longer accepts the sign-in.
    var onSignedOut: () -> Void = {}

    static let privacy = URL(string: "https://github.com/Viggy1123/vigfin/blob/main/docs/privacy.md")!

    nonisolated static let http: URLSession = {
        let c = URLSessionConfiguration.default
        c.httpShouldSetCookies = false // Seerr's cookie is handled by hand, see Seerr
        c.httpCookieAcceptPolicy = .never
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }()

    static let deviceId: String = {
        if let id = UserDefaults.standard.string(forKey: "device") { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: "device")
        return id
    }()

    static let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1"

    var authorization: String {
        let device = switch UIDevice.current.userInterfaceIdiom {
        case .pad: "Vigfin iPad"
        case .tv: "Vigfin Apple TV"
        default: "Vigfin iPhone"
        }
        var h = "MediaBrowser Client=\"Vigfin\", Device=\"\(device)\", DeviceId=\"\(Self.deviceId)\", Version=\"\(Self.version)\""
        if let session { h += ", Token=\"\(session.token)\"" }
        return h
    }

    // MARK: Finding the server

    /// "192.168.86.27:8097" becomes "http://192.168.86.27:8097"; names get https.
    nonisolated static func tidy(_ address: String) -> String {
        var a = address.trimmingCharacters(in: .whitespacesAndNewlines)
        while a.hasSuffix("/") { a.removeLast() }
        guard !a.isEmpty, !a.contains("://") else { return a }
        let host = a.split(separator: "/")[0].split(separator: ":")[0]
        let local = host.allSatisfy { $0.isNumber || $0 == "." } || !host.contains(".") || host.hasSuffix(".local")
        return (local ? "http://" : "https://") + a
    }

    /// Asks an address what it is. nil when nothing answers there.
    nonisolated static func probe(_ address: String, timeout: Double = 4) async -> Endpoint? {
        let origin = tidy(address)
        guard !origin.isEmpty else { return nil }
        for vigfin in [true, false] {
            let e = Endpoint(origin: origin, isVigfin: vigfin)
            guard let url = URL(string: e.jellyfin + "/System/Info/Public") else { return nil }
            struct Info: Decodable { var serverName: String? ; var version: String? }
            guard let (data, r) = try? await http.data(for: URLRequest(url: url, timeoutInterval: timeout)) else { return nil }
            if (r as? HTTPURLResponse)?.statusCode == 200, (try? JSON.decoder.decode(Info.self, from: data)) != nil { return e }
        }
        return nil
    }

    // MARK: Requests

    func url(_ path: String, _ query: Query = [:], base: String? = nil) -> URL? {
        guard let base = base ?? endpoint?.jellyfin, var c = URLComponents(string: base + path) else { return nil }
        var items = c.queryItems ?? []
        items += query.compactMap { k, v in v.flatMap { $0.isEmpty ? nil : URLQueryItem(name: k, value: $0) } }.sorted { $0.name < $1.name }
        c.queryItems = items.isEmpty ? nil : items
        // "+" is legal in a URL but servers read it as a space
        c.percentEncodedQuery = c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return c.url
    }

    /// An address the video player or a background download can open by itself.
    func signedURL(_ path: String, _ query: Query = [:], base: String? = nil) -> URL? {
        url(path, query.merging(["ApiKey": session?.token]) { $1 }, base: base)
    }

    @discardableResult
    func send(_ path: String, method: String = "GET", query: Query = [:], body: Any? = nil) async throws -> Data {
        guard let url = url(path, query) else { throw NotReachable() }
        var r = URLRequest(url: url)
        r.httpMethod = method
        r.setValue(authorization, forHTTPHeaderField: "Authorization")
        if let body {
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let sentWith = session
        let (data, response) = try await Self.http.data(for: r)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401, sentWith != nil, sentWith == session { onSignedOut() }
        guard (200..<300).contains(status) else { throw HTTPError(status: status) }
        return data
    }

    func get<T: Decodable>(_ path: String, method: String = "GET", query: Query = [:], body: Any? = nil) async throws -> T {
        try await Self.decode(send(path, method: method, query: query, body: body))
    }

    nonisolated static func decode<T: Decodable>(_ data: Data) async throws -> T {
        try JSON.decoder.decode(T.self, from: data)
    }
}

import SwiftUI

/// Loads posters and keeps them, in memory and on disk. Every picture address names its version, so a kept copy never goes stale.
final class Pictures: @unchecked Sendable {
    static let shared = Pictures()
    private let memory = NSCache<NSURL, UIImage>()
    private let session: URLSession

    private init() {
        memory.totalCostLimit = 120 << 20
        let c = URLSessionConfiguration.default
        c.urlCache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 600 << 20)
        c.requestCachePolicy = .returnCacheDataElseLoad
        c.httpShouldSetCookies = false
        c.httpMaximumConnectionsPerHost = 8
        session = URLSession(configuration: c)
    }

    func ready(_ url: URL) -> UIImage? { memory.object(forKey: url as NSURL) }

    func load(_ url: URL) async -> UIImage? {
        if let i = ready(url) { return i }
        let data: Data?
        if url.isFileURL {
            data = try? Data(contentsOf: url)
        } else {
            guard let (d, r) = try? await session.data(from: url), (r as? HTTPURLResponse)?.statusCode == 200 else { return nil }
            data = d
        }
        // unpacked here, so scrolling never waits for it
        guard let data, let image = await UIImage(data: data)?.byPreparingForDisplay() else { return nil }
        memory.setObject(image, forKey: url as NSURL, cost: Int(image.size.width * image.size.height * image.scale * image.scale * 4))
        return image
    }
}

/// A picture that fills its frame, with the title in its place when there is none.
struct Picture: View {
    @Environment(AppModel.self) private var app
    let url: URL?
    var name: String?
    var fit = false
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            if let image = image ?? url.flatMap(Pictures.shared.ready) {
                Image(uiImage: image).resizable().aspectRatio(contentMode: fit ? .fit : .fill)
            } else if !fit {
                app.theme.card
                if let name, failed || url == nil {
                    Text(name).font(.footnote.weight(.semibold)).foregroundStyle(app.theme.muted).multilineTextAlignment(.center).padding(8)
                }
            }
        }
        .task(id: url) {
            image = nil
            failed = false
            guard let url else { return }
            let got = await Pictures.shared.load(url)
            if Task.isCancelled { return }
            if Pictures.shared.ready(url) != nil, image == nil { image = got } else { withAnimation(.easeOut(duration: 0.2)) { image = got } }
            failed = got == nil
        }
    }
}

/// The title as artwork, or as text when there is none.
struct TitleArt: View {
    let url: URL?
    let name: String
    var height: CGFloat = 90
    @State private var image: UIImage?
    @State private var done = false

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFit().frame(maxWidth: 300 * Look.scale, maxHeight: height, alignment: .bottomLeading).accessibilityLabel(name)
            } else {
                Text(name).font(.system(size: 34 * Look.scale, weight: .heavy)).lineLimit(3).minimumScaleFactor(0.6).opacity(done || url == nil ? 1 : 0)
            }
        }
        .shadow(color: .black.opacity(0.5), radius: 8)
        .task(id: url) {
            image = nil
            if let url { image = await Pictures.shared.load(url) }
            done = true
        }
    }
}

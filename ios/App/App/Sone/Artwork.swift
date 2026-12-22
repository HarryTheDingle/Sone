import CryptoKit
import UIKit

/// Album covers, kept on the phone so they're there straight away and without a connection.
enum Artwork {
    private static let cache = NSCache<NSString, UIImage>()
    /// Who's waiting for each address, so a cover shown in several places is only fetched once.
    private static var waiting: [String: [(URL?) -> Void]] = [:]
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpMaximumConnectionsPerHost = 6
        return URLSession(configuration: config)
    }()
    /// Big enough for the full-screen player.
    private static let maxSize = 1000

    private static let folder: URL = {
        let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("Covers")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }()

    /// Tries each address in order until one gives a picture. Answers on the main thread.
    static func find(_ addresses: [String], done: @escaping (URL?) -> Void) {
        if let known = addresses.map(place).first(where: { FileManager.default.fileExists(atPath: $0.path) }) { return done(known) }
        guard let address = addresses.first else { return done(nil) }
        fetch(address) { file in
            if let file { done(file) } else { find(Array(addresses.dropFirst()), done: done) }
        }
    }

    static func load(_ addresses: [String], done: @escaping (UIImage?) -> Void) {
        find(addresses) { file in
            guard let file else { return done(nil) }
            if let known = cache.object(forKey: file.path as NSString) { return done(known) }
            let image = UIImage(contentsOfFile: file.path)
            if let image { cache.setObject(image, forKey: file.path as NSString) }
            done(image)
        }
    }

    private static func place(_ address: String) -> URL {
        let name = SHA256.hash(data: Data(address.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appendingPathComponent("\(name).jpg")
    }

    private static func fetch(_ address: String, done: @escaping (URL?) -> Void) {
        if waiting[address] != nil {
            waiting[address]?.append(done)
            return
        }
        waiting[address] = [done]
        let finish = { (file: URL?) in
            let everyone = waiting.removeValue(forKey: address) ?? []
            for done in everyone { done(file) }
        }
        Server.shared.link(for: address) { result in
            guard case .success(let link) = result else { return finish(nil) }
            var request = URLRequest(url: link.url)
            for (name, value) in link.headers { request.setValue(value, forHTTPHeaderField: name) }
            session.dataTask(with: request) { data, response, _ in
                let isFound = (response as? HTTPURLResponse)?.statusCode == 200
                let file = isFound ? data.flatMap { keep($0, at: place(address)) } : nil
                DispatchQueue.main.async { finish(file) }
            }.resume()
        }
    }

    private static func keep(_ data: Data, at file: URL) -> URL? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxSize,
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let small = UIImage(cgImage: picture).jpegData(compressionQuality: 0.85) else { return nil }
        do {
            try small.write(to: file, options: .atomic)
            return file
        } catch {
            return nil
        }
    }

    /// The cover's strongest colour as #rrggbb, or nil when it's close to grey.
    static func tint(of image: UIImage) -> String? {
        let side = 28
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        guard let picture = image.cgImage, let context = CGContext(
            data: &pixels, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        context.draw(picture, in: CGRect(x: 0, y: 0, width: side, height: side))

        // Vivid pixels vote for their hue. The winning hue's average is the tint.
        var votes = [(weight: Double, red: Double, green: Double, blue: Double)](repeating: (0, 0, 0, 0), count: 12)
        for start in stride(from: 0, to: pixels.count, by: 4) {
            let red = Double(pixels[start]), green = Double(pixels[start + 1]), blue = Double(pixels[start + 2])
            let high = max(red, green, blue), spread = high - min(red, green, blue)
            guard high > 40, spread > 24 else { continue }
            var hue: Double
            if high == red { hue = (green - blue) / spread } else if high == green { hue = (blue - red) / spread + 2 } else { hue = (red - green) / spread + 4 }
            if hue < 0 { hue += 6 }
            let bucket = min(11, Int(hue * 2))
            let weight = (spread / high) * high
            votes[bucket].weight += weight
            votes[bucket].red += red * weight
            votes[bucket].green += green * weight
            votes[bucket].blue += blue * weight
        }
        guard let best = votes.max(by: { $0.weight < $1.weight }), best.weight > 1500 else { return nil }
        return String(format: "#%02x%02x%02x", Int(best.red / best.weight), Int(best.green / best.weight), Int(best.blue / best.weight))
    }
}

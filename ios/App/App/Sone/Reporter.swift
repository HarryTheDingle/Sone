import Foundation

/// Tells the website what's been listened to, and where each audiobook is up to. It's done here
/// rather than in the app's pages, because iOS pauses those while the phone is locked.
final class Reporter {
    /// A song counts as played after this many seconds, or half of a shorter song.
    private static let countsAfter = 30.0
    /// Bigger jumps between time updates are seeks, not listening.
    private static let maxStep = 5.0
    private static let placeEvery = 15.0

    private struct Listen {
        let id = UUID().uuidString.lowercased()
        let item: PlayerItem
        var lastTime: Double
        var duration = 0.0
        var seconds = 0.0
        var saved = 0.0
        var counts = false
        var placeSavedAt: Double
    }

    private var listen: Listen?
    private var sending = false
    private let defaults = UserDefaults.standard

    /// Where each audiobook is up to on this phone, by album.
    var places: [String: [String: Any]] {
        defaults.dictionary(forKey: "places") as? [String: [String: Any]] ?? [:]
    }

    func started(_ item: PlayerItem, at time: Double) {
        save()
        listen = Listen(item: item, lastTime: time, placeSavedAt: time)
    }

    func tick(time: Double, duration: Double) {
        guard var now = listen else { return }
        let step = time - now.lastTime
        now.lastTime = time
        now.duration = duration
        if step > 0, step < Self.maxStep { now.seconds += step }
        let justCounted = !now.counts && duration > 0 && now.seconds >= min(Self.countsAfter, duration / 2)
        if justCounted { now.counts = true }
        listen = now
        if justCounted { savePlay() }
        if now.item.isBook, time >= 2, abs(time - now.placeSavedAt) >= Self.placeEvery { savePlace() }
    }

    /// Called whenever playing stops or moves on, so nothing is lost if the app is closed.
    func save() {
        savePlay()
        savePlace()
    }

    private func savePlay() {
        guard let now = listen, now.counts, now.saved != now.seconds else { return }
        listen?.saved = now.seconds
        put("/api/me/plays/\(now.id)", as: "play-\(now.id)", ["trackId": now.item.trackId, "seconds": now.seconds])
    }

    private func savePlace() {
        guard let now = listen, now.item.isBook, now.lastTime >= 2, now.lastTime != now.placeSavedAt else { return }
        listen?.placeSavedAt = now.lastTime
        let place: [String: Any] = [
            "albumId": now.item.albumId, "trackId": now.item.trackId, "time": now.lastTime, "duration": now.duration,
        ]
        var all = places
        all[now.item.albumId] = place.merging(["updatedAt": Date().timeIntervalSince1970 * 1000]) { $1 }
        defaults.set(all, forKey: "places")
        put("/api/me/progress", as: "place-\(now.item.albumId)", place)
    }

    /// Clears one person's listening, so it isn't sent as someone else's.
    func forget() {
        listen = nil
        defaults.removeObject(forKey: "places")
        defaults.removeObject(forKey: "waiting")
    }

    // MARK: - Sending

    /// Anything that can't be sent now is kept, and sent the next time there's a connection.
    private func put(_ path: String, as key: String, _ body: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: body), let text = String(data: data, encoding: .utf8) else { return }
        var waiting = self.waiting
        waiting[key] = [path, text]
        self.waiting = waiting
        flush()
    }

    private var waiting: [String: [String]] {
        get { defaults.dictionary(forKey: "waiting") as? [String: [String]] ?? [:] }
        set { defaults.set(newValue, forKey: "waiting") }
    }

    func flush() {
        guard !sending, let (key, entry) = waiting.first, entry.count == 2 else { return }
        sending = true
        Server.shared.send("PUT", entry[0], body: entry[1]) { result in
            self.sending = false
            guard case .success(let answer) = result, answer.status < 500 else { return }
            // A newer version may have been added while this one was on its way.
            if self.waiting[key] == entry { self.waiting[key] = nil }
            self.flush()
        }
    }
}

import AVFoundation
import MediaPlayer
import UIKit

struct PlayerItem {
    /// Each place in the queue has its own key, because the same song can be queued twice.
    let key: Int
    let trackId: String
    let albumId: String
    let title: String
    let artist: String
    let album: String
    let isBook: Bool
    /// The song's address on the website, or a full address elsewhere for free music.
    let path: String
    let format: String
    let art: [String]
}

/// Plays the queue. It holds the queue itself, so music moves on to the next song
/// and the lock screen buttons work while iOS has the app's pages paused.
final class Player: NSObject {
    static let shared = Player()

    enum Repeat: String { case off, all, one }

    enum Sleep {
        case at(Date)
        /// A moment in the current song, for the end of a chapter.
        case atTime(Double)
        case atEnd
    }

    var onChange: (() -> Void)?

    private(set) var items: [PlayerItem] = []
    private(set) var index = -1
    private(set) var playId = 0
    private(set) var error: String?
    private(set) var rate: Float = 1
    private(set) var sleep: Sleep?
    var repeats: Repeat = .off { didSet { dropPrepared(); changed() } }
    let reporter = Reporter()

    private let av = AVQueuePlayer()
    /// What's loaded for the current song. Nil while its link is being found.
    private var loaded: AVPlayerItem?
    /// The next song, waiting in the player so there's no gap.
    private var prepared: (index: Int, item: AVPlayerItem)?
    private var preparing = false
    /// Changes with each load, so answers for an earlier song are ignored.
    private var load = 0
    private var wantsToPlay = false
    /// Where the current song was when it was last tried again, so one that never plays isn't tried forever.
    private var retriedAt: Double?
    private var startAt = 0.0
    /// The length to show while a song isn't loaded.
    private var knownDuration = 0.0
    private var observers: [NSKeyValueObservation] = []
    private var statusObserver: NSKeyValueObservation?
    private var artwork: (key: Int, image: UIImage)?

    /// How long before the end of a song to get the next one ready.
    private static let prepareBefore = 40.0
    private static let fadeOver = 8.0

    var current: PlayerItem? { items.indices.contains(index) ? items[index] : nil }
    var isPlaying: Bool { wantsToPlay }
    var isLoading: Bool { wantsToPlay && av.timeControlStatus != .playing }

    var time: Double {
        guard let loaded, av.currentItem === loaded else { return startAt }
        let seconds = av.currentTime().seconds
        return seconds.isFinite ? max(0, seconds) : 0
    }

    var duration: Double {
        guard let seconds = loaded?.duration.seconds, seconds.isFinite else { return knownDuration }
        return seconds
    }

    override init() {
        super.init()
        observers = [
            av.observe(\.currentItem) { [weak self] _, _ in DispatchQueue.main.async { self?.currentItemChanged() } },
            av.observe(\.timeControlStatus) { [weak self] _, _ in DispatchQueue.main.async { self?.changed() } },
        ]
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] _ in self?.tick() }
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(ended), name: .AVPlayerItemDidPlayToEndTime, object: nil)
        center.addObserver(self, selector: #selector(failedToFinish), name: .AVPlayerItemFailedToPlayToEndTime, object: nil)
        center.addObserver(self, selector: #selector(interrupted), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(routeChanged), name: AVAudioSession.routeChangeNotification, object: nil)
        addRemoteCommands()
    }

    // MARK: - The queue

    func setQueue(_ items: [PlayerItem], index: Int, at time: Double, duration: Double, play: Bool) {
        self.items = items
        load(index, at: time, play: play)
        if !play {
            knownDuration = duration
            changed()
        }
    }

    /// Changes what comes after a place in the queue, without touching the current song.
    func setUpcoming(_ upcoming: [PlayerItem], after key: Int) {
        guard let playing = current, let place = items.firstIndex(where: { $0.key == key }) else { return }
        items = Array(items.prefix(place + 1)) + upcoming
        dropPrepared()
        // The next song may have started while this was on its way.
        guard let now = items.firstIndex(where: { $0.key == playing.key }) else {
            return load(min(place + 1, items.count - 1), at: 0, play: wantsToPlay)
        }
        index = now
        changed()
    }

    func jump(to key: Int) {
        if let found = items.firstIndex(where: { $0.key == key }) { load(found, at: 0, play: true) }
    }

    func next() {
        if items.indices.contains(index + 1) {
            load(index + 1, at: 0, play: true)
        } else if repeats == .all, !items.isEmpty {
            load(0, at: 0, play: true)
        }
    }

    func previous() {
        // Like most players: restart the song first, then go back one.
        if time > 3 || index <= 0 { seek(to: 0) } else { load(index - 1, at: 0, play: true) }
    }

    private var nextIndex: Int? {
        if repeats == .one { return index }
        if items.indices.contains(index + 1) { return index + 1 }
        return repeats == .all && !items.isEmpty ? 0 : nil
    }

    // MARK: - Playing

    func play() {
        guard current != nil else { return }
        if error != nil || loaded == nil { return load(index, at: time, play: true) }
        wantsToPlay = true
        startSession()
        av.defaultRate = rate
        av.playImmediately(atRate: rate)
        changed()
    }

    func pause() {
        wantsToPlay = false
        av.pause()
        reporter.save()
        changed()
    }

    func toggle() { wantsToPlay ? pause() : play() }

    func seek(to time: Double) {
        let target = max(0, duration > 0 ? min(time, max(0, duration - 0.5)) : time)
        guard let loaded, loaded.status == .readyToPlay else {
            startAt = target
            return changed()
        }
        av.seek(to: CMTime(seconds: target, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async { self?.changed() }
        }
    }

    func setRate(_ rate: Float) {
        self.rate = rate
        av.defaultRate = rate
        if wantsToPlay { av.rate = rate }
        changed()
    }

    func setSleep(_ sleep: Sleep?) {
        self.sleep = sleep
        av.volume = 1
        dropPrepared()
        changed()
    }

    func stop() {
        pause()
        load += 1
        items = []
        index = -1
        clearPlayer()
        UserDefaults.standard.removeObject(forKey: "last")
        changed()
    }

    // MARK: - Loading

    private func load(_ index: Int, at time: Double, play: Bool, retrying: Bool = false) {
        guard items.indices.contains(index) else { return }
        reporter.save()
        load += 1
        let load = self.load
        self.index = index
        if !retrying {
            playId += 1
            retriedAt = nil
        }
        startAt = time
        knownDuration = 0
        error = nil
        wantsToPlay = play
        clearPlayer()
        let item = items[index]
        reporter.started(item, at: time)
        loadArtwork(for: item)
        changed()
        // A paused song is fetched when it's played, so opening the app doesn't use up a link.
        guard play else { return }
        startSession()

        makeItem(for: item, fresh: retrying) { [weak self] made in
            guard let self, load == self.load else { return }
            guard let made else { return self.failed() }
            self.loaded = made
            self.watch(made)
            self.av.insert(made, after: nil)
            if time > 0 { made.seek(to: CMTime(seconds: time, preferredTimescale: 600), completionHandler: nil) }
            self.av.defaultRate = self.rate
            if self.wantsToPlay { self.av.play() }
            self.changed()
        }
    }

    private func clearPlayer() {
        statusObserver = nil
        loaded = nil
        prepared = nil
        av.pause()
        av.removeAllItems()
    }

    /// Uses the copy saved on the phone if there is one.
    private func makeItem(for item: PlayerItem, fresh: Bool = false, done: @escaping (AVPlayerItem?) -> Void) {
        let finish = { (asset: AVURLAsset) in
            let made = AVPlayerItem(asset: asset)
            made.audioTimePitchAlgorithm = .timeDomain
            done(made)
        }
        if let file = Downloads.shared.file(for: item.trackId, format: item.format) {
            return finish(AVURLAsset(url: file, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]))
        }
        Server.shared.link(for: item.path, fresh: fresh) { result in
            guard case .success(let link) = result else { return done(nil) }
            var options: [String: Any] = [:]
            if !link.headers.isEmpty { options["AVURLAssetHTTPHeaderFieldsKey"] = link.headers }
            // TorBox's links don't always say what kind of file they are.
            if #available(iOS 17.0, *), let type = Self.types[item.format.lowercased()] { options[AVURLAssetOverrideMIMETypeKey] = type }
            finish(AVURLAsset(url: link.url, options: options))
        }
    }

    private static let types = [
        "mp3": "audio/mpeg", "flac": "audio/flac", "m4a": "audio/mp4", "m4b": "audio/mp4",
        "aac": "audio/aac", "ogg": "audio/ogg", "opus": "audio/ogg", "wav": "audio/wav",
    ]

    private func watch(_ item: AVPlayerItem) {
        statusObserver = item.observe(\.status) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, item === self.loaded else { return }
                if item.status == .failed { self.failed() } else { self.changed() }
            }
        }
        if item.status == .failed { failed() }
    }

    private func prepareNext() {
        guard !preparing, prepared == nil, loaded != nil, let next = nextIndex else { return }
        if case .atEnd = sleep { return }
        preparing = true
        let load = self.load
        let item = items[next]
        makeItem(for: item) { [weak self] made in
            guard let self else { return }
            self.preparing = false
            // The queue may have changed while the link was being found.
            guard load == self.load, let made, let loaded = self.loaded, self.nextIndex == next, self.items[next].key == item.key else { return }
            guard self.av.canInsert(made, after: loaded) else { return }
            self.av.insert(made, after: loaded)
            self.prepared = (next, made)
        }
    }

    private func dropPrepared() {
        if let prepared { av.remove(prepared.item) }
        prepared = nil
    }

    // MARK: - What the player reports

    private func currentItemChanged() {
        guard let prepared, av.currentItem === prepared.item else { return }
        reporter.save()
        self.prepared = nil
        index = prepared.index
        loaded = prepared.item
        startAt = 0
        playId += 1
        retriedAt = nil
        error = nil
        load += 1
        watch(prepared.item)
        if let current {
            reporter.started(current, at: 0)
            loadArtwork(for: current)
        }
        changed()
    }

    @objc private func ended(_ notification: Notification) {
        DispatchQueue.main.async {
            // When the next song is ready the player moves to it by itself.
            guard let item = notification.object as? AVPlayerItem, item === self.loaded, self.prepared == nil else { return }
            if case .atEnd = self.sleep {
                self.setSleep(nil)
                if let next = self.nextIndex { self.load(next, at: 0, play: false) } else { self.rewind() }
            } else if let next = self.nextIndex {
                self.load(next, at: 0, play: true)
            } else {
                self.rewind()
            }
        }
    }

    /// Leaves the last song ready to start again.
    private func rewind() {
        let duration = self.duration
        pause()
        load += 1
        clearPlayer()
        startAt = 0
        knownDuration = duration
        changed()
    }

    @objc private func failedToFinish(_ notification: Notification) {
        DispatchQueue.main.async {
            if let item = notification.object as? AVPlayerItem, item === self.loaded { self.failed() }
        }
    }

    /// Links run out after a few hours, so a failure is tried once more with a new one.
    private func failed() {
        if retriedAt == nil {
            retriedAt = time
            return load(index, at: time, play: wantsToPlay, retrying: true)
        }
        startAt = time
        wantsToPlay = false
        clearPlayer()
        let advice = current?.format.lowercased() == "ogg" ? "iPhones can't play OGG files." : "Check your connection, then try again."
        error = "Couldn't play \(current?.title ?? "this"). \(advice)"
        changed()
    }

    /// Where to pick up from if the app is closed.
    var last: [String: Any]? { UserDefaults.standard.dictionary(forKey: "last") }

    private func remember() {
        guard let current else { return }
        UserDefaults.standard.set(["key": current.key, "time": time, "duration": duration] as [String: Any], forKey: "last")
    }

    private func tick() {
        guard let loaded, av.currentItem === loaded else { return }
        let time = self.time, duration = self.duration
        remember()
        reporter.tick(time: time, duration: duration)
        // It's playing again, so a long book can get another new link later on.
        if let from = retriedAt, time > from + 10 { retriedAt = nil }
        if wantsToPlay { checkSleep(at: time) }
        if duration > 0, duration - time < Self.prepareBefore { prepareNext() }
        onChange?()
    }

    private func checkSleep(at time: Double) {
        let left: Double
        switch sleep {
        case .at(let date): left = date.timeIntervalSinceNow
        case .atTime(let end): left = (end - time) / Double(max(rate, 0.1))
        default: return
        }
        if left <= 0 {
            pause()
            setSleep(nil)
        } else {
            av.volume = Float(min(1, left / Self.fadeOver))
        }
    }

    private func changed() {
        remember()
        updateNowPlaying()
        onChange?()
    }

    // MARK: - Sharing the phone's sound

    private func startSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: current?.isBook == true ? .spokenAudio : .default, policy: .longFormAudio)
        try? session.setActive(true)
    }

    @objc private func interrupted(_ notification: Notification) {
        let info = notification.userInfo
        guard let raw = info?[AVAudioSessionInterruptionTypeKey] as? UInt, let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        let options = AVAudioSession.InterruptionOptions(rawValue: info?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
        DispatchQueue.main.async {
            if type == .began {
                self.resumesAfterInterruption = self.wantsToPlay
                if self.wantsToPlay { self.pause() }
            } else if self.resumesAfterInterruption, options.contains(.shouldResume) {
                self.play()
            }
        }
    }

    private var resumesAfterInterruption = false

    @objc private func routeChanged(_ notification: Notification) {
        // Unplugging headphones shouldn't carry on out loud.
        guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable else { return }
        DispatchQueue.main.async { if self.wantsToPlay { self.pause() } }
    }

    // MARK: - Lock screen

    private func addRemoteCommands() {
        let remote = MPRemoteCommandCenter.shared()
        func on(_ command: MPRemoteCommand, _ action: @escaping (MPRemoteCommandEvent) -> Void) {
            command.addTarget { [weak self] event in
                guard self?.current != nil else { return .noActionableNowPlayingItem }
                action(event)
                return .success
            }
        }
        on(remote.playCommand) { [weak self] _ in self?.play() }
        on(remote.pauseCommand) { [weak self] _ in self?.pause() }
        on(remote.togglePlayPauseCommand) { [weak self] _ in self?.toggle() }
        on(remote.nextTrackCommand) { [weak self] _ in self?.next() }
        on(remote.previousTrackCommand) { [weak self] _ in self?.previous() }
        remote.skipBackwardCommand.preferredIntervals = [15]
        remote.skipForwardCommand.preferredIntervals = [30]
        on(remote.skipBackwardCommand) { [weak self] _ in self.map { $0.seek(to: $0.time - 15) } }
        on(remote.skipForwardCommand) { [weak self] _ in self.map { $0.seek(to: $0.time + 30) } }
        on(remote.changePlaybackPositionCommand) { [weak self] event in
            if let event = event as? MPChangePlaybackPositionCommandEvent { self?.seek(to: event.positionTime) }
        }
    }

    private func updateNowPlaying() {
        let info = MPNowPlayingInfoCenter.default()
        guard let current else {
            info.nowPlayingInfo = nil
            return
        }
        // Audiobooks get skip buttons, and music gets previous and next.
        let remote = MPRemoteCommandCenter.shared()
        remote.skipBackwardCommand.isEnabled = current.isBook
        remote.skipForwardCommand.isEnabled = current.isBook
        remote.previousTrackCommand.isEnabled = !current.isBook
        remote.nextTrackCommand.isEnabled = !current.isBook && (repeats == .all || items.indices.contains(index + 1))

        var now: [String: Any] = [
            MPMediaItemPropertyTitle: current.title,
            MPMediaItemPropertyArtist: current.artist,
            MPMediaItemPropertyAlbumTitle: current.album,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: time,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying && !isLoading ? Double(rate) : 0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: Double(rate),
        ]
        if duration > 0 { now[MPMediaItemPropertyPlaybackDuration] = duration }
        if let artwork, artwork.key == current.key {
            now[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: artwork.image.size) { _ in artwork.image }
        }
        info.nowPlayingInfo = now
    }

    private func loadArtwork(for item: PlayerItem) {
        Artwork.load(item.art) { [weak self] image in
            guard let self, let image, self.current?.key == item.key else { return }
            self.artwork = (item.key, image)
            self.updateNowPlaying()
        }
    }
}

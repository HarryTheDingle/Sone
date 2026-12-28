import AVKit
import Capacitor
import UIKit

/// What the app's pages can ask the phone to do. The matching list is in src/app/native.ts.
@objc(SonePlugin)
final class SonePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SonePlugin"
    let jsName = "Sone"
    let pluginMethods: [CAPPluginMethod] = [
        "info", "signIn", "signOut", "request", "cover", "tint", "open", "tap", "showOutputs", "read", "write",
        "setQueue", "setUpcoming", "jump", "next", "previous", "play", "pause", "seek", "setRate", "setRepeat", "setSleep", "stop", "state",
        "download", "cancelDownloads", "removeDownloads", "downloads",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let player = Player.shared
    private let saved = Downloads.shared
    private let server = Server.shared
    private let outputs = AVRoutePickerView()

    override func load() {
        player.onChange = { [weak self] in
            // The pages are paused in the background, and catch up when the app is opened again.
            guard let self, UIApplication.shared.applicationState != .background else { return }
            self.notifyListeners("player", data: self.playerState)
        }
        saved.onChange = { [weak self] id, change in
            self?.notifyListeners("download", data: change.merging(["id": id]) { $1 })
        }
        server.onSignedOut = { [weak self] in self?.notifyListeners("signedOut", data: [:]) }
        NotificationCenter.default.addObserver(self, selector: #selector(opened), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func opened() {
        player.reporter.flush()
        notifyListeners("player", data: playerState)
        notifyListeners("opened", data: [:])
    }

    // MARK: - The website

    @objc func info(_ call: CAPPluginCall) {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        call.resolve(["version": version, "platform": "ios", "signedIn": server.isSignedIn, "server": server.base.absoluteString])
    }

    @objc func signIn(_ call: CAPPluginCall) {
        if let token = call.getString("token"), !token.isEmpty {
            DispatchQueue.main.async {
                self.server.signIn(token: token)
                call.resolve(["signedIn": true])
            }
            return
        }
        if let email = call.getString("email"), let password = call.getString("password"), !email.isEmpty, !password.isEmpty {
            DispatchQueue.main.async {
                self.server.login(email: email, password: password) { ok, error in
                    var result: [String: Any] = ["signedIn": ok]
                    if let error { result["error"] = error }
                    call.resolve(result)
                }
            }
            return
        }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.reject("No window") }
            SignIn.present(over: host) { token in
                if let token { self.server.signIn(token: token) }
                call.resolve(["signedIn": token != nil])
            }
        }
    }

    @objc func signOut(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player.stop()
            self.player.reporter.forget()
            self.server.signIn(token: nil)
            SignIn.forget { call.resolve() }
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        guard let method = call.getString("method"), let path = call.getString("path") else { return call.reject("Missing path") }
        let body = call.getString("body")
        DispatchQueue.main.async {
            self.server.send(method, path, body: body) { result in
                switch result {
                case .success(let answer): call.resolve(["status": answer.status, "body": String(decoding: answer.body, as: UTF8.self)])
                case .failure(let failure): self.reject(call, failure)
                }
            }
        }
    }

    private func reject(_ call: CAPPluginCall, _ failure: Server.Failure) {
        switch failure {
        case .signedOut: call.reject("Signed out", "SIGNED_OUT")
        case .offline: call.reject("No connection", "OFFLINE")
        case .unexpected: call.reject("Unexpected answer", "UNEXPECTED")
        }
    }

    // MARK: - The phone

    @objc func cover(_ call: CAPPluginCall) {
        let art = call.getArray("art", String.self) ?? []
        DispatchQueue.main.async {
            Artwork.find(art) { file in
                if let file { call.resolve(["url": file.absoluteString]) } else { call.reject("No cover") }
            }
        }
    }

    @objc func tint(_ call: CAPPluginCall) {
        let art = call.getArray("art", String.self) ?? []
        DispatchQueue.main.async {
            Artwork.load(art) { image in call.resolve(["color": image.flatMap(Artwork.tint(of:)) ?? ""]) }
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        guard let url = call.getString("url").flatMap({ URL(string: $0) }), url.scheme == "https" else { return call.reject("Can't open that") }
        DispatchQueue.main.async { UIApplication.shared.open(url) }
        call.resolve()
    }

    @objc func tap(_ call: CAPPluginCall) {
        DispatchQueue.main.async { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
        call.resolve()
    }

    /// Opens the list of speakers and headphones, by pressing the button iOS provides for it.
    @objc func showOutputs(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.outputs.superview == nil, let view = self.bridge?.viewController?.view {
                self.outputs.frame = CGRect(x: view.bounds.midX, y: view.bounds.maxY, width: 1, height: 1)
                self.outputs.isHidden = true
                view.addSubview(self.outputs)
            }
            let button = self.outputs.subviews.compactMap { $0 as? UIButton }.first
            button?.sendActions(for: .touchUpInside)
            call.resolve()
        }
    }

    /// Small files the pages keep, such as the library for when there's no connection.
    @objc func read(_ call: CAPPluginCall) {
        let text = notes(call.getString("key")).flatMap { try? String(contentsOf: $0, encoding: .utf8) }
        call.resolve(["value": text ?? NSNull()])
    }

    @objc func write(_ call: CAPPluginCall) {
        guard let file = notes(call.getString("key")) else { return call.reject("Missing key") }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try (call.getString("value") ?? "").write(to: file, atomically: true, encoding: .utf8)
            call.resolve()
        } catch {
            call.reject("Couldn't save that")
        }
    }

    private func notes(_ key: String?) -> URL? {
        guard let key, !key.isEmpty, key.allSatisfy({ $0.isLetter || $0 == "-" }) else { return nil }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Notes/\(key).json")
    }

    // MARK: - The player

    @objc func setQueue(_ call: CAPPluginCall) {
        let items = readItems(call)
        let index = call.getInt("index") ?? 0, play = call.getBool("play") ?? true
        let time = call.getDouble("time") ?? 0, duration = call.getDouble("duration") ?? 0
        control(call) { $0.setQueue(items, index: index, at: time, duration: duration, play: play) }
    }

    @objc func setUpcoming(_ call: CAPPluginCall) {
        let items = readItems(call)
        let key = call.getInt("after") ?? -1
        control(call) { $0.setUpcoming(items, after: key) }
    }

    @objc func jump(_ call: CAPPluginCall) {
        let key = call.getInt("key") ?? -1
        control(call) { $0.jump(to: key) }
    }

    @objc func next(_ call: CAPPluginCall) { control(call) { $0.next() } }
    @objc func previous(_ call: CAPPluginCall) { control(call) { $0.previous() } }
    @objc func play(_ call: CAPPluginCall) { control(call) { $0.play() } }
    @objc func pause(_ call: CAPPluginCall) { control(call) { $0.pause() } }
    @objc func stop(_ call: CAPPluginCall) { control(call) { $0.stop() } }

    @objc func seek(_ call: CAPPluginCall) {
        let time = call.getDouble("time") ?? 0
        control(call) { $0.seek(to: time) }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        let rate = call.getFloat("rate") ?? 1
        control(call) { $0.setRate(rate) }
    }

    @objc func setRepeat(_ call: CAPPluginCall) {
        let mode = Player.Repeat(rawValue: call.getString("mode") ?? "") ?? .off
        control(call) { $0.repeats = mode }
    }

    @objc func setSleep(_ call: CAPPluginCall) {
        let sleep: Player.Sleep?
        if let minutes = call.getDouble("minutes") {
            sleep = .at(Date().addingTimeInterval(minutes * 60))
        } else if let time = call.getDouble("atTime") {
            sleep = .atTime(time)
        } else {
            sleep = call.getBool("atEnd") == true ? .atEnd : nil
        }
        control(call) { $0.setSleep(sleep) }
    }

    @objc func state(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.playerState) }
    }

    private func control(_ call: CAPPluginCall, _ action: @escaping (Player) -> Void) {
        DispatchQueue.main.async {
            action(self.player)
            call.resolve()
        }
    }

    private func readItems(_ call: CAPPluginCall) -> [PlayerItem] {
        (call.getArray("items", JSObject.self) ?? []).compactMap { item in
            guard let key = item["key"] as? Int, let trackId = item["trackId"] as? String, let path = item["path"] as? String else { return nil }
            let text = { (name: String) in item[name] as? String ?? "" }
            return PlayerItem(
                key: key, trackId: trackId, albumId: text("albumId"), title: text("title"), artist: text("artist"), album: text("album"),
                isBook: item["isBook"] as? Bool ?? false, path: path, format: text("format"), art: item["art"] as? [String] ?? []
            )
        }
    }

    private var playerState: [String: Any] {
        var state: [String: Any] = [
            "key": player.current?.key ?? -1,
            "playId": player.playId,
            "playing": player.isPlaying,
            "loading": player.isLoading,
            "time": player.time,
            "duration": player.duration,
            "rate": player.rate,
            "repeat": player.repeats.rawValue,
            "error": player.error ?? NSNull(),
            "places": player.reporter.places,
            "last": player.last ?? NSNull(),
        ]
        switch player.sleep {
        case .at(let date): state["sleep"] = ["until": date.timeIntervalSince1970 * 1000]
        case .atTime(let time): state["sleep"] = ["atTime": time]
        case .atEnd: state["sleep"] = ["atEnd": true]
        case nil: state["sleep"] = NSNull()
        }
        return state
    }

    // MARK: - Saved songs

    @objc func download(_ call: CAPPluginCall) {
        let files = (call.getArray("files", JSObject.self) ?? []).compactMap { file -> (id: String, path: String, format: String)? in
            guard let id = file["id"] as? String, let path = file["path"] as? String, let format = file["format"] as? String else { return nil }
            return (id, path, format)
        }
        DispatchQueue.main.async {
            self.saved.start(files)
            call.resolve()
        }
    }

    @objc func cancelDownloads(_ call: CAPPluginCall) {
        let ids = Set(call.getArray("ids", String.self) ?? [])
        DispatchQueue.main.async {
            self.saved.cancel(ids)
            call.resolve()
        }
    }

    @objc func removeDownloads(_ call: CAPPluginCall) {
        let ids = Set(call.getArray("ids", String.self) ?? [])
        DispatchQueue.main.async {
            self.saved.remove(ids)
            call.resolve()
        }
    }

    @objc func downloads(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let files = self.saved.files.mapValues { ["url": $0.url.absoluteString, "bytes": $0.bytes] as [String: Any] }
            call.resolve(["files": files, "active": self.saved.progress])
        }
    }
}

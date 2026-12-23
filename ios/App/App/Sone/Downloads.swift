import Foundation

/// Songs saved on the phone. iOS does the downloading, so it carries on when the app is closed.
final class Downloads: NSObject, URLSessionDownloadDelegate {
    static let shared = Downloads()

    var onChange: ((_ id: String, _ change: [String: Any]) -> Void)?
    /// Given by iOS when it wakes the app to finish downloads, and called back when they're dealt with.
    var onBackgroundEventsHandled: (() -> Void)?

    let folder: URL
    private(set) var progress: [String: Double] = [:]
    private var toStart: [(id: String, path: String, format: String)] = []
    private var starting = false
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(withIdentifier: "app.sone.downloads")
        config.httpMaximumConnectionsPerHost = 3
        config.sessionSendsLaunchEvents = true
        return URLSession(configuration: config, delegate: self, delegateQueue: .main)
    }()

    override init() {
        var folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Music")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // They can be fetched again, so they don't belong in the phone's backup.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        self.folder = folder
        super.init()
        session.getAllTasks { tasks in
            DispatchQueue.main.async {
                for task in tasks { if let id = Self.name(of: task)?.id { self.progress[id] = self.progress[id] ?? 0 } }
            }
        }
    }

    /// Saved files by song, with their sizes.
    var files: [String: (url: URL, bytes: Int)] {
        let found = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return Dictionary(found.map { url in
            let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            return (url.deletingPathExtension().lastPathComponent, (url, bytes))
        }, uniquingKeysWith: { first, _ in first })
    }

    func file(for id: String, format: String) -> URL? {
        let url = place(id, format)
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    func start(_ wanted: [(id: String, path: String, format: String)]) {
        for file in wanted where progress[file.id] == nil && self.file(for: file.id, format: file.format) == nil {
            progress[file.id] = 0
            toStart.append(file)
        }
        startNext()
    }

    /// Links are asked for one at a time, to stay within TorBox's limits.
    private func startNext() {
        guard !starting, !toStart.isEmpty else { return }
        starting = true
        let file = toStart.removeFirst()
        Server.shared.link(for: file.path) { result in
            self.starting = false
            defer { self.startNext() }
            // It may have been cancelled in the meantime.
            guard self.progress[file.id] != nil else { return }
            guard case .success(let link) = result else { return self.fail(file.id) }
            var request = URLRequest(url: link.url)
            for (name, value) in link.headers { request.setValue(value, forHTTPHeaderField: name) }
            let task = self.session.downloadTask(with: request)
            task.taskDescription = "\(file.id)|\(file.format)"
            task.resume()
        }
    }

    func cancel(_ ids: Set<String>) {
        toStart.removeAll { ids.contains($0.id) }
        for id in ids { progress[id] = nil }
        session.getAllTasks { tasks in
            for task in tasks { if let id = Self.name(of: task)?.id, ids.contains(id) { task.cancel() } }
        }
    }

    func remove(_ ids: Set<String>) {
        cancel(ids)
        for (id, file) in files where ids.contains(id) { try? FileManager.default.removeItem(at: file.url) }
    }

    // MARK: - Progress from iOS

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let (id, format) = Self.name(of: downloadTask) else { return }
        guard let status = (downloadTask.response as? HTTPURLResponse)?.statusCode, status == 200 else { return fail(id) }
        let destination = place(id, format)
        try? FileManager.default.removeItem(at: destination)
        do {
            try FileManager.default.moveItem(at: location, to: destination)
            progress[id] = nil
            onChange?(id, ["done": true])
        } catch {
            fail(id)
        }
    }

    func urlSession(
        _ session: URLSession, downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
    ) {
        guard let id = Self.name(of: downloadTask)?.id, let before = progress[id], totalBytesExpectedToWrite > 0 else { return }
        let now = Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)
        guard now - before >= 0.02 else { return }
        progress[id] = now
        onChange?(id, ["progress": now])
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard error != nil, let id = Self.name(of: task)?.id, progress[id] != nil else { return }
        fail(id)
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        onBackgroundEventsHandled?()
        onBackgroundEventsHandled = nil
    }

    private func fail(_ id: String) {
        progress[id] = nil
        onChange?(id, ["failed": true])
    }

    private func place(_ id: String, _ format: String) -> URL {
        folder.appendingPathComponent("\(id).\(format.lowercased())")
    }

    private static func name(of task: URLSessionTask) -> (id: String, format: String)? {
        guard let parts = task.taskDescription?.split(separator: "|"), parts.count == 2 else { return nil }
        return (String(parts[0]), String(parts[1]))
    }
}

import Foundation
import Security

/// The website the app gets its library from. Cloudflare Access guards it, and lets
/// requests through that carry the token it gave when the person signed in.
final class Server: NSObject, URLSessionTaskDelegate {
    static let shared = Server()

    enum Failure: Error {
        case signedOut
        case offline
        case unexpected
    }

    struct Answer {
        let status: Int
        let body: Data
        let location: URL?
    }

    /// Where a song can be fetched from, with any headers it needs.
    struct Link {
        let url: URL
        let headers: [String: String]
    }

    let base: URL
    var onSignedOut: (() -> Void)?

    private(set) var token: String?
    private var links: [String: (link: Link, expires: Date)] = [:]
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 25
        return URLSession(configuration: config, delegate: self, delegateQueue: .main)
    }()

    override init() {
        let address = Bundle.main.object(forInfoDictionaryKey: "SoneServer") as? String ?? ""
        base = URL(string: address) ?? URL(string: "https://localhost")!
        token = Keychain.read()
        super.init()
    }

    /// The website lets anyone in when it runs on this computer for development, and so does the app.
    var isSignedIn: Bool { token != nil || base.host == "localhost" }

    func signIn(token: String?) {
        self.token = token
        links = [:]
        Keychain.write(token)
    }

    /// Signs in with a Lumen (Stremio) email and password via /api/auth/login.
    func login(email: String, password: String, done: @escaping (Bool, String?) -> Void) {
        guard let url = URL(string: "/api/auth/login", relativeTo: base)?.absoluteURL else {
            return done(false, "Invalid server URL.")
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(origin, forHTTPHeaderField: "Origin")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["email": email, "password": password])
        session.dataTask(with: request) { data, response, _ in
            guard let http = response as? HTTPURLResponse else {
                return done(false, "Couldn't reach the server. Check your connection.")
            }
            let json = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]) ?? [:]
            if http.statusCode == 200, let token = json["token"] as? String, !token.isEmpty {
                self.signIn(token: token)
                return done(true, nil)
            }
            let message = (json["error"] as? String) ?? "Incorrect Lumen email or password."
            done(false, message)
        }.resume()
    }

    /// Calls the website. Answers on the main thread.
    func send(_ method: String, _ path: String, body: String? = nil, done: @escaping (Result<Answer, Failure>) -> Void) {
        // The token must never go to another site, so only paths on ours are accepted.
        guard path.hasPrefix("/"), !path.hasPrefix("//"),
              let url = URL(string: path, relativeTo: base)?.absoluteURL, url.host == base.host else {
            return done(.failure(.unexpected))
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        for (name, value) in authHeaders { request.setValue(value, forHTTPHeaderField: name) }
        if method != "GET" { request.setValue(origin, forHTTPHeaderField: "Origin") }
        if let body {
            request.httpBody = Data(body.utf8)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        session.dataTask(with: request) { data, response, _ in
            guard let http = response as? HTTPURLResponse else { return done(.failure(.offline)) }
            let location = http.value(forHTTPHeaderField: "Location").flatMap { URL(string: $0, relativeTo: url)?.absoluteURL }
            if http.statusCode == 401 || location?.host?.hasSuffix(".cloudflareaccess.com") == true {
                self.onSignedOut?()
                return done(.failure(.signedOut))
            }
            done(.success(Answer(status: http.statusCode, body: data ?? Data(), location: location)))
        }.resume()
    }

    /// Finds where a song or picture is. TorBox files are behind a temporary link, which is reused for an hour.
    func link(for path: String, fresh: Bool = false, done: @escaping (Result<Link, Failure>) -> Void) {
        if !path.hasPrefix("/") {
            guard let url = URL(string: path) else { return done(.failure(.unexpected)) }
            return done(.success(Link(url: url, headers: [:])))
        }
        // The website passes these through itself, so they need the token.
        if path.hasPrefix("/api/easynews/") {
            guard let url = URL(string: path, relativeTo: base)?.absoluteURL else { return done(.failure(.unexpected)) }
            return done(.success(Link(url: url, headers: authHeaders)))
        }
        if !fresh, let known = links[path], known.expires > Date() { return done(.success(known.link)) }
        send("GET", path) { result in
            switch result {
            case .failure(let failure): done(.failure(failure))
            case .success(let answer):
                guard let url = answer.location else { return done(.failure(.unexpected)) }
                let link = Link(url: url, headers: [:])
                self.links[path] = (link, Date().addingTimeInterval(3600))
                done(.success(link))
            }
        }
    }

    private var authHeaders: [String: String] {
        token.map { ["Authorization": "Stremio \($0)", "cf-access-token": $0] } ?? [:]
    }

    private var origin: String {
        let port = base.port.map { ":\($0)" } ?? ""
        return "\(base.scheme ?? "https")://\(base.host ?? "")\(port)"
    }

    /// Redirects are read, not followed: one leads to a song, or to the sign-in page.
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

/// Keeps the sign-in token. Readable while the phone is locked, so music can carry on.
private enum Keychain {
    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "app.sone.sign-in",
        kSecAttrAccount: "access",
    ]

    static func read() -> String? {
        var found: CFTypeRef?
        let request = query.merging([kSecReturnData: true]) { $1 }
        guard SecItemCopyMatching(request as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ token: String?) {
        SecItemDelete(query as CFDictionary)
        guard let token else { return }
        let item = query.merging([
            kSecValueData: Data(token.utf8),
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlock,
        ]) { $1 }
        SecItemAdd(item as CFDictionary, nil)
    }
}

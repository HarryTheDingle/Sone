import UIKit
import WebKit

/// Shows Cloudflare's sign-in page, and hands back the token it leaves once the person is through.
final class SignIn: UIViewController, WKNavigationDelegate, UIAdaptivePresentationControllerDelegate {
    private let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    private var done: ((String?) -> Void)?

    static func present(over host: UIViewController, done: @escaping (String?) -> Void) {
        let page = SignIn()
        page.done = done
        let navigation = UINavigationController(rootViewController: page)
        navigation.overrideUserInterfaceStyle = .dark
        navigation.presentationController?.delegate = page
        host.present(navigation, animated: true)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Sign in to Sone"
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            systemItem: .cancel,
            primaryAction: UIAction { [weak self] _ in self?.finish(nil) }
        )
        web.navigationDelegate = self
        view = web
        web.load(URLRequest(url: Server.shared.base.appendingPathComponent("api/profile")))
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { lookForToken() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { lookForToken() }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        done?(nil)
        done = nil
    }

    /// Only the website itself comes after signing in, so reaching it means the cookie is there.
    private func lookForToken() {
        guard let url = web.url, let host = Server.shared.base.host, url.host == host, !url.path.hasPrefix("/cdn-cgi/") else { return }
        web.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            let cookie = cookies.first {
                $0.name == "CF_Authorization" && $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")) == host
            }
            if let cookie { self?.finish(cookie.value) }
        }
    }

    private func finish(_ token: String?) {
        guard let done else { return }
        self.done = nil
        dismiss(animated: true)
        done(token)
    }

    /// Forgets the sign-in page's cookies, so the next person has to sign in themselves.
    static func forget(done: @escaping () -> Void) {
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            for cookie in cookies { WKWebsiteDataStore.default().httpCookieStore.delete(cookie) }
            done()
        }
    }
}

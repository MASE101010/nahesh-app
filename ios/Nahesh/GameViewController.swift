import UIKit
import WebKit
import StoreKit

/// המסך היחיד של האפליקציה: WKWebView שטוען את תיקיית web, באנר למטה,
/// וגשר הודעות בין ה-JavaScript של המשחק לבין Swift.
final class GameViewController: UIViewController {

    private static let bgColor = UIColor(red: 0.988, green: 0.922, blue: 0.827, alpha: 1)
    private static let messageName = "nahesh"
    private static let storagePrefix = "nahesh.save."

    private var webView: WKWebView!
    private let adContainer = UIView()
    private var adContainerHeight: NSLayoutConstraint!
    private var ads: AdsManager!
    private var didLoadPage = false

    // MARK: - מחזור חיים

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.bgColor

        setUpAdContainer()
        setUpWebView()

        ads = AdsManager(
            presenter: self,
            bannerContainer: adContainer,
            onBannerHeightChange: { [weak self] height in
                self?.setAdContainerHeight(height)
            },
            onRewardResult: { [weak self] requestId, success in
                self?.sendRewardResult(requestId: requestId, success: success)
            },
            onStateChange: { [weak self] rewardedReady, privacyOptions in
                self?.sendAdState(rewardedReady: rewardedReady, privacyOptions: privacyOptions)
            }
        )

        if let error = AdsConfig.validationError(
            infoPlistAppID: Bundle.main.object(forInfoDictionaryKey: "GADApplicationIdentifier") as? String
        ) {
            showConfigError(error)
            return
        }

        ads.start()
        loadGame()

        NotificationCenter.default.addObserver(
            self, selector: #selector(appWillResignActive),
            name: UIApplication.willResignActiveNotification, object: nil
        )
        NotificationCenter.default.addObserver(
            self, selector: #selector(appDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification, object: nil
        )
    }

    deinit {
        webView?.configuration.userContentController
            .removeScriptMessageHandler(forName: Self.messageName)
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    // MARK: - בניית הממשק

    private func setUpAdContainer() {
        adContainer.translatesAutoresizingMaskIntoConstraints = false
        adContainer.backgroundColor = Self.bgColor
        adContainer.clipsToBounds = true
        view.addSubview(adContainer)

        adContainerHeight = adContainer.heightAnchor.constraint(equalToConstant: 0)
        NSLayoutConstraint.activate([
            adContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            adContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            adContainer.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            adContainerHeight
        ])
    }

    private func setAdContainerHeight(_ height: CGFloat) {
        guard adContainerHeight.constant != height else { return }
        adContainerHeight.constant = height
        UIView.animate(withDuration: 0.2) { self.view.layoutIfNeeded() }
    }

    private func setUpWebView() {
        let controller = WKUserContentController()
        controller.add(self, name: Self.messageName)
        controller.addUserScript(WKUserScript(
            source: savedStateScript(),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))

        let config = WKWebViewConfiguration()
        config.userContentController = controller
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.suppressesIncrementalRendering = false

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.isOpaque = false
        webView.backgroundColor = Self.bgColor
        webView.scrollView.backgroundColor = Self.bgColor
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        if #available(iOS 16.4, *) {
            webView.isInspectable = AdsConfig.isDebugBuild
        }

        view.insertSubview(webView, belowSubview: adContainer)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: adContainer.topAnchor)
        ])
    }

    private func loadGame() {
        guard let indexURL = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") else {
            showConfigError("לא נמצאה תיקיית web בתוך האפליקציה. ודאו שהתיקייה web מופיעה ב-Build Phases, Copy Bundle Resources.")
            return
        }
        let webRoot = indexURL.deletingLastPathComponent()
        webView.loadFileURL(indexURL, allowingReadAccessTo: webRoot)
        didLoadPage = true
    }

    private func showConfigError(_ message: String) {
        let label = UILabel()
        label.translatesAutoresizingMaskIntoConstraints = false
        label.text = message
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = UIColor(red: 0.24, green: 0.26, blue: 0.29, alpha: 1)
        label.font = .systemFont(ofSize: 17, weight: .semibold)
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 28),
            label.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -28)
        ])
        webView?.isHidden = true
    }

    // MARK: - גיבוי התקדמות

    /// WKWebView עלול למחוק localStorage של כתובות file://, ולכן שומרים עותק
    /// ב-UserDefaults ומזריקים אותו לדף עוד לפני שהסקריפטים של המשחק רצים.
    private func savedStateScript() -> String {
        var saved: [String: String] = [:]
        for (key, value) in UserDefaults.standard.dictionaryRepresentation()
        where key.hasPrefix(Self.storagePrefix) {
            if let text = value as? String {
                saved[String(key.dropFirst(Self.storagePrefix.count))] = text
            }
        }
        let json = (try? JSONSerialization.data(withJSONObject: saved))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return "window.NAHESH_SAVED = \(json);"
    }

    private func storageSet(key: String, json: String) {
        UserDefaults.standard.set(json, forKey: Self.storagePrefix + key)
    }

    private func storageClear() {
        let defaults = UserDefaults.standard
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(Self.storagePrefix) {
            defaults.removeObject(forKey: key)
        }
    }

    // MARK: - קריאות אל ה-JavaScript

    private func evaluate(_ js: String) {
        guard didLoadPage else { return }
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func sendRewardResult(requestId: String, success: Bool) {
        let id = jsString(requestId)
        evaluate("window.NaheshAds && window.NaheshAds._resolve(\(id), \(success));")
    }

    private func sendAdState(rewardedReady: Bool, privacyOptions: Bool) {
        evaluate("window.NaheshAds && window.NaheshAds._setState("
            + "{rewardedReady: \(rewardedReady), privacyOptions: \(privacyOptions)});")
    }

    private func jsString(_ value: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [value]))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(data.dropFirst().dropLast())
    }

    @objc private func appWillResignActive() {
        evaluate("window.NaheshApp && window.NaheshApp.onPause();")
    }

    @objc private func appDidBecomeActive() {
        evaluate("window.NaheshApp && window.NaheshApp.onResume();")
    }

    // MARK: - פעולות נייטיביות

    private func vibrate(milliseconds: Int) {
        let generator: UIImpactFeedbackGenerator
        switch milliseconds {
        case ..<50: generator = UIImpactFeedbackGenerator(style: .light)
        case 50..<120: generator = UIImpactFeedbackGenerator(style: .medium)
        default: generator = UIImpactFeedbackGenerator(style: .heavy)
        }
        generator.prepare()
        generator.impactOccurred()
    }

    private func share(text: String) {
        let activity = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        activity.popoverPresentationController?.sourceView = view
        activity.popoverPresentationController?.sourceRect = CGRect(
            x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1
        )
        topPresentedViewController().present(activity, animated: true)
    }

    private func rateApp() {
        if let scene = view.window?.windowScene {
            AppStoreReview.request(in: scene)
        }
    }

    func topPresentedViewController() -> UIViewController {
        var top: UIViewController = self
        while let presented = top.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }
}

// MARK: - גשר ההודעות מה-JavaScript

extension GameViewController: WKScriptMessageHandler {

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.messageName,
              let body = message.body as? [String: Any],
              let method = body["method"] as? String else { return }
        let payload = (body["payload"] as? String) ?? ""

        switch method {
        case "showRewarded":
            guard let data = payload.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let id = json["id"] as? String else { return }
            ads.showRewarded(requestId: id)

        case "showInterstitial":
            ads.showInterstitial()

        case "setBannerVisible":
            ads.setBannerVisible(payload == "true")

        case "showPrivacyOptions":
            ads.showPrivacyOptions()

        case "vibrate":
            vibrate(milliseconds: Int(payload) ?? 50)

        case "share":
            share(text: payload)

        case "rateApp":
            rateApp()

        case "storageSet":
            guard let data = payload.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let key = json["k"] as? String,
                  let value = json["v"] as? String else { return }
            storageSet(key: key, json: value)

        case "storageClear":
            storageClear()

        default:
            break
        }
    }
}

// MARK: - ניווט

extension GameViewController: WKNavigationDelegate {

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        if url.isFileURL {
            decisionHandler(.allow)
            return
        }
        // קישורים חיצוניים נפתחים בדפדפן, לא בתוך המשחק
        decisionHandler(.cancel)
        UIApplication.shared.open(url)
    }
}

/// עטיפה דקה כדי להימנע מ-API שהוצא משימוש בגרסאות iOS שונות
@MainActor
enum AppStoreReview {
    static func request(in scene: UIWindowScene) {
        if #available(iOS 18.0, *) {
            AppStore.requestReview(in: scene)
        } else {
            SKStoreReviewController.requestReview(in: scene)
        }
    }
}

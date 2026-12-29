import Foundation
import UIKit
import UserNotifications
import UseSenseSDK
#if USESENSE_ADDRESS
import UseSenseAddress
#endif

/// The address bridge (Human at Address) between this package and the native
/// `UseSenseAddress` of the iOS SDK.
///
/// `UseSenseAddress` exists only in the native SDK release after the current
/// pin (expected iOS 4.15.0, HaA Phase 2; the real number follows the native
/// release). Until the wrapper release that raises the
/// pin (RELEASING.md, "Human at Address"), the real calls are compiled only
/// when the pod is installed with `USESENSE_ADDRESS=1` (which sets the Swift
/// condition `USESENSE_ADDRESS`) against a native SDK that has the module.
/// Otherwise every call reports that no address check runs here, so every
/// install still builds and the host's AppDelegate line stays valid.
///
/// Public and `@objc` so `RNUseSenseAddress` (the Objective-C entry point an
/// `AppDelegate.mm` calls) can reach it.
@objc(UseSenseAddressBridge)
public final class UseSenseAddressBridge: NSObject {

    /// True when the native address module is compiled in.
    @objc public static var isAvailable: Bool {
        #if USESENSE_ADDRESS
        return true
        #else
        return false
        #endif
    }

    /// `UseSenseAddress.configure(launchOptions:deepLinkScheme:apiBaseURL:accessWiFiInformation:)`.
    /// Must run in `application(_:didFinishLaunchingWithOptions:)`, on the main
    /// thread, before it returns.
    @objc public static func configure(launchOptions: [AnyHashable: Any]?,
                                       deepLinkScheme: String?,
                                       apiBaseURL: String?,
                                       accessWiFiInformation: Bool) {
        #if USESENSE_ADDRESS
        var options: [UIApplication.LaunchOptionsKey: Any]? = nil
        if let launchOptions {
            var mapped: [UIApplication.LaunchOptionsKey: Any] = [:]
            for (key, value) in launchOptions {
                if let k = key as? UIApplication.LaunchOptionsKey { mapped[k] = value }
                else if let s = key as? String { mapped[UIApplication.LaunchOptionsKey(rawValue: s)] = value }
            }
            options = mapped
        }
        let base = apiBaseURL.flatMap(URL.init(string:)) ?? defaultAPIBaseURL
        currentAPIBaseURL = base
        currentScheme = deepLinkScheme
        AddressCheck.configure(launchOptions: options,
                                  deepLinkScheme: deepLinkScheme,
                                  apiBaseURL: base,
                                  accessWiFiInformation: accessWiFiInformation)
        #else
        NSLog("[UseSenseAddress] react-native-usesense was installed without the address module (USESENSE_ADDRESS); configure does nothing")
        #endif
    }

    /// A tap on one of the module's notifications: opens the progress screen
    /// and returns true; false for anyone else's notification.
    @objc public static func handleNotificationResponse(_ response: UNNotificationResponse) -> Bool {
        #if USESENSE_ADDRESS
        guard AddressCheck.handle(notificationResponse: response) else { return false }
        DispatchQueue.main.async {
            if let presenter = topViewController() { AddressCheck.open(from: presenter) }
        }
        return true
        #else
        return false
        #endif
    }

    // MARK: - Used by UseSenseAddressModule

    static let defaultAPIBaseURL = URL(string: "https://api.usesense.ai")!

    /// The API the module talks to, as last set by `configure` or a
    /// `setLinkScheme` / `handleLink` that gave one. The native
    /// `configure(deepLinkScheme:apiBaseURL:)` always sets the API, so a call
    /// that gives none passes this one on instead of the default: a staging
    /// API set at launch is never reset to production.
    static var currentAPIBaseURL: URL = defaultAPIBaseURL

    /// The scheme as last set, so `handleLink` with a new API can re-apply it.
    static var currentScheme: String?

    /// The status as the JS bridge sends it; nil when no check runs here.
    static func status() -> [String: Any]? {
        #if USESENSE_ADDRESS
        guard let s = AddressCheck.status() else { return nil }
        return [
            "windowId": s.windowId as Any,
            "claimId": s.claimId as Any,
            "expiresAt": s.expiresAt.map { $0.timeIntervalSince1970 * 1000 } as Any,
            "route": s.route as Any,
            "health": s.health as Any,
            "collecting": s.isCollecting,
            "notWorkingReason": s.notWorkingReason as Any,
        ]
        #else
        return nil
        #endif
    }

    /// Presents the progress screen; `completion` runs when it closes. Returns
    /// false, and shows nothing, when no check runs here.
    static func open(from presenter: UIViewController, completion: @escaping () -> Void) -> Bool {
        #if USESENSE_ADDRESS
        guard AddressCheck.status() != nil else { return false }
        AddressCheck.open(from: presenter, completion: completion)
        return true
        #else
        return false
        #endif
    }

    /// Stops the check on the server and the phone. `completion` gets an
    /// error code and message, or nil on success.
    static func stop(completion: @escaping (_ code: String?, _ message: String?) -> Void) {
        #if USESENSE_ADDRESS
        guard AddressCheck.status() != nil else { completion(nil, nil); return }
        AddressCheck.stop { result in
            switch result {
            case .success: completion(nil, nil)
            case .failure(let e): completion(e.code.rawValue, e.message)
            }
        }
        #else
        completion(nil, nil)
        #endif
    }

    static func clear(completion: @escaping () -> Void) {
        #if USESENSE_ADDRESS
        AddressCheck.clear(completion: completion)
        #else
        completion()
        #endif
    }

    /// The Phase 1 `configure(deepLinkScheme:apiBaseURL:)`. `apiBaseURL` nil
    /// keeps the API already set.
    static func setLinkScheme(_ scheme: String, apiBaseURL: String?) -> Bool {
        #if USESENSE_ADDRESS
        let base = apiBaseURL.flatMap(URL.init(string:)) ?? currentAPIBaseURL
        currentAPIBaseURL = base
        currentScheme = scheme
        AddressCheck.configure(deepLinkScheme: scheme, apiBaseURL: base)
        return true
        #else
        return false
        #endif
    }

    /// `handle(url:)`, then the progress screen, as Android's `handle` does.
    /// A given `apiBaseURL` that differs from the current one is applied
    /// first (with the scheme already set); nil keeps the current one.
    static func handle(url: URL, apiBaseURL: String?, presenter: UIViewController?) -> Bool {
        #if USESENSE_ADDRESS
        if let base = apiBaseURL.flatMap(URL.init(string:)), base != currentAPIBaseURL, let scheme = currentScheme {
            currentAPIBaseURL = base
            AddressCheck.configure(deepLinkScheme: scheme, apiBaseURL: base)
        }
        guard AddressCheck.handle(url: url) else { return false }
        if let presenter { AddressCheck.open(from: presenter) }
        return true
        #else
        return false
        #endif
    }

    /// `awaiting_observation` for a run handed back after the address
    /// observation setup; nil otherwise or without the module.
    static func pendingReason(_ result: FlowRunResult) -> String? {
        #if USESENSE_ADDRESS
        return result.awaitingObservation ? "awaiting_observation" : nil
        #else
        return nil
        #endif
    }

    /// The top-most view controller to present from.
    static func topViewController() -> UIViewController? {
        var root: UIViewController?
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            if let window = windowScene.windows.first(where: { $0.isKeyWindow }) ?? windowScene.windows.first {
                root = window.rootViewController
                break
            }
        }
        if root == nil {
            root = UIApplication.shared.delegate?.window??.rootViewController
        }
        var current = root
        while let presented = current?.presentedViewController {
            current = presented
        }
        return current
    }
}

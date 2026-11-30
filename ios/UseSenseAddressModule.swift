import Foundation
import React
import UIKit

/// React Native bridge for the address module (Human at Address): `status`,
/// `isActive`, `open`, `stop`, `clear`, `setLinkScheme`, `handleLink` and
/// `handleNotification` (the names the Flutter wrapper uses). The constant `available` says whether the native
/// address module is compiled in (see `UseSenseAddressBridge`).
///
/// `configure` is not a JS method: it runs in the host's AppDelegate through
/// `RNUseSenseAddress`. Notification responses arrive there too (iOS hands
/// them to the `UNUserNotificationCenter` delegate, never to JS), so
/// `handleNotification` here always resolves false.
@objc(UseSenseAddressModule)
class UseSenseAddressModule: NSObject {

    @objc
    static func requiresMainQueueSetup() -> Bool { false }

    @objc
    func constantsToExport() -> [AnyHashable: Any]! {
        ["available": UseSenseAddressBridge.isAvailable]
    }

    @objc
    func status(_ resolve: @escaping RCTPromiseResolveBlock,
                rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(UseSenseAddressBridge.status() as Any)
    }

    @objc
    func isActive(_ resolve: @escaping RCTPromiseResolveBlock,
                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(UseSenseAddressBridge.status() != nil)
    }

    @objc
    func open(_ resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
        DispatchQueue.main.async {
            guard let presenter = UseSenseAddressBridge.topViewController() else {
                reject("no_activity", "No view controller to open the address check from", nil)
                return
            }
            let opened = UseSenseAddressBridge.open(from: presenter) {
                resolve(["opened": true, "status": UseSenseAddressBridge.status() as Any])
            }
            if !opened {
                resolve(["opened": false, "status": NSNull()])
            }
        }
    }

    @objc
    func stop(_ resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
        UseSenseAddressBridge.stop { code, message in
            if let code {
                reject(code, message ?? "Could not stop the address check", nil)
            } else {
                resolve(nil)
            }
        }
    }

    @objc
    func clear(_ resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {
        UseSenseAddressBridge.clear { resolve(nil) }
    }

    /// `apiBaseUrl` nil keeps the API already set (never resets it to production).
    @objc
    func setLinkScheme(_ scheme: String?,
                       apiBaseUrl: String?,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let scheme, !scheme.trimmingCharacters(in: .whitespaces).isEmpty else {
            resolve(false)
            return
        }
        let base = Self.given(apiBaseUrl)
        // Main queue: the bridge's current scheme and API are read there by handleLink.
        DispatchQueue.main.async {
            resolve(UseSenseAddressBridge.setLinkScheme(scheme, apiBaseURL: base))
        }
    }

    /// `apiBaseUrl` nil keeps the API already set (from `configure` or
    /// `setLinkScheme`); a given one is applied before the link is handled.
    @objc
    func handleLink(_ url: String?,
                    apiBaseUrl: String?,
                    resolver resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let url, let parsed = URL(string: url) else {
            resolve(false)
            return
        }
        let base = Self.given(apiBaseUrl)
        DispatchQueue.main.async {
            resolve(UseSenseAddressBridge.handle(url: parsed,
                                                 apiBaseURL: base,
                                                 presenter: UseSenseAddressBridge.topViewController()))
        }
    }

    /// The caller's API, or nil when none was given.
    private static func given(_ apiBaseUrl: String?) -> String? {
        guard let v = apiBaseUrl?.trimmingCharacters(in: .whitespaces), !v.isEmpty else { return nil }
        return v
    }

    @objc
    func handleNotification(_ resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(false)
    }
}

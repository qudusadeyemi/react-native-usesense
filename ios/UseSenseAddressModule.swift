import Foundation
import React
import UIKit

/// React Native bridge for the address module (Human at Address): `status`,
/// `isActive`, `open`, `stop`, `clear`, `setDeepLinkScheme`, `handleUrl` and
/// `handleNotification`. The constant `available` says whether the native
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

    @objc
    func setDeepLinkScheme(_ scheme: String?,
                           apiBaseUrl: String?,
                           resolver resolve: @escaping RCTPromiseResolveBlock,
                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let scheme, !scheme.trimmingCharacters(in: .whitespaces).isEmpty else {
            resolve(false)
            return
        }
        resolve(UseSenseAddressBridge.setDeepLinkScheme(scheme, apiBaseURL: apiBaseUrl))
    }

    /// `apiBaseUrl` is unused on iOS: the module talks to the API set at
    /// `configure` (or `setDeepLinkScheme`).
    @objc
    func handleUrl(_ url: String?,
                   apiBaseUrl: String?,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let url, let parsed = URL(string: url) else {
            resolve(false)
            return
        }
        DispatchQueue.main.async {
            resolve(UseSenseAddressBridge.handle(url: parsed, presenter: UseSenseAddressBridge.topViewController()))
        }
    }

    @objc
    func handleNotification(_ resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(false)
    }
}

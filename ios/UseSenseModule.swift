import Foundation
import React
import UseSenseSDK

/// React Native bridge for the UseSense iOS SDK.
///
/// Exposes the JS-callable methods (`initialize`, `startVerification`,
/// `startVerificationWithToken`, `startRemoteEnrollment`,
/// `startRemoteVerification`, `startV4Verification`,
/// `reset`, `isInitialized`, plus RCTEventEmitter `supportedEvents`/
/// `startObserving`/`stopObserving`) that mirror the native SDK's
/// public API without leaking any internal scoring data through the
/// bridge.
///
/// The result payload returned from `startVerification` is the
/// five-field redacted shape defined by the native SDK's
/// `RedactedDecisionObject`: `sessionId`, `sessionType`, `identityId`,
/// `decision` (`APPROVE` / `REJECT` / `MANUAL_REVIEW`), `timestamp`.
/// Pillar scores (channel trust, liveness, matchsense risk) are
/// intentionally NOT exposed — integrators must consume those via
/// the signed webhook delivered to their backend, never from the
/// client. Matches the behaviour of the native Android bridge at
/// `android/src/main/java/com/usesense/reactnative/UseSenseModule.kt`
/// and the Flutter plugin at `ios/Classes/UseSenseFlutterPlugin.swift`.
@objc(UseSenseModule)
class UseSenseModule: RCTEventEmitter {

    private var client: UseSense? {
        get { UseSenseBridgeState.client }
        set { UseSenseBridgeState.client = newValue }
    }
    private var eventUnsubscribe: (() -> Void)?
    private var hasListeners = false

    /// The live module, so `<UseSenseView />` sessions reach the same JS
    /// event stream (`UseSense.addListener`).
    static weak var current: UseSenseModule?

    override init() {
        super.init()
        UseSenseModule.current = self
    }

    // MARK: - RCTEventEmitter

    override func supportedEvents() -> [String]! {
        return ["UseSenseEvent"]
    }

    override func startObserving() {
        hasListeners = true
    }

    override func stopObserving() {
        hasListeners = false
    }

    @objc
    override static func requiresMainQueueSetup() -> Bool {
        return false
    }

    // MARK: - Module methods

    @objc
    func initialize(_ config: NSDictionary,
                    resolver resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        // Empty when the app only starts from client tokens: no key on the
        // device. startVerification then rejects with INVALID_CONFIG.
        let apiKey = ((config["apiKey"] as? String) ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let environment: Environment
        switch config["environment"] as? String {
        case "sandbox":
            environment = .sandbox
        case "production":
            environment = .production
        case "auto", nil:
            environment = .auto
        default:
            environment = .auto
        }

        var brandingConfig: BrandingConfig? = nil
        if let b = config["branding"] as? [String: Any] {
            // iOS BrandingConfig accepts logoUrl, primaryColor, buttonRadius,
            // fontFamily, appearance, copy. Android-only fields (displayName, redirectUrl) are
            // accepted by the JS API for cross-platform consistency but
            // ignored here since the iOS SDK doesn't support them.
            brandingConfig = BrandingConfig(
                logoUrl: b["logoUrl"] as? String,
                // Unset stays nil so the dashboard (Flow, then org) value applies:
                // code wins only for fields the app actually set.
                primaryColor: b["primaryColor"] as? String,
                buttonRadius: (b["buttonRadius"] as? NSNumber).map { CGFloat($0.doubleValue) },
                fontFamily: b["fontFamily"] as? String,
                // BRAND-v1: the full appearance / copy for every capture screen.
                // Forwarded raw (camelCase, as in the web contract) and decoded by
                // the SDK; a malformed map degrades to nil (inherit).
                appearance: (b["appearance"] as? [String: Any]).flatMap(FlowAppearance.decodeFromJSONObject),
                copy: (b["copy"] as? [String: Any]).flatMap(FlowCopy.decodeFromJSONObject)
            )
        }

        let apiEndpoint = (config["apiEndpoint"] as? String)
            ?? UseSenseConfig.defaultEndpoint

        // v4.2: Optional on-device antispoof classifier flag (defaults to false;
        // watchtower runs the classifier server-side when off).
        let antispoofOnDeviceEnabled = (config["antispoofOnDeviceEnabled"] as? Bool) ?? false
        // LiveSense v4 capture flow opt-in (zoom phase + frame phase tags).
        let liveSenseV4Enabled = (config["liveSenseV4Enabled"] as? Bool) ?? false
        let sdkOptions = SDKOptions(
            antispoofOnDeviceEnabled: antispoofOnDeviceEnabled,
            liveSenseV4Enabled: liveSenseV4Enabled
        )

        let sdkConfig = UseSenseConfig(
            apiEndpoint: apiEndpoint,
            apiKey: apiKey,
            environment: environment,
            branding: brandingConfig,
            options: sdkOptions
        )

        // Create (or replace) the client. If a previous client was
        // active, its event subscription is disposed before we
        // replace it so we don't accumulate stale listeners on
        // repeated initialize() calls.
        eventUnsubscribe?()
        eventUnsubscribe = nil

        let newClient = UseSense(config: sdkConfig)
        eventUnsubscribe = newClient.onEvent { [weak self] event in
            self?.emitEvent(event)
        }
        client = newClient
        UseSenseBridgeState.config = sdkConfig

        resolve(nil)
    }

    @objc
    func startVerification(_ request: NSDictionary,
                           resolver resolve: @escaping RCTPromiseResolveBlock,
                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let client = client else {
            reject("sdk_not_initialized",
                   "UseSense SDK is not initialized. Call initialize() first.",
                   nil)
            return
        }

        guard UseSenseBridgeState.hasApiKey else {
            reject("INVALID_CONFIG",
                   "No API key: pass apiKey to initialize(), or start from a client token with startVerificationWithToken()",
                   nil)
            return
        }

        let nativeRequest = Self.verificationRequest(from: request)
        DispatchQueue.main.async {
            self.present(session: client.startVerification(request: nativeRequest),
                         resolve: resolve, reject: reject)
        }
    }

    /// Server-side init: the app holds a single-use client token from the
    /// integrator's `POST /v1/sessions/create-token`, never an API key. Same
    /// capture, result and error mapping as `startVerification`.
    @objc
    func startVerificationWithToken(_ request: NSDictionary,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        let clientToken = ((request["clientToken"] as? String) ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clientToken.isEmpty else {
            reject("INVALID_CONFIG", "clientToken must not be blank", nil)
            return
        }
        let sessionType = Self.sessionType(from: request["sessionType"] as? String)
        DispatchQueue.main.async {
            let session = UseSenseBridgeState.tokenClient()
                .createSessionWithToken(clientToken: clientToken, sessionType: sessionType)
            self.present(session: session, resolve: resolve, reject: reject)
        }
    }

    // MARK: - Remote enrollment / verification by ID

    /// Hosted remote enrollment; resolves `{ decision }`.
    @objc
    func startRemoteEnrollment(_ remoteEnrollmentId: String,
                               resolver resolve: @escaping RCTPromiseResolveBlock,
                               rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let config = UseSenseBridgeState.config, client != nil else {
            reject("sdk_not_initialized", "UseSense SDK is not initialized. Call initialize() first.", nil)
            return
        }
        DispatchQueue.main.async {
            let vc = HostedEnrollmentViewController(
                enrollmentId: remoteEnrollmentId, config: config,
                onComplete: Self.remoteCompletion(resolve: resolve, reject: reject))
            self.presentFullScreen(vc, reject: reject)
        }
    }

    /// Hosted remote verification; resolves `{ decision }` (`DISPUTED` included).
    @objc
    func startRemoteVerification(_ remoteSessionId: String,
                                 resolver resolve: @escaping RCTPromiseResolveBlock,
                                 rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let config = UseSenseBridgeState.config, client != nil else {
            reject("sdk_not_initialized", "UseSense SDK is not initialized. Call initialize() first.", nil)
            return
        }
        DispatchQueue.main.async {
            let vc = HostedVerificationViewController(
                remoteSessionId: remoteSessionId, config: config,
                onComplete: Self.remoteCompletion(resolve: resolve, reject: reject))
            self.presentFullScreen(vc, reject: reject)
        }
    }

    // MARK: - Presentation

    /// Full-screen capture for a session; the controller dismisses itself
    /// and then reports.
    private func present(session: UseSenseSession,
                         resolve: @escaping RCTPromiseResolveBlock,
                         reject: @escaping RCTPromiseRejectBlock) {
        let vc = UseSenseViewController(session: session) { result in
            switch result {
            case .success(let decision):
                resolve(Self.redactedResultDict(decision))
            case .failure(let error):
                Self.reject(reject, with: error)
            }
        }
        presentFullScreen(vc, reject: reject)
    }

    private func presentFullScreen(_ vc: UIViewController, reject: @escaping RCTPromiseRejectBlock) {
        guard let rootVC = Self.topmostViewController() else {
            reject("no_view_controller",
                   "No view controller available to present the camera UI.",
                   nil)
            return
        }
        vc.modalPresentationStyle = .fullScreen
        rootVC.present(vc, animated: true)
    }

    private static func remoteCompletion(resolve: @escaping RCTPromiseResolveBlock,
                                         reject: @escaping RCTPromiseRejectBlock)
        -> (Result<String, UseSenseError>) -> Void {
        return { result in
            switch result {
            case .success(let decision): resolve(["decision": decision])
            case .failure(let error): Self.reject(reject, with: error)
            }
        }
    }

    static func reject(_ reject: RCTPromiseRejectBlock, with error: UseSenseError) {
        if error.code == .userCancelled {
            reject("session_cancelled", "User cancelled the verification session.", nil)
        } else {
            // userInfo reaches JS as `error.userInfo`; the JS layer reads
            // isRetryable and serverCode from it (as on Android).
            let nsError = NSError(domain: "UseSense", code: 0, userInfo: errorFields(error))
            reject(bridgeErrorCode(error.code), error.message, nsError)
        }
    }

    /// The error fields both platforms send to JS. For HTTP errors `details`
    /// is the server's own code (UseSenseError.fromHTTP, e.g. `token_expired`);
    /// other errors use it for free text (a decode failure), which is not sent.
    static func errorFields(_ error: UseSenseError) -> [String: Any] {
        var fields: [String: Any] = [
            "code": bridgeErrorCode(error.code),
            "message": error.message,
            "isRetryable": error.isRetryable,
        ]
        if let serverCode = error.details,
           serverCode.range(of: "^[a-z][a-z0-9_]*$", options: .regularExpression) != nil {
            fields["serverCode"] = serverCode
        }
        return fields
    }

    static func sessionType(from value: String?) -> SessionType {
        switch value {
        case "authentication": return .authentication
        case "liveness": return .liveness
        default: return .enrollment
        }
    }

    static func verificationRequest(from request: NSDictionary) -> VerificationRequest {
        // The native iOS `VerificationRequest` takes an `AnyCodableValue`
        // map for metadata. RN can only pass plain JSON so we coerce
        // every value to a string — matches what the Flutter plugin
        // does over the Pigeon channel.
        let rawMetadata = request["metadata"] as? [String: Any]
        let metadata: [String: AnyCodableValue]? = rawMetadata?.mapValues { value in
            if let s = value as? String { return .string(s) }
            if let b = value as? Bool { return .bool(b) }
            if let i = value as? Int { return .int(i) }
            if let d = value as? Double { return .double(d) }
            return .string(String(describing: value))
        }
        return VerificationRequest(
            sessionType: sessionType(from: request["sessionType"] as? String),
            externalUserId: request["externalUserId"] as? String,
            identityId: request["identityId"] as? String,
            metadata: metadata
        )
    }

    // MARK: - LiveSense v4 (R-1)

    /// Passthrough for the v4 zoom-motion capture. Resolves with the
    /// opaque verdict; sub-scores never cross the bridge.
    @objc
    func startV4Verification(_ request: NSDictionary,
                             resolver resolve: @escaping RCTPromiseResolveBlock,
                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let sessionIdStr = request["sessionId"] as? String,
              let sessionId = UUID(uuidString: sessionIdStr),
              let sessionToken = request["sessionToken"] as? String,
              let nonce = request["nonce"] as? String,
              let apiBaseStr = request["apiBaseUrl"] as? String,
              let apiBaseURL = URL(string: apiBaseStr) else {
            reject("INVALID_REQUEST", "sessionId, sessionToken, nonce, apiBaseUrl required", nil)
            return
        }
        let environment = request["environment"] as? String ?? "production"
        let displayName = request["displayName"] as? String
        let client = UseSense(config: UseSenseConfig(apiKey: "v4-bridge"))
        let config = LiveSenseV4Config(
            sessionId: sessionId,
            sessionToken: sessionToken,
            nonce: nonce,
            apiBaseURL: apiBaseURL,
            environment: environment,
            brandPrimaryColor: nil,
            displayName: displayName
        )

        let delegate = V4BridgeDelegate(resolve: resolve, reject: reject, emit: { [weak self] body in
            guard let self = self, self.hasListeners else { return }
            DispatchQueue.main.async { self.sendEvent(withName: "UseSenseEvent", body: body) }
        })
        let session = client.startV4Session(config: config, delegate: delegate)
        delegate.retain(session)
        do {
            try session.start()
        } catch {
            reject("V4_FAILED", error.localizedDescription, error)
        }
    }

    @objc
    func reset(_ resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {
        eventUnsubscribe?()
        eventUnsubscribe = nil
        client?.reset()
        client = nil
        UseSenseBridgeState.config = nil
        resolve(nil)
    }

    @objc
    func isInitialized(_ resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(client != nil)
    }

    // MARK: - Private helpers

    func emitEvent(_ event: UseSenseEvent) {
        guard hasListeners else { return }
        let eventTypeString = Self.eventTypeString(event.type)
        let body: [String: Any] = [
            "type": eventTypeString,
            "timestamp": Int64(event.timestamp.timeIntervalSince1970 * 1000),
            "data": event.data ?? [:]
        ]
        DispatchQueue.main.async { [weak self] in
            self?.sendEvent(withName: "UseSenseEvent", body: body)
        }
    }

    /// Maps the SDK's `RedactedDecisionObject` into the exact five-field
    /// dict the JS API exposes. Adding or returning anything beyond
    /// these five fields would leak internal scoring data through the
    /// bridge — do NOT add channel/liveness/matchsense scores here.
    static func redactedResultDict(_ decision: RedactedDecisionObject) -> [String: Any] {
        return [
            "sessionId": decision.sessionId,
            "sessionType": decision.sessionType as Any,
            "identityId": decision.identityId as Any,
            "decision": decision.decision,
            "timestamp": decision.timestamp,
            // Convenience booleans computed on the native side so the
            // JS consumer doesn't have to string-compare decision codes.
            "isApproved": decision.isApproved,
            "isRejected": decision.isRejected,
            "isPendingReview": decision.isPendingReview
        ]
    }

    static func bridgeErrorCode(_ code: UseSenseErrorCode) -> String {
        // Return the raw error code string (e.g. "NETWORK_ERROR"). JS
        // consumers can key off this via UseSenseError.code. Matches the
        // string-valued error codes the Flutter plugin emits.
        return code.rawValue
    }

    private static func eventTypeString(_ type: UseSenseEventType) -> String {
        // RN bridges typically emit UPPER_SNAKE_CASE event type strings.
        // Map the SDK's enum cases to the same canonical form the
        // Android bridge uses (event.type.name) so JS consumers can
        // switch on a single constant set regardless of platform.
        switch type {
        case .sessionCreated: return "SESSION_CREATED"
        case .permissionsRequested: return "PERMISSIONS_REQUESTED"
        case .permissionsGranted: return "PERMISSIONS_GRANTED"
        case .permissionsDenied: return "PERMISSIONS_DENIED"
        case .captureStarted: return "CAPTURE_STARTED"
        case .frameCaptured: return "FRAME_CAPTURED"
        case .captureCompleted: return "CAPTURE_COMPLETED"
        case .audioRecordStarted: return "AUDIO_RECORD_STARTED"
        case .audioRecordCompleted: return "AUDIO_RECORD_COMPLETED"
        case .challengeStarted: return "CHALLENGE_STARTED"
        case .challengeCompleted: return "CHALLENGE_COMPLETED"
        case .uploadStarted: return "UPLOAD_STARTED"
        case .uploadProgress: return "UPLOAD_PROGRESS"
        case .uploadCompleted: return "UPLOAD_COMPLETED"
        case .completeStarted: return "COMPLETE_STARTED"
        case .decisionReceived: return "DECISION_RECEIVED"
        case .imageQualityCheck: return "IMAGE_QUALITY_CHECK"
        case .error: return "ERROR"
        // UPLOAD_FAILED is matched by its raw value, so this builds against
        // native SDKs with and without the case (UPLOAD-v1).
        @unknown default:
            return type.rawValue == "upload_failed" ? "UPLOAD_FAILED" : "UNKNOWN"
        }
    }

    /// Walks the currently-presented view controller chain and returns
    /// the topmost one — which is the correct presenter for a new
    /// full-screen modal. `RCTPresentedViewController()` returns the
    /// currently-displayed VC which may itself be a modal, so we
    /// traverse to the leaf to avoid "already presenting" errors.
    private static func topmostViewController() -> UIViewController? {
        guard var top = UIApplication.shared.connectedScenes
            .compactMap({ ($0 as? UIWindowScene)?.keyWindow })
            .first?
            .rootViewController else {
            return RCTPresentedViewController()
        }
        while let presented = top.presentedViewController {
            top = presented
        }
        return top
    }
}

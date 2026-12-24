import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import type { FlowAppearance, FlowCopy } from './flows';
import { invalidConfig, validateClientToken, validateRequest } from './validation';
import { bridged, type UseSenseErrorCode } from './errors';
import { isUploadEventType, parseUploadInfo, type UseSenseUploadInfo } from './upload';

const LINKING_ERROR =
  `react-native-usesense: the native module could not be found.\n\n` +
  Platform.select({
    ios: `iOS: run \`cd ios && pod install\` and rebuild the app.`,
    android: `Android: rebuild the app after installing the package.`,
    default: '',
  }) +
  `\n\nIf you're using Expo, the plugin must be consumed through a development build; it does not support Expo Go because it wraps a native camera SDK.`;

const UseSenseModule = NativeModules.UseSenseModule;

if (!UseSenseModule) {
  throw new Error(LINKING_ERROR);
}

// ─── Types ───────────────────────────────────────────────────────────────

/**
 * Target environment for the UseSense API. `auto` asks the native SDK
 * to detect from the API key prefix (`sk_sandbox_*` → sandbox,
 * `sk_prod_*` → production).
 */
export type UseSenseEnvironment = 'sandbox' | 'production' | 'auto';

/**
 * Type of verification session. `liveness` checks that a real person is in
 * front of the camera and nothing else: no identity is created, no face is
 * enrolled and no 1:N duplicate search runs. It must not carry an
 * `identityId` (the server returns 400).
 */
export type SessionType = 'enrollment' | 'authentication' | 'liveness';

/**
 * Decision returned by the native SDK.
 *
 * These values come straight from the server's verdict and are
 * exposed to the integrator for UI feedback only. The definitive
 * verdict arrives at your backend via an HMAC-signed webhook; never
 * trust the client-side decision for access-control.
 */
export type Decision = 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW';

/**
 * Branding for the native capture screens (session mode).
 *
 * Precedence per field, highest first: these code values, then the dashboard
 * (Flow, then org), then the Sense defaults. An unset field stays unset, so
 * it never hides a dashboard value.
 *
 * - `appearance` / `copy` (from 2.7.0) style and word every capture screen:
 *   palette and `mode`, fonts, shape, logo, camera accents and the
 *   `copy.capture` strings. Per field, `appearance` beats the legacy fields
 *   below.
 * - `logoUrl`, `primaryColor`, `buttonRadius`, `fontFamily` are
 *   honoured on both iOS and Android.
 * - `displayName`, `redirectUrl` are Android-only fields. They're
 *   accepted on iOS for cross-platform API parity but ignored.
 */
export interface BrandingConfig {
  logoUrl?: string;
  primaryColor?: string;
  buttonRadius?: number;
  fontFamily?: string;
  displayName?: string;
  redirectUrl?: string;
  /** Full white-label appearance for every capture screen (BRAND-v1). */
  appearance?: FlowAppearance;
  /** Capture-screen copy, under `copy.capture` (BRAND-v1 section 5). */
  copy?: FlowCopy;
}

/**
 * Configuration for `UseSense.initialize`. Every field has a sensible
 * default.
 */
export interface UseSenseConfig {
  /**
   * API key from watchtower.usesense.ai. Needed for `startVerification`
   * and `<UseSenseView request={...} />`. Leave it out when the app only
   * starts from client tokens (`startVerificationWithToken`,
   * `<UseSenseView clientToken={...} />`), so no key ships on the device;
   * `initialize` then only sets the environment, endpoint, branding and
   * capture options.
   */
  apiKey?: string;
  /** Target environment. Defaults to `auto` (detected from key prefix). */
  environment?: UseSenseEnvironment;
  /**
   * Override the API endpoint. Defaults to `https://api.usesense.ai/v1`.
   * Only set this if you're pointing at a staging or self-hosted
   * proxy. Honoured on iOS and Android alike, with or without the
   * trailing `/v1` (both forms reach the same API).
   */
  apiEndpoint?: string;
  /** SDK-level branding overrides. */
  branding?: BrandingConfig;
  /**
   * Opt in to the on-device antispoof classifier (v4.2). When enabled the
   * native layer runs the bundled CelebA-Spoof model during capture and
   * attaches per-frame spoof probabilities to the uploaded metadata. When
   * disabled (default), the watchtower backend runs the classifier server-side.
   * See `docs/sdk-specs/antispoof-classifier-sdk-spec.md` in the watchtower
   * repo for the rollout plan and crosscheck policy.
   */
  antispoofOnDeviceEnabled?: boolean;

  /**
   * Opt the session into the LiveSense v4 capture flow. When true the native
   * layer:
   *   - sends `x-usesense-sdk-version: v4` on session creation
   *   - inserts a constitutive zoom-motion phase between baseline and the
   *     active challenge (additive, not a replacement)
   *   - tags every captured frame with its capture phase
   * The org must also have `livesense_v4_enabled` set in its features map
   * server-side.
   */
  liveSenseV4Enabled?: boolean;
}

/**
 * Request to start a verification session.
 */
export interface VerificationRequest {
  sessionType: SessionType;
  /** Your internal user identifier (optional, stored in session metadata). */
  externalUserId?: string;
  /**
   * Required for `authentication` sessions. The previously-enrolled
   * identity you're verifying against. Must not be set for `liveness`.
   */
  identityId?: string;
  /** Custom key-value pairs attached to the session. */
  metadata?: Record<string, string | number | boolean>;
}

/**
 * Request to start a verification from a client token
 * (`startVerificationWithToken`, `<UseSenseView clientToken />`).
 */
export interface TokenVerificationRequest {
  /**
   * The single-use `client_token` your server got from
   * `POST /v1/sessions/create-token`.
   */
  clientToken: string;
  /**
   * The session type your server passed to `create-token`. The exchange
   * response does not repeat it, and it picks the capture screens' copy.
   */
  sessionType: SessionType;
}

/**
 * Outcome of a hosted remote flow. `DISPUTED` is remote verification
 * only: the person disputed the action instead of verifying it.
 */
export type RemoteDecision = Decision | 'DISPUTED';

/** Result of `startRemoteEnrollment` / `startRemoteVerification`. */
export interface RemoteFlowResult {
  decision: RemoteDecision;
}

/**
 * Redacted decision object returned when a session completes.
 *
 * This is the ONLY shape the plugin exposes to React Native. Pillar
 * scores (channel trust, liveness, matchsense risk) are intentionally
 * not included — the native SDKs strip those fields before returning
 * across the bridge to prevent reverse-engineering of the server-side
 * scoring logic. If you need full scoring details, consume the signed
 * webhook delivered to your backend.
 */
export interface UseSenseResult {
  sessionId: string;
  sessionType: string | null;
  identityId: string | null;
  decision: Decision;
  timestamp: string;
  /** Convenience: `decision === 'APPROVE'`. */
  isApproved: boolean;
  /** Convenience: `decision === 'REJECT'`. */
  isRejected: boolean;
  /** Convenience: `decision === 'MANUAL_REVIEW'`. */
  isPendingReview: boolean;
}

/**
 * Error thrown when a verification session fails.
 *
 * Matches the native SDKs' error shape: machine-readable code,
 * human-readable message, retry hint.
 */
export interface UseSenseError {
  /**
   * Machine-readable error code, the same name on iOS and Android (see
   * `UseSenseErrorCode` and the README's error code table). The bridge maps
   * Android's numeric codes to these names; codes outside the list pass
   * through unchanged.
   */
  code: UseSenseErrorCode | string;
  /** Human-readable error message. */
  message: string;
  /** Whether the operation can be retried. */
  isRetryable?: boolean;
  /** The server's own error code (e.g. `token_not_found`), when it sent one. */
  serverCode?: string;
  /**
   * The platform's raw code before normalisation: Android's number (an HTTP
   * status or a client code such as `1002`), or the iOS name. Absent for
   * errors raised in JS before the bridge (`INVALID_CONFIG`).
   */
  nativeCode?: string;
}

/**
 * Lifecycle event types emitted by the native SDK during a
 * verification session.
 */
export type UseSenseEventType =
  | 'SESSION_CREATED'
  | 'PERMISSIONS_REQUESTED'
  | 'PERMISSIONS_GRANTED'
  | 'PERMISSIONS_DENIED'
  | 'CAPTURE_STARTED'
  | 'FRAME_CAPTURED'
  | 'CAPTURE_COMPLETED'
  | 'AUDIO_RECORD_STARTED'
  | 'AUDIO_RECORD_COMPLETED'
  | 'CHALLENGE_STARTED'
  | 'CHALLENGE_COMPLETED'
  | 'UPLOAD_STARTED'
  | 'UPLOAD_PROGRESS'
  | 'UPLOAD_COMPLETED'
  /** An upload item could not be sent; the run stays open (UPLOAD-v1). */
  | 'UPLOAD_FAILED'
  | 'COMPLETE_STARTED'
  | 'DECISION_RECEIVED'
  | 'IMAGE_QUALITY_CHECK'
  | 'ERROR'
  | 'UNKNOWN';

/** Single event emitted during a session. */
export interface UseSenseEvent {
  type: UseSenseEventType;
  /** Unix epoch milliseconds. */
  timestamp: number;
  /**
   * Event-specific payload; never contains scoring data. iOS sends strings;
   * Android keeps numbers and booleans (for example `bytes_sent`).
   */
  data?: Record<string, string>;
  /**
   * The per-item upload fields (`item_id`, `kind`, `bytes_sent`,
   * `bytes_total`, `percent`, `reason`, `retryable`), typed, on every
   * `UPLOAD_*` event. Empty (`{}`) when the native SDK predates UPLOAD-v1;
   * absent on other events.
   */
  upload?: UseSenseUploadInfo;
}

/** Handle returned by `UseSense.addListener`. */
export interface UseSenseSubscription {
  remove(): void;
}

// ─── Implementation ──────────────────────────────────────────────────────

const eventEmitter = new NativeEventEmitter(UseSenseModule);

/**
 * Adds the typed `upload` fields to an `UPLOAD_*` event. Never throws: an
 * event without per-item fields gets `upload: {}`.
 */
export function withUploadInfo(raw: UseSenseEvent): UseSenseEvent {
  if (!raw || !isUploadEventType(raw.type)) return raw;
  return { ...raw, upload: parseUploadInfo(raw.data) };
}

/**
 * The API base both native SDKs accept: no trailing slash, ending in `/v1`.
 * iOS joins paths onto it (`/sessions/...`); Android drops the `/v1` itself.
 * So `https://staging.api.usesense.ai` and `.../v1/` mean the same on both.
 */
export function normaliseApiEndpoint(endpoint: string | undefined): string | undefined {
  const trimmed = endpoint?.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

/**
 * UseSense React Native plugin.
 *
 * Human presence verification wrapping the native iOS and Android
 * UseSense SDKs. Every session runs inside a full-screen native
 * camera activity; the plugin is a thin bridge that forwards
 * initialization, verification requests, and lifecycle events to
 * the platform SDK and returns a redacted decision object.
 *
 * @example
 * ```ts
 * import { UseSense } from 'react-native-usesense';
 *
 * await UseSense.initialize({
 *   apiKey: 'sk_sandbox_...',
 *   environment: 'sandbox',
 * });
 *
 * const unsubscribe = UseSense.addListener((event) => {
 *   console.log(event.type, event.data);
 * });
 *
 * try {
 *   const result = await UseSense.startVerification({
 *     sessionType: 'enrollment',
 *   });
 *   console.log(result.decision); // 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW'
 * } finally {
 *   unsubscribe.remove();
 * }
 * ```
 */
export class UseSense {
  /**
   * Initialize the UseSense plugin. Must be called before any other
   * method. Calling again with a different API key or environment
   * replaces the previous configuration.
   *
   * The API key may be left out when the app only uses client tokens; a
   * later `startVerification` then rejects with `INVALID_CONFIG`.
   *
   * @throws {UseSenseError} If initialization fails on the native side.
   */
  static async initialize(config: UseSenseConfig): Promise<void> {
    return UseSenseModule.initialize({
      apiKey: config.apiKey?.trim() ?? '',
      environment: config.environment ?? 'auto',
      apiEndpoint: normaliseApiEndpoint(config.apiEndpoint),
      branding: config.branding,
      antispoofOnDeviceEnabled: config.antispoofOnDeviceEnabled ?? false,
      liveSenseV4Enabled: config.liveSenseV4Enabled ?? false,
    });
  }

  /**
   * Start a verification session. Presents a full-screen native
   * camera activity. The returned promise resolves when the session
   * completes or rejects with a `UseSenseError` (including the
   * `USER_CANCELLED` / `session_cancelled` cases when the user
   * dismisses the camera screen).
   */
  static async startVerification(
    request: VerificationRequest,
  ): Promise<UseSenseResult> {
    const invalid = validateRequest(request);
    if (invalid) throw invalid;
    return bridged(() => UseSenseModule.startVerification({
      sessionType: request.sessionType,
      externalUserId: request.externalUserId,
      identityId: request.identityId,
      metadata: request.metadata,
    }));
  }

  /**
   * Start a verification from a single-use client token, so no API key
   * is on the device (server-side init). Same full-screen capture,
   * branding, result and errors as `startVerification`.
   *
   * 1. Your server calls `POST /v1/sessions/create-token` with its secret
   *    key, the session type and anything else the session needs
   *    (identity_id, reference image, metadata).
   * 2. It hands the returned `client_token` to the app.
   * 3. The app calls this; the native SDK exchanges the token
   *    (`POST /v1/sessions/exchange-token`) and runs the capture.
   *
   * `initialize` is optional here (without it the SDK defaults apply);
   * when it was called, its environment, endpoint, branding and capture
   * options are used and its API key is not. The token is single-use, so
   * after a rejection start again with a new token. Exchange failures
   * reject with `serverCode` `token_not_found`, `token_expired` or
   * `token_already_used`.
   */
  static async startVerificationWithToken(
    request: TokenVerificationRequest,
  ): Promise<UseSenseResult> {
    const invalid = validateClientToken(request.clientToken);
    if (invalid) throw invalid;
    return bridged(() => UseSenseModule.startVerificationWithToken({
      clientToken: request.clientToken.trim(),
      sessionType: request.sessionType,
    }));
  }

  /**
   * Run a hosted remote enrollment from its ID (the `enr_...` in a
   * remote enrollment link created on your server or in the dashboard).
   * The native SDK loads the enrollment, shows its introduction, runs the
   * capture and its result screen. Resolves with the decision when the
   * person leaves the result screen. Needs `initialize`.
   */
  static async startRemoteEnrollment(
    remoteEnrollmentId: string,
  ): Promise<RemoteFlowResult> {
    if (!remoteEnrollmentId?.trim()) {
      throw invalidConfig('remoteEnrollmentId must not be blank');
    }
    return bridged(() => UseSenseModule.startRemoteEnrollment(remoteEnrollmentId.trim()));
  }

  /**
   * Run a hosted remote verification from its ID (a remote session link
   * created on your server). The native SDK shows the action to approve,
   * runs the capture and its result screen. Resolves with the decision,
   * or `DISPUTED` when the person disputes the action instead of
   * verifying it. Needs `initialize`.
   */
  static async startRemoteVerification(
    remoteSessionId: string,
  ): Promise<RemoteFlowResult> {
    if (!remoteSessionId?.trim()) {
      throw invalidConfig('remoteSessionId must not be blank');
    }
    return bridged(() => UseSenseModule.startRemoteVerification(remoteSessionId.trim()));
  }

  /**
   * Subscribe to real-time lifecycle events emitted by the native
   * SDK during a verification session. Call this **before**
   * `startVerification` so the subscription captures the earliest
   * events (`SESSION_CREATED`, `PERMISSIONS_REQUESTED`).
   *
   * Returns a subscription handle; call `.remove()` to stop
   * receiving events.
   */
  static addListener(
    callback: (event: UseSenseEvent) => void,
  ): UseSenseSubscription {
    const subscription = eventEmitter.addListener(
      'UseSenseEvent',
      (raw: UseSenseEvent) => {
        callback(withUploadInfo(raw));
      },
    );
    return {
      remove: () => subscription.remove(),
    };
  }

  /**
   * Clear all event listeners and release native resources. Does not
   * need to be called explicitly during normal usage; the plugin
   * cleans up on process teardown. Useful when you want to re-
   * initialize against a different API key or during test teardown.
   */
  static async reset(): Promise<void> {
    return UseSenseModule.reset();
  }

  /**
   * Whether the native plugin has an active `UseSense` client. Set
   * to `true` after a successful `initialize` and `false` after
   * `reset`. Useful for feature-flagging UI that should only show
   * when the SDK is ready.
   */
  static async isInitialized(): Promise<boolean> {
    return UseSenseModule.isInitialized();
  }

  // ─── LiveSense v4 ─────────────────────────────────────────────────────
  // Phase 1 ticket R-1.
  //
  // v4 runs the perspective-distortion zoom-motion capture. Passthrough
  // to the native SDK's startV4Session (iOS) / startV4Verification
  // (Android). The returned promise resolves with the opaque verdict;
  // sub-scores and pillar verdicts are never exposed.

  /**
   * Start a LiveSense v4 session.
   *
   * The session must already have been created on your backend and the
   * session_token + nonce forwarded to the client. The native SDK drives
   * the camera, signs the frame hash chain with the platform-attested
   * key, uploads, and returns the opaque verdict.
   */
  static async startV4Verification(
    request: V4VerificationRequest,
  ): Promise<V4Verdict> {
    return UseSenseModule.startV4Verification({
      sessionId: request.sessionId,
      sessionToken: request.sessionToken,
      nonce: request.nonce,
      apiBaseUrl: request.apiBaseUrl,
      environment: request.environment ?? 'production',
      displayName: request.displayName,
      brandPrimaryColor: request.brandPrimaryColor,
    });
  }
}

// ─── LiveSense v4 types (R-1) ─────────────────────────────────────────────

export interface V4VerificationRequest {
  sessionId: string;
  sessionToken: string;
  nonce: string;
  apiBaseUrl: string;
  environment?: UseSenseEnvironment;
  displayName?: string;
  brandPrimaryColor?: string;
}

export type V4Decision = 'pass' | 'fail' | 'review';
export type V4Confidence = 'high' | 'medium' | 'low';
export type V4AssuranceLevel = 'mobile_hardware' | 'web_attested' | 'web_unattested';
export type V4CaptureChannel = 'ios' | 'android' | 'rn' | 'flutter' | 'web';

/**
 * Opaque verdict from POST /v1/sessions/:id/result. Matches the server
 * contract exactly; no sub-scores leak through.
 */
export interface V4Verdict {
  session_id: string;
  verdict: V4Decision;
  confidence: V4Confidence;
  assurance_level_achieved: V4AssuranceLevel;
  capture_channel: V4CaptureChannel;
  match_sense_embedding_id: string | null;
  timestamp: string;
}

export default UseSense;

// One error code set on both platforms.
export { normaliseError, type UseSenseErrorCode } from './errors';

// Embedded capture: the same session, drawn inside your own screen.
export {
  UseSenseView,
  type UseSenseViewProps,
  type UseSenseViewErrorEvent,
} from './UseSenseView';

// Headless silent device check for Your KYC: runs next to your own KYC
// provider's SDK with no UI, no camera and no permission prompt.
export {
  deviceCheck,
  normaliseDeviceCheckCode,
  type DeviceCheck,
  type DeviceCheckError,
  type DeviceCheckErrorCode,
  type DeviceCheckOptions,
  type DeviceCheckPhase,
  type DeviceCheckResult,
} from './deviceCheck';

// Slice 5d: Flows. A parallel surface to Sessions — host apps choose one
// per call. See guides/flows/sessions-vs-flows in the API docs.
export {
  UseSenseFlows,
  FlowError,
  type FlowErrorCode,
  type FlowOutcome,
  type FlowPendingReason,
  type FlowRunResult,
  type FlowRunState,
  type RunFlowOptions,
  // White-label contract (Phase 1 appearance + Phase 2 copy). Forwarded to the
  // native runner via the bridge.
  type FlowAppearance,
  type FlowCopy,
  type AppearanceColors,
  type AppearanceTypography,
  type AppearanceShape,
  type AppearanceIcons,
  type AppearanceLoader,
  type AppearanceCapture,
  type CaptureCopy,
  type UploadCopy,
} from './flows';

// Per-item upload events (UPLOAD-v1).
export {
  parseUploadInfo,
  isUploadEventType,
  type UploadItemKind,
  type UseSenseUploadInfo,
} from './upload';

// Human at Address: the address check a Flow's observation step sets up.
// `configure` runs in native host code (see README); the rest is here.
export {
  UseSenseAddress,
  AddressError,
  isAddressLink,
  normaliseAddressScheme,
  type AddressErrorCode,
  type AddressHealth,
  type AddressLinkOptions,
  type AddressLinkSubscription,
  type AddressNextAction,
  type AddressObservationStatus,
  type AddressOpenResult,
  type AddressRoute,
} from './address';

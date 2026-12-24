/**
 * React Native wrapper for the UseSense Flows runner.
 *
 * Coexists with the existing Sessions API (`UseSense.startSession`, etc.);
 * this is a parallel surface, not a replacement. See `guides/flows/sessions-vs-flows`
 * in the API docs for when to use which.
 *
 * Usage:
 *
 *   import { UseSenseFlows, FlowError } from 'react-native-usesense';
 *
 *   try {
 *     const result = await UseSenseFlows.runFlow({ flowRunId, sdkToken });
 *     console.log(result.outcome); // 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW' | null
 *   } catch (e) {
 *     if (e instanceof FlowError) {
 *       // e.code: 'token_expired' | 'token_invalid' | ...
 *     }
 *   }
 */

import { NativeModules, Platform } from 'react-native';

const LINKING_ERROR =
  `react-native-usesense (flows): the native module could not be found.\n\n` +
  Platform.select({
    ios: `iOS: run \`cd ios && pod install\` and rebuild the app.`,
    android: `Android: rebuild the app after installing the package.`,
    default: '',
  });

// Lazy lookup so this module doesn't throw at import time on platforms that
// haven't been re-linked yet. The Sessions module mirrors this pattern.
function nativeModule() {
  const m = NativeModules.UseSenseFlowsModule;
  if (!m) throw new Error(LINKING_ERROR);
  return m as {
    runFlow: (
      flowRunId: string,
      sdkToken: string,
      apiBaseUrl: string | null,
      appearance: FlowAppearance | null,
      copy: FlowCopy | null,
    ) => Promise<NativeFlowRunResult>;
  };
}

/**
 * Server-driven flow run state. Host apps see only the terminal ones via
 * `FlowRunResult`; intermediate states drive the runner internally.
 */
export type FlowRunState =
  | 'pending'
  | 'in_progress'
  | 'stalled'
  | 'awaiting_review'
  | 'completed'
  | 'errored'
  | 'abandoned'
  | 'cancelled';

/** Terminal outcome of a flow run. */
export type FlowOutcome = 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW';

/**
 * Uniform error taxonomy across every SDK. See `guides/flows/errors` in the
 * API docs for per-code recovery patterns.
 */
export type FlowErrorCode =
  | 'token_expired'
  | 'token_invalid'
  | 'network_unavailable'
  | 'permission_denied'
  | 'provider_unavailable'
  | 'cancelled'
  | 'unsupported_action'
  /** Server form validation failed. The native runner handles this inline
   *  (per-field highlights) and never reports terminal — but if a host app
   *  drives advance() outside the runner, the 422 surfaces with this code. */
  | 'invalid_input'
  | 'unknown';

const FLOW_ERROR_CODES: readonly FlowErrorCode[] = [
  'token_expired',
  'token_invalid',
  'network_unavailable',
  'permission_denied',
  'provider_unavailable',
  'cancelled',
  'unsupported_action',
  'invalid_input',
  'unknown',
] as const;

function normaliseCode(code: unknown): FlowErrorCode {
  return typeof code === 'string' && (FLOW_ERROR_CODES as readonly string[]).includes(code)
    ? (code as FlowErrorCode)
    : 'unknown';
}

/**
 * Why a run handed back in state `pending` is waiting.
 * `awaiting_observation`: the person set up an address check (Human at
 * Address observation step); the phone now confirms the address over a few
 * nights, or the person checks in, and the decision arrives later by
 * webhook. `UseSenseAddress.status()` and `open()` show its progress.
 */
export type FlowPendingReason = 'awaiting_observation';

/** Result returned to the host app's `runFlow` promise on terminal state. */
export interface FlowRunResult {
  flowRunId: string;
  state: FlowRunState;
  outcome: FlowOutcome | null;
  /**
   * Set when `state` is `pending`: why the run is waiting (Android
   * `FlowRunResult.pendingReason`, iOS `FlowRunResult.awaitingObservation`).
   * Null otherwise. One of `FlowPendingReason`; a reason a newer native SDK
   * adds passes through as is.
   */
  pendingReason: FlowPendingReason | string | null;
}

interface NativeFlowRunResult {
  flowRunId: string;
  state: FlowRunState;
  outcome: FlowOutcome | null;
  pendingReason?: string | null;
}

/** Map the native result onto `FlowRunResult`. */
export function mapFlowRunResult(native: NativeFlowRunResult): FlowRunResult {
  const reason =
    native.state === 'pending' && typeof native.pendingReason === 'string' && native.pendingReason.length > 0
      ? native.pendingReason
      : null;
  return {
    flowRunId: native.flowRunId,
    state: native.state,
    outcome: native.outcome ?? null,
    pendingReason: reason,
  };
}

/**
 * Typed error thrown by `runFlow` when the native runner reports a failure.
 * Mirrors the web / iOS / Android / Flutter SDKs so host apps catch one
 * taxonomy regardless of platform.
 */
export class FlowError extends Error {
  readonly code: FlowErrorCode;
  constructor(code: FlowErrorCode, message: string) {
    super(message);
    this.name = 'FlowError';
    this.code = code;
  }
}

// ─── White-label contract (mirrors the web SDK) ───────────────────────────
//
// FlowAppearance + FlowCopy are the shared customization schemas (Phase 1 +
// Phase 2 of the white-label initiative). They mirror the web SDK contract
// (packages/sdk/src/flows/theme.ts + copy.ts) one-to-one with camelCase keys.
// The RN bridge forwards the raw object across to the native iOS/Android
// runner, which decodes it (FlowAppearance/FlowCopy.decodeFromJSONObject).
// Everything is optional; an omitted key falls back to the hosted-page tokens.

/** A palette layer. `dark` overrides apply only in dark mode. */
export interface AppearanceColors {
  primary?: string;
  primaryForeground?: string;
  background?: string;
  surface?: string;
  foreground?: string;
  muted?: string;
  border?: string;
  success?: string;
  error?: string;
  warning?: string;
  /** Overrides applied on top of the dark base (e.g. a darker background). */
  dark?: Omit<AppearanceColors, 'dark'>;
}

export interface AppearanceTypography {
  /** Body font-family name (e.g. "DM Sans"). */
  fontFamily?: string;
  /** Heading/display font-family; defaults to fontFamily when omitted. */
  displayFamily?: string;
  /** A stylesheet URL or @font-face block to load custom fonts (web only;
   *  ignored by the native runners, which load fonts from app resources). */
  fontCss?: string;
}

export interface AppearanceShape {
  /** Base corner radius (cards, inputs). */
  radius?: number;
  /** Button corner radius; defaults to radius. */
  buttonRadius?: number;
  buttonStyle?: 'filled' | 'outline';
}

/** Custom illustration/icon overrides (image URLs replacing built-in glyphs). */
export interface AppearanceIcons {
  /** Success result screen. */ success?: string;
  /** Under-review result screen. */ review?: string;
  /** Not-verified result screen. */ notVerified?: string;
  /** Any other named slot by URL. */
  [slot: string]: string | undefined;
}

/** Loading animation: a built-in preset or a custom asset. */
export interface AppearanceLoader {
  /** Built-in preset. Default 'spinner'. */
  style?: 'spinner' | 'dots' | 'bar';
  /** Custom loader asset URL; overrides style. */
  imageUrl?: string;
}

/**
 * Camera-surface accents (BRAND-v1 section 4.2). The camera is always dark, so
 * each accent must reach 3:1 on `#333333`; the native SDK lightens or replaces
 * a colour that does not.
 */
export interface AppearanceCapture {
  /** Align oval "ready" stroke, scan ring, contour lines, upload bar. Falls back to `colors.primary`. */
  ring?: string;
  /** Extra-check ring while it runs and the extra-check sheet icon. Default `#A878FC`. */
  challenge?: string;
  /** Failing oval, paused ring, Follow Dot dot and trail. Falls back to `colors.warning`. */
  warning?: string;
  /** @deprecated Retired in BRAND-v1: accepted and ignored. */
  contourStart?: string;
  /** @deprecated Retired in BRAND-v1: accepted and ignored. */
  contourEnd?: string;
}

/**
 * White-label appearance. Used by every capture screen (session mode, through
 * `BrandingConfig.appearance`) and by the Flow runner (`runFlow`). Merged over
 * the operator's dashboard branding by the native SDK; code wins per field.
 * Mirrors `FlowAppearance` in the web SDK.
 */
export interface FlowAppearance {
  colors?: AppearanceColors;
  typography?: AppearanceTypography;
  shape?: AppearanceShape;
  logo?: { url?: string; placement?: 'header' | 'center' | 'none'; height?: number };
  background?: { color?: string; imageUrl?: string };
  /** Custom illustrations for result screens / icon slots. */
  icons?: AppearanceIcons;
  /** Loading-animation preset or custom asset. */
  loader?: AppearanceLoader;
  /**
   * Force a palette or follow the OS. Unset: capture page screens stay dark
   * and Flow runner screens keep their default.
   */
  mode?: 'light' | 'dark' | 'auto';
  /** Camera-surface accents (scan ring, extra-check ring, warning). */
  capture?: AppearanceCapture;
}

/** A group of capture strings: known keys plus platform-specific extras. */
type CaptureCopyGroup<K extends string> = { [P in K]?: string } & {
  [key: string]: string | string[] | undefined;
};

/**
 * Capture-screen strings (BRAND-v1 section 5, `copy.capture`). Every key is
 * optional; a missing or blank value keeps the SDK's shipped English string.
 * Placeholders: `{app}` = the display name (else the host app's name) and
 * `{side}` = the bare direction word (`left`, `right`, `up`, `down`). Keys
 * one platform adds (see the native SDK changelogs) are accepted too.
 */
export interface CaptureCopy {
  primer?: CaptureCopyGroup<
    | 'selfieTitle' | 'selfieBody' | 'start' | 'cancel'
    | 'twoStepsTitle' | 'twoStepsBody'
  > & { selfieTips?: string[]; twoStepsTips?: string[] };
  guidance?: CaptureCopyGroup<
    | 'ready' | 'centre' | 'closer' | 'back' | 'straight' | 'dark' | 'darkHint'
    | 'bright' | 'brightHint' | 'blur' | 'eyes' | 'onePerson' | 'showFace'
    | 'covered' | 'holdStill' | 'shutterHint'
  >;
  extraCheck?: CaptureCopyGroup<
    | 'sheetTitle' | 'sheetBody' | 'continue' | 'headTurn' | 'headTurnNext'
    | 'followDot' | 'speakDigits' | 'lookCentre' | 'tryNext' | 'again'
    | 'pausedTurnSide' | 'pausedLookCentre' | 'done'
  >;
  upload?: CaptureCopyGroup<'title' | 'caption' | 'failedTitle' | 'failedBody' | 'retry'>;
  result?: CaptureCopyGroup<
    | 'approvedTitle' | 'approvedBody' | 'reviewTitle' | 'reviewBody'
    | 'rejectedTitle' | 'rejectedBody' | 'retryTitle' | 'retryBody'
    | 'done' | 'tryAgain' | 'notNow'
  > & { retryTips?: string[] };
  errors?: CaptureCopyGroup<
    | 'cameraDeniedTitle' | 'cameraDeniedBody' | 'openSettings'
    | 'cameraStoppedTitle' | 'cameraStoppedBody' | 'micTitle' | 'micBody'
    | 'useHeadMovement' | 'offlineTitle' | 'offlineBody' | 'expiredTitle'
    | 'expiredBody' | 'startAgain' | 'errorTitle' | 'errorBody'
  >;
  leave?: CaptureCopyGroup<'title' | 'body' | 'leave' | 'keepGoing'>;
}

/**
 * Upload progress copy (UPLOAD-v1, `copy.upload`): the words on the thumbnail
 * tray, the inline upload card and the face scan upload sheet. Separate from
 * the face-capture `capture.upload` group, which keeps its own keys.
 *
 * Placeholders the native SDK fills: `{item}` (one of `itemPhoto`,
 * `itemDocument`, `itemScan`), `{sent}` and `{total}` (sizes), `{n}`
 * (photo number), `{added}`, `{sending}` and `{waiting}` (counts). A
 * missing or blank key keeps the shipped English string.
 */
export interface UploadCopy {
  /** Default: "Getting your photo ready". */
  preparing?: string;
  /** Default: "Sending your {item}". */
  sending?: string;
  /** Default: "{sent} of {total}". */
  sendingSize?: string;
  /** Default: "Checking it can be read". */
  checking?: string;
  /** Default: "Checking your photo". */
  checkingPhoto?: string;
  /** Default: "Usually under 10 seconds". */
  checkingHint?: string;
  /** Default: "This can take up to 20 seconds". */
  checkingHintLong?: string;
  /** Default: "Photo {n} added". */
  added?: string;
  /** Default: "Document received". */
  documentAdded?: string;
  /** Default: "This is taking longer than usual". */
  slow?: string;
  /** Default: "Still sending. Keep waiting, or try again on a better connection.". */
  verySlow?: string;
  /** Default: "Keep waiting". */
  keepWaiting?: string;
  /** Default: "You're offline. Your photos are saved and will send when you're back online.". */
  offline?: string;
  /** Default: "Couldn't send this {item}. Your {item} is saved.". */
  failed?: string;
  /** Default: "Try again". */
  retry?: string;
  /** Default: "Retake photo {n}". */
  retake?: string;
  /** Default: "Cancel". */
  cancel?: string;
  /** Default: "Finishing your uploads". */
  waiting?: string;
  /** Default: "{added} added · {sending} sending · {waiting} waiting". */
  summary?: string;
  /** Default: "photo". */
  itemPhoto?: string;
  /** Default: "document". */
  itemDocument?: string;
  /** Default: "scan". */
  itemScan?: string;
}

/**
 * White-label copy overrides. Used by every capture screen (session mode,
 * through `BrandingConfig.copy`) and by the Flow runner (`runFlow`). An
 * omitted key keeps the dashboard copy, then the built-in copy. Mirrors
 * `FlowCopy` in the web SDK.
 */
export interface FlowCopy {
  /** Optional welcome/intro shown before the first step (when set). */
  welcome?: { title?: string; body?: string };
  /** Shared button labels. */
  buttons?: {
    continue?: string;
    cancel?: string;
    tryAgain?: string;
    retake?: string;
    useThisPhoto?: string;
    uploadInstead?: string;
    scan?: string;
    upload?: string;
    submitting?: string;
  };
  /** Titles shown under the loader for each transient state. */
  loading?: { default?: string; verifying?: string; submittingDocument?: string; checkingQuality?: string };
  /** Face capture primer. */
  face?: { title?: string; body?: string; start?: string };
  /** Document capture surfaces. */
  document?: {
    selectTitle?: string; selectBody?: string;
    primerTitle?: string; primerBody?: string;
    uploadTitle?: string; uploadBody?: string;
    scanTitle?: string; scanBody?: string;
    confirmTitle?: string; confirmBody?: string;
  };
  /** Form + ID-number surfaces. */
  form?: { title?: string };
  idNumber?: { title?: string; body?: string };
  /** Terminal result screens. */
  result?: {
    successTitle?: string; successBody?: string;
    reviewTitle?: string; reviewBody?: string;
    notVerifiedTitle?: string; notVerifiedBody?: string;
    cancelledTitle?: string;
  };
  /** Error copy (provider failure vs unreadable capture vs generic). */
  errors?: { generic?: string; providerUnavailable?: string; documentUnreadable?: string };
  /** Privacy / consent disclosures shown to the subject. */
  privacy?: { disclosure?: string; consentTitle?: string; consentBody?: string };
  /** Free-form help text / tooltips keyed by an SDK-defined slot id. */
  help?: Record<string, string>;
  /** Capture-screen strings (BRAND-v1 section 5). */
  capture?: CaptureCopy;
  /** Upload progress strings (UPLOAD-v1, `copy.upload`). */
  upload?: UploadCopy;
}

/** Options for `UseSenseFlows.runFlow`. */
export interface RunFlowOptions {
  flowRunId: string;
  sdkToken: string;
  /** Defaults to `https://api.usesense.ai`. */
  apiBaseUrl?: string;
  /**
   * SDK-init white-label appearance. Forwarded to the native runner, which
   * decodes it and merges it over the operator's server-delivered branding
   * (SDK-init takes precedence). Omit to use the hosted-page tokens.
   */
  appearance?: FlowAppearance;
  /**
   * SDK-init white-label copy. Forwarded to the native runner, which decodes
   * it and merges it over the operator's server-delivered copy (SDK-init takes
   * precedence). Omit to keep the built-in subject-facing strings.
   */
  copy?: FlowCopy;
}

/**
 * Public entry point for the Flows runner. Sessions APIs are untouched;
 * this is a parallel namespace.
 */
export const UseSenseFlows = {
  /**
   * Run an operator-authored Flow inside the host app. Resolves with a
   * [FlowRunResult] when the run reaches a terminal state (completed,
   * cancelled, errored, abandoned), is held for review (awaiting_review), or
   * waits for an address check (pending, `pendingReason`
   * `awaiting_observation`). Rejects with a [FlowError] on transport
   * / token / unsupported-action faults.
   */
  async runFlow(options: RunFlowOptions): Promise<FlowRunResult> {
    try {
      const native = await nativeModule().runFlow(
        options.flowRunId,
        options.sdkToken,
        options.apiBaseUrl ?? null,
        options.appearance ?? null,
        options.copy ?? null,
      );
      return mapFlowRunResult(native);
    } catch (e) {
      // RN bridge errors are surfaced as `Error` with `.code` and `.message`
      // properties when the native side calls `reject(code, message, null)`.
      const code = normaliseCode((e as { code?: string }).code);
      const message = (e as { message?: string }).message ?? 'Flow failed';
      throw new FlowError(code, message);
    }
  },
};

/**
 * Human at Address: the address module of the native SDKs (Android
 * `com.usesense.sdk.address.UseSenseAddress`, iOS `UseSenseAddress`).
 *
 * A Flow with an address observation step sets the check up and returns
 * `state: 'pending'` with `pendingReason: 'awaiting_observation'`. The phone
 * then confirms the address over a few nights (or the person checks in), and
 * the decision reaches your server by webhook. This module lets the app show
 * that check's progress, stop it, and handle the reminder links.
 *
 * `configure` is NOT here on purpose: it must run in native host code at
 * launch (Android `Application.onCreate`, iOS
 * `application(_:didFinishLaunchingWithOptions:)`), before the JS runtime
 * exists, so the module can resume after a cold start or a background
 * relaunch. See README, "Address checks (Human at Address)".
 *
 * ```ts
 * import { UseSenseAddress } from 'react-native-usesense';
 *
 * const status = await UseSenseAddress.status(); // null when no check runs here
 * if (status) await UseSenseAddress.open();     // the progress screen
 * ```
 *
 * Every call is safe on a build without the address module (a native SDK
 * older than the one that ships it): it never throws, `isAvailable()`
 * resolves false, `status()` null, `open()` `{ opened: false }` and the link
 * calls false. Method names match the Flutter wrapper (`setLinkScheme`,
 * `handleLink`).
 */

import { Linking, NativeModules, Platform } from 'react-native';
import type { FlowErrorCode } from './flows';

/** The route the server chose for the check. */
export type AddressRoute = 'passive' | 'check_in';

/** The server's last word on the check's health. */
export type AddressHealth = 'working' | 'degraded' | 'not_working';

/** What the progress screen last read as the person's next step (Android). */
export type AddressNextAction = 'check_in' | 'door_capture' | 'none';

/**
 * The address check this phone follows, read on the device with no network
 * call. A field one platform does not report is null. The string fields
 * carry the values in `AddressRoute`, `AddressHealth` and
 * `AddressNextAction`; a value a newer native SDK adds passes through.
 */
export interface AddressObservationStatus {
  /** The observation window. */
  windowId: string | null;
  /** `passive` (background observation) or `check_in`; null when not known. */
  route: AddressRoute | string | null;
  /** True while the phone collects in the background. */
  collecting: boolean;
  /** `working`, `degraded` or `not_working`, as the server last said. */
  health: AddressHealth | string | null;
  /** Android only: units the server has confirmed. */
  unitsConfirmed: number | null;
  /** Android only: units the check needs. */
  unitsNeeded: number | null;
  /** Android only: `check_in`, `door_capture` or `none`. */
  nextAction: AddressNextAction | string | null;
  /** Android only: when the window ends, epoch milliseconds. */
  endsAt: number | null;
  /** Android only: readings waiting to be uploaded. */
  queuedBursts: number | null;
  /** iOS only: the address claim. */
  claimId: string | null;
  /** iOS only: when the address token expires, epoch milliseconds. */
  expiresAt: number | null;
  /** iOS only: why the background check cannot work on this phone, in the person's words. */
  notWorkingReason: string | null;
}

/** What `open()` resolves with once the progress screen closes. */
export interface AddressOpenResult {
  /** False when no address check runs on this phone (nothing was shown). */
  opened: boolean;
  /** The status when the screen closed; null when no check runs here. */
  status: AddressObservationStatus | null;
}

/**
 * Error codes `UseSenseAddress` rejects with: the Flow taxonomy (from the
 * native `stop`), plus `no_activity` when there is no screen to present from.
 */
export type AddressErrorCode = FlowErrorCode | 'no_activity';

const ADDRESS_ERROR_CODES: readonly AddressErrorCode[] = [
  'token_expired',
  'token_invalid',
  'network_unavailable',
  'permission_denied',
  'provider_unavailable',
  'cancelled',
  'unsupported_action',
  'invalid_input',
  'no_activity',
  'unknown',
];

export class AddressError extends Error {
  readonly code: AddressErrorCode;
  constructor(code: AddressErrorCode, message: string) {
    super(message);
    this.name = 'AddressError';
    this.code = code;
  }
}

/** Options for the calls that may swap a link's one-time code for a token. */
export interface AddressLinkOptions {
  /**
   * The API the Flow run used. Leave it out to keep the one already set
   * (by the native `configure` line or an earlier call), which is
   * `https://api.usesense.ai` when none was. Passed to the native side only
   * when given, so leaving it out never resets a staging API to production.
   */
  apiBaseUrl?: string;
}

/** Returned by `addLinkListener`. */
export interface AddressLinkSubscription {
  remove(): void;
}

// ─── Native contract ───────────────────────────────────────────────────

/** The raw map both bridges send; keys a platform lacks are absent. */
export interface NativeAddressStatus {
  windowId?: string | null;
  route?: string | null;
  collecting?: boolean | null;
  health?: string | null;
  unitsConfirmed?: number | null;
  unitsNeeded?: number | null;
  nextAction?: string | null;
  endsAt?: number | null;
  queuedBursts?: number | null;
  claimId?: string | null;
  expiresAt?: number | null;
  notWorkingReason?: string | null;
}

interface NativeAddressModule {
  /** True when the bridge was built against a native SDK with the address module. */
  available?: boolean;
  getConstants?: () => { available?: boolean };
  status(): Promise<NativeAddressStatus | null>;
  isActive(): Promise<boolean>;
  open(): Promise<{ opened?: boolean; status?: NativeAddressStatus | null } | null>;
  stop(): Promise<void>;
  clear(): Promise<void>;
  /** `apiBaseUrl` null: keep the API already set. */
  setLinkScheme(scheme: string, apiBaseUrl: string | null): Promise<boolean>;
  /** `apiBaseUrl` null: keep the API already set. */
  handleLink(url: string, apiBaseUrl: string | null): Promise<boolean>;
  handleNotification(): Promise<boolean>;
}

function native(): NativeAddressModule | null {
  return (NativeModules.UseSenseAddressModule as NativeAddressModule | undefined) ?? null;
}

/** The native module when the address module is compiled in; null otherwise. Never throws. */
function availableModule(): NativeAddressModule | null {
  try {
    const m = native();
    if (!m) return null;
    const constants = typeof m.getConstants === 'function' ? m.getConstants() : undefined;
    const available = constants?.available ?? m.available;
    return available === true ? m : null;
  } catch {
    return null;
  }
}

/** The caller's API base, or null to keep the one already set natively. */
function apiBase(options: AddressLinkOptions | undefined): string | null {
  const v = options?.apiBaseUrl;
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Map either bridge's status map onto one shape. */
export function mapAddressStatus(raw: NativeAddressStatus | null | undefined): AddressObservationStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    windowId: str(raw.windowId),
    route: str(raw.route),
    collecting: raw.collecting === true,
    health: str(raw.health),
    unitsConfirmed: num(raw.unitsConfirmed),
    unitsNeeded: num(raw.unitsNeeded),
    nextAction: str(raw.nextAction),
    endsAt: num(raw.endsAt),
    queuedBursts: num(raw.queuedBursts),
    claimId: str(raw.claimId),
    expiresAt: num(raw.expiresAt),
    notWorkingReason: str(raw.notWorkingReason),
  };
}

function toAddressError(e: unknown, fallback: string): AddressError {
  const code = (e as { code?: unknown })?.code;
  const message = (e as { message?: unknown })?.message;
  const known =
    typeof code === 'string' && (ADDRESS_ERROR_CODES as readonly string[]).includes(code)
      ? (code as AddressErrorCode)
      : 'unknown';
  return new AddressError(known, typeof message === 'string' && message ? message : fallback);
}

// Schemes the server refuses for `deep_link_scheme` (mirrors the native SDKs).
const REFUSED_SCHEMES = new Set([
  'usesense-address', 'http', 'https', 'file', 'ftp', 'mailto', 'tel', 'telprompt', 'sms', 'facetime',
  'facetime-audio', 'maps', 'itms', 'itms-apps', 'itms-services', 'market', 'intent', 'content', 'android-app',
  'javascript', 'data', 'about', 'blob', 'ws', 'wss', 'geo', 'shareddocuments', 'prefs', 'app-settings', 'usesense',
]);

/**
 * The scheme as the server stores it (trimmed, lowercased), or null when the
 * server would refuse it: not 3 to 64 of `a-z`, `0-9`, `+`, `.`, `-` starting
 * with a letter, or a shared or reserved one (`http`, `usesense-...`).
 */
export function normaliseAddressScheme(scheme: string): string | null {
  const s = scheme.trim().toLowerCase();
  if (!/^[a-z][a-z0-9+.-]{2,63}$/.test(s)) return null;
  if (REFUSED_SCHEMES.has(s) || s.startsWith('usesense') || s.startsWith('x-apple-')) return null;
  return s;
}

/** True when `url` uses `scheme` and points at the address prompt (`<scheme>://prompt`). */
export function isAddressLink(url: string | null | undefined, scheme: string): boolean {
  const s = normaliseAddressScheme(scheme);
  if (!s || typeof url !== 'string') return false;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)/.exec(url.trim());
  return !!m && m[1].toLowerCase() === s && m[2].toLowerCase() === 'prompt';
}

// ─── Public API ────────────────────────────────────────────────────────

export const UseSenseAddress = {
  /**
   * Resolves true when this build includes the address module (the native
   * SDKs it wraps ship it). False on older native SDKs; every other call then
   * resolves as if no check ran on the phone. A Promise, as in the Flutter
   * wrapper.
   */
  async isAvailable(): Promise<boolean> {
    return availableModule() !== null;
  },

  /** The check this phone follows, or null when there is none. No network call. */
  async status(): Promise<AddressObservationStatus | null> {
    const m = availableModule();
    if (!m) return null;
    try {
      return mapAddressStatus(await m.status());
    } catch (e) {
      throw toAddressError(e, 'Could not read the address check');
    }
  },

  /** True when an address check is held on this phone. */
  async isActive(): Promise<boolean> {
    const m = availableModule();
    if (!m) return false;
    try {
      return (await m.isActive()) === true;
    } catch {
      return false;
    }
  },

  /**
   * Shows the native progress screen (units, health, the next action,
   * check-ins and door capture, "What's collected and how to stop").
   * Resolves when the person closes it. Resolves `{ opened: false }` and
   * shows nothing when no check runs on this phone.
   */
  async open(): Promise<AddressOpenResult> {
    const m = availableModule();
    if (!m) return { opened: false, status: null };
    try {
      const r = await m.open();
      return { opened: r?.opened === true, status: mapAddressStatus(r?.status) };
    } catch (e) {
      throw toAddressError(e, 'Could not open the address check');
    }
  },

  /**
   * The person (or your app) stops the check: collection stops on the
   * phone, what is queued is uploaded and the server ends the window as
   * `cancelled`. Resolves at once on Android (the server call runs in the
   * background); on iOS once the server answered. A no-op when no check runs.
   */
  async stop(): Promise<void> {
    const m = availableModule();
    if (!m) return;
    try {
      await m.stop();
    } catch (e) {
      throw toAddressError(e, 'Could not stop the address check');
    }
  },

  /**
   * Forgets everything the module holds on this phone (tokens, reminders,
   * notifications), for example at sign-out. Nothing is sent to the server:
   * call `stop()` first to end the check there too.
   */
  async clear(): Promise<void> {
    const m = availableModule();
    if (!m) return;
    try {
      await m.clear();
    } catch (e) {
      throw toAddressError(e, 'Could not clear the address check');
    }
  },

  /**
   * Sets the reminder links' scheme at runtime (Phase 1). Prefer passing it
   * to the native `configure` line instead; use this only when the app
   * learns the scheme later. Resolves false, and sets nothing, for a scheme
   * the server would refuse. `apiBaseUrl` also sets the API the module talks
   * to; leave it out to keep the one already set.
   */
  async setLinkScheme(scheme: string, options: AddressLinkOptions = {}): Promise<boolean> {
    const m = availableModule();
    if (!m || typeof scheme !== 'string' || normaliseAddressScheme(scheme) === null) return false;
    try {
      return (await m.setLinkScheme(scheme, apiBase(options))) === true;
    } catch {
      return false;
    }
  },

  /**
   * Handles a `<your scheme>://prompt` reminder link: swaps its one-time
   * code for the address token and shows the progress screen. Resolves
   * false, and does nothing, for any other URL (and for every URL until the
   * scheme is configured), so it can take every URL your app receives.
   * `apiBaseUrl`: the API the run used; leave it out to keep the one already
   * set.
   */
  async handleLink(url: string, options: AddressLinkOptions = {}): Promise<boolean> {
    const m = availableModule();
    if (!m || typeof url !== 'string' || url.length === 0) return false;
    try {
      return (await m.handleLink(url, apiBase(options))) === true;
    } catch (e) {
      const err = toAddressError(e, 'Could not handle the address link');
      if (err.code === 'no_activity') throw err;
      return false;
    }
  },

  /** @deprecated Use `setLinkScheme` (the name the Flutter wrapper uses). */
  setDeepLinkScheme(scheme: string, options: AddressLinkOptions = {}): Promise<boolean> {
    return UseSenseAddress.setLinkScheme(scheme, options);
  },

  /** @deprecated Use `handleLink` (the name the Flutter wrapper uses). */
  handleUrl(url: string, options: AddressLinkOptions = {}): Promise<boolean> {
    return UseSenseAddress.handleLink(url, options);
  },

  /**
   * Routes the app's launch URL and every later `Linking` URL to
   * `handleLink`. Call once, after the first screen mounts; keep the
   * subscription for the app's lifetime (or `remove()` it). URLs that are
   * not address links are left alone.
   */
  addLinkListener(options: AddressLinkOptions = {}): AddressLinkSubscription {
    let removed = false;
    const handle = (url: string | null | undefined) => {
      if (removed || !url) return;
      UseSenseAddress.handleLink(url, options).catch(() => undefined);
    };
    let sub: { remove(): void } | null = null;
    try {
      Linking.getInitialURL().then(handle, () => undefined);
      sub = Linking.addEventListener('url', (e: { url: string }) => handle(e.url));
    } catch {
      // No Linking (tests, unusual hosts): nothing to listen to.
    }
    return {
      remove() {
        removed = true;
        sub?.remove();
      },
    };
  },

  /**
   * Android: when your app routes the module's notification taps through
   * its own activity, opens the progress screen for the intent that started
   * the activity and resolves true. Later taps (`onNewIntent`) are handled
   * by the bridge on its own. An intent already handled (this call or
   * `onNewIntent`) resolves false, so calling it again for the same old tap
   * never reopens the screen. iOS: always false; notification responses go
   * to `[RNUseSenseAddress handleNotificationResponse:]` in your
   * AppDelegate (see README).
   */
  async handleNotification(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    const m = availableModule();
    if (!m) return false;
    try {
      return (await m.handleNotification()) === true;
    } catch {
      return false;
    }
  },
};

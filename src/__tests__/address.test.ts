/**
 * Contract tests for the UseSenseAddress wrapper (Human at Address, SDK-40).
 *
 * The native module is stubbed through `jest.mock('react-native')`. Three
 * load-bearing concerns:
 *
 *   1. API shape: the methods exist, and a build without the native address
 *      module (an older native SDK, or no module at all) never throws: status
 *      null, open `{ opened: false }`, link handling false.
 *   2. Mapping: the Android and iOS status maps land on one shape, with null
 *      for a field the platform does not report.
 *   3. Links: the scheme rules match the native SDKs, and `addLinkListener`
 *      sends the launch URL and later URLs to `handleLink`.
 */

type Listener = (e: { url: string }) => void;

const state = { available: true };
const native = {
  get available(): boolean {
    return state.available;
  },
  set available(v: boolean) {
    state.available = v;
  },
  getConstants: jest.fn((): { available: boolean } => ({ available: state.available })),
  status: jest.fn(),
  isActive: jest.fn(),
  open: jest.fn(),
  stop: jest.fn(),
  clear: jest.fn(),
  setLinkScheme: jest.fn(),
  handleLink: jest.fn(),
  handleNotification: jest.fn(),
};

const nativeModules: Record<string, unknown> = { UseSenseAddressModule: native };
const platform = { OS: 'android' };
const links = { initialUrl: null as string | null, listeners: [] as Listener[], removed: 0 };
const linking = {
  getInitialURL: jest.fn((): Promise<string | null> => Promise.resolve(links.initialUrl)),
  addEventListener: jest.fn((_type: string, l: Listener): { remove(): void } => {
    links.listeners.push(l);
    return {
      remove: () => {
        links.removed += 1;
      },
    };
  }),
};

jest.mock('react-native', () => ({
  NativeModules: nativeModules,
  Platform: platform,
  Linking: linking,
}));

import {
  AddressError,
  UseSenseAddress,
  isAddressLink,
  mapAddressStatus,
  normaliseAddressScheme,
} from '../address';
import * as pkg from '../address';

const flush = () => new Promise((r) => setImmediate(r));

const ANDROID_STATUS = {
  windowId: 'aw_1',
  route: 'passive',
  collecting: true,
  health: 'working',
  unitsConfirmed: 2,
  unitsNeeded: 3,
  nextAction: 'none',
  endsAt: 1767225600000,
  queuedBursts: 4,
};

const IOS_STATUS = {
  windowId: 'aw_2',
  claimId: 'ac_9',
  expiresAt: 1767225600000,
  route: 'check_in',
  health: 'not_working',
  collecting: false,
  notWorkingReason: 'Location is set to While Using',
};

beforeEach(() => {
  jest.clearAllMocks();
  native.available = true;
  nativeModules.UseSenseAddressModule = native;
  platform.OS = 'android';
  links.initialUrl = null;
  links.listeners = [];
  links.removed = 0;
});

describe('API shape', () => {
  it('exposes the address calls', () => {
    for (const m of [
      'isAvailable',
      'status',
      'isActive',
      'open',
      'stop',
      'clear',
      'setLinkScheme',
      'handleLink',
      'setDeepLinkScheme',
      'handleUrl',
      'addLinkListener',
      'handleNotification',
    ]) {
      expect(typeof (UseSenseAddress as Record<string, unknown>)[m]).toBe('function');
    }
  });

  it('does not offer configure from JS (it runs in native host code)', () => {
    expect((UseSenseAddress as Record<string, unknown>).configure).toBeUndefined();
    expect(Object.keys(pkg)).not.toContain('configure');
  });

  it('is exported from the package entry point', () => {
    // index.ts throws at import without the sessions module; read its source instead.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.ts'), 'utf8') as string;
    expect(src).toMatch(/UseSenseAddress,\s*\n\s*AddressError,/);
    expect(src).toContain('type AddressObservationStatus');
    expect(src).toContain('type FlowPendingReason');
  });
});

describe('without the native address module', () => {
  it.each([
    ['the module is not linked', () => delete nativeModules.UseSenseAddressModule],
    ['the module was built without the address SDK', () => (native.available = false)],
  ])('resolves as if no check ran when %s', async (_label, setup) => {
    setup();
    await expect(UseSenseAddress.isAvailable()).resolves.toBe(false);
    await expect(UseSenseAddress.status()).resolves.toBeNull();
    await expect(UseSenseAddress.isActive()).resolves.toBe(false);
    await expect(UseSenseAddress.open()).resolves.toEqual({ opened: false, status: null });
    await expect(UseSenseAddress.stop()).resolves.toBeUndefined();
    await expect(UseSenseAddress.clear()).resolves.toBeUndefined();
    await expect(UseSenseAddress.setLinkScheme('acmebank')).resolves.toBe(false);
    await expect(UseSenseAddress.handleLink('acmebank://prompt?c=1')).resolves.toBe(false);
    await expect(UseSenseAddress.setDeepLinkScheme('acmebank')).resolves.toBe(false);
    await expect(UseSenseAddress.handleUrl('acmebank://prompt?c=1')).resolves.toBe(false);
    await expect(UseSenseAddress.handleNotification()).resolves.toBe(false);
    expect(() => UseSenseAddress.addLinkListener().remove()).not.toThrow();
    expect(native.status).not.toHaveBeenCalled();
    expect(native.open).not.toHaveBeenCalled();
  });

  it('never throws even when reading the native constants fails', async () => {
    nativeModules.UseSenseAddressModule = {
      ...native,
      getConstants: () => {
        throw new Error('bridge gone');
      },
    };
    await expect(UseSenseAddress.isAvailable()).resolves.toBe(false);
    await expect(UseSenseAddress.status()).resolves.toBeNull();
    await expect(UseSenseAddress.open()).resolves.toEqual({ opened: false, status: null });
  });

  it('reads the `available` constant when getConstants is absent', async () => {
    const { getConstants, ...rest } = native;
    void getConstants;
    nativeModules.UseSenseAddressModule = { ...rest, available: true };
    await expect(UseSenseAddress.isAvailable()).resolves.toBe(true);
    nativeModules.UseSenseAddressModule = { ...rest, available: false };
    await expect(UseSenseAddress.isAvailable()).resolves.toBe(false);
  });

  it('isAvailable returns a Promise, as in the Flutter wrapper', () => {
    expect(UseSenseAddress.isAvailable()).toBeInstanceOf(Promise);
  });
});

describe('status mapping', () => {
  it('maps the Android status, iOS-only fields null', async () => {
    native.status.mockResolvedValue(ANDROID_STATUS);
    await expect(UseSenseAddress.status()).resolves.toEqual({
      windowId: 'aw_1',
      route: 'passive',
      collecting: true,
      health: 'working',
      unitsConfirmed: 2,
      unitsNeeded: 3,
      nextAction: 'none',
      endsAt: 1767225600000,
      queuedBursts: 4,
      claimId: null,
      expiresAt: null,
      notWorkingReason: null,
    });
  });

  it('maps the iOS status, Android-only fields null', () => {
    expect(mapAddressStatus(IOS_STATUS)).toEqual({
      windowId: 'aw_2',
      route: 'check_in',
      collecting: false,
      health: 'not_working',
      unitsConfirmed: null,
      unitsNeeded: null,
      nextAction: null,
      endsAt: null,
      queuedBursts: null,
      claimId: 'ac_9',
      expiresAt: 1767225600000,
      notWorkingReason: 'Location is set to While Using',
    });
  });

  it('turns null, empty and wrongly typed fields into null, and a missing status into null', () => {
    expect(mapAddressStatus(null)).toBeNull();
    expect(mapAddressStatus(undefined)).toBeNull();
    const s = mapAddressStatus({
      windowId: '',
      route: null,
      collecting: null,
      unitsConfirmed: Number.NaN,
      endsAt: '17' as unknown as number,
    });
    expect(s).toMatchObject({ windowId: null, route: null, collecting: false, unitsConfirmed: null, endsAt: null });
  });

  it('resolves null when no check runs on the phone', async () => {
    native.status.mockResolvedValue(null);
    await expect(UseSenseAddress.status()).resolves.toBeNull();
  });

  it('wraps a native failure in an AddressError', async () => {
    native.status.mockRejectedValue(Object.assign(new Error('boom'), { code: 'weird' }));
    const e = await UseSenseAddress.status().catch((x) => x);
    expect(e).toBeInstanceOf(AddressError);
    expect(e.code).toBe('unknown');
    expect(e.message).toBe('boom');
  });
});

describe('open / stop / clear / isActive', () => {
  it('resolves the status at close', async () => {
    native.open.mockResolvedValue({ opened: true, status: ANDROID_STATUS });
    const r = await UseSenseAddress.open();
    expect(r.opened).toBe(true);
    expect(r.status?.windowId).toBe('aw_1');
  });

  it('resolves opened false when the native side shows nothing', async () => {
    native.open.mockResolvedValue({ opened: false, status: null });
    await expect(UseSenseAddress.open()).resolves.toEqual({ opened: false, status: null });
  });

  it('rejects with no_activity when there is nothing to present from', async () => {
    native.open.mockRejectedValue(Object.assign(new Error('No current activity'), { code: 'no_activity' }));
    const e = await UseSenseAddress.open().catch((x) => x);
    expect(e).toBeInstanceOf(AddressError);
    expect(e.code).toBe('no_activity');
  });

  it('maps a native stop failure onto the Flow error taxonomy', async () => {
    native.stop.mockRejectedValue(Object.assign(new Error('offline'), { code: 'network_unavailable' }));
    const e = await UseSenseAddress.stop().catch((x) => x);
    expect(e).toBeInstanceOf(AddressError);
    expect(e.code).toBe('network_unavailable');
  });

  it('stops and clears', async () => {
    native.stop.mockResolvedValue(null);
    native.clear.mockResolvedValue(null);
    await UseSenseAddress.stop();
    await UseSenseAddress.clear();
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(native.clear).toHaveBeenCalledTimes(1);
  });

  it('isActive is a boolean and never rejects', async () => {
    native.isActive.mockResolvedValue(true);
    await expect(UseSenseAddress.isActive()).resolves.toBe(true);
    native.isActive.mockRejectedValue(new Error('x'));
    await expect(UseSenseAddress.isActive()).resolves.toBe(false);
  });
});

describe('deep links (Phase 1)', () => {
  it('normalises schemes like the native SDKs and refuses shared or reserved ones', () => {
    expect(normaliseAddressScheme('  AcmeBank ')).toBe('acmebank');
    expect(normaliseAddressScheme('acme-bank.ng+1')).toBe('acme-bank.ng+1');
    for (const bad of ['', 'ab', '1acme', 'acme bank', 'http', 'https', 'tel', 'usesense', 'usesense-address',
      'usesense-acme', 'x-apple-foo', 'a'.repeat(65)]) {
      expect(normaliseAddressScheme(bad)).toBeNull();
    }
    expect(normaliseAddressScheme('a'.repeat(64))).toBe('a'.repeat(64));
  });

  it('recognises prompt links on the scheme only', () => {
    expect(isAddressLink('acmebank://prompt?c=abc', 'AcmeBank')).toBe(true);
    expect(isAddressLink('ACMEBANK://Prompt', 'acmebank')).toBe(true);
    expect(isAddressLink('acmebank://other?c=abc', 'acmebank')).toBe(false);
    expect(isAddressLink('otherbank://prompt', 'acmebank')).toBe(false);
    expect(isAddressLink('acmebank://prompt', 'http')).toBe(false);
    expect(isAddressLink(null, 'acmebank')).toBe(false);
  });

  it('sets the scheme only when the server would accept it', async () => {
    native.setLinkScheme.mockResolvedValue(true);
    await expect(UseSenseAddress.setLinkScheme('acmebank')).resolves.toBe(true);
    expect(native.setLinkScheme).toHaveBeenCalledWith('acmebank', null);

    await expect(UseSenseAddress.setLinkScheme('https')).resolves.toBe(false);
    expect(native.setLinkScheme).toHaveBeenCalledTimes(1);

    await UseSenseAddress.setLinkScheme('acmebank', { apiBaseUrl: 'https://staging.example.com' });
    expect(native.setLinkScheme).toHaveBeenLastCalledWith('acmebank', 'https://staging.example.com');
  });

  it('passes no API unless the caller gave one (keeps a staging API set natively)', async () => {
    native.setLinkScheme.mockResolvedValue(true);
    native.handleLink.mockResolvedValue(true);
    await UseSenseAddress.setLinkScheme('acmebank', {});
    expect(native.setLinkScheme).toHaveBeenLastCalledWith('acmebank', null);
    await UseSenseAddress.setLinkScheme('acmebank', { apiBaseUrl: '  ' });
    expect(native.setLinkScheme).toHaveBeenLastCalledWith('acmebank', null);
    await UseSenseAddress.handleLink('acmebank://prompt?c=1');
    expect(native.handleLink).toHaveBeenLastCalledWith('acmebank://prompt?c=1', null);
    for (const call of [...native.setLinkScheme.mock.calls, ...native.handleLink.mock.calls]) {
      expect(call[1]).not.toBe('https://api.usesense.ai');
    }
  });

  it('hands a URL and the API to the native handler', async () => {
    native.handleLink.mockResolvedValue(true);
    await expect(UseSenseAddress.handleLink('acmebank://prompt?c=1', { apiBaseUrl: 'https://s.example' })).resolves.toBe(
      true,
    );
    expect(native.handleLink).toHaveBeenCalledWith('acmebank://prompt?c=1', 'https://s.example');
    await expect(UseSenseAddress.handleLink('')).resolves.toBe(false);
    expect(native.handleLink).toHaveBeenCalledTimes(1);
  });

  it('keeps setDeepLinkScheme and handleUrl as aliases of the new names', async () => {
    native.setLinkScheme.mockResolvedValue(true);
    native.handleLink.mockResolvedValue(true);
    await expect(UseSenseAddress.setDeepLinkScheme('acmebank', { apiBaseUrl: 'https://s.example' })).resolves.toBe(true);
    expect(native.setLinkScheme).toHaveBeenCalledWith('acmebank', 'https://s.example');
    await expect(UseSenseAddress.handleUrl('acmebank://prompt?c=2')).resolves.toBe(true);
    expect(native.handleLink).toHaveBeenCalledWith('acmebank://prompt?c=2', null);
  });

  it('resolves false on a native failure, but surfaces no_activity', async () => {
    native.handleLink.mockRejectedValueOnce(new Error('x'));
    await expect(UseSenseAddress.handleLink('acmebank://prompt')).resolves.toBe(false);
    native.handleLink.mockRejectedValueOnce(Object.assign(new Error('no activity'), { code: 'no_activity' }));
    await expect(UseSenseAddress.handleLink('acmebank://prompt')).rejects.toMatchObject({ code: 'no_activity' });
  });

  it('addLinkListener sends the launch URL and later URLs, and stops after remove()', async () => {
    native.handleLink.mockResolvedValue(false);
    links.initialUrl = 'acmebank://prompt?c=launch';
    const sub = UseSenseAddress.addLinkListener({ apiBaseUrl: 'https://s.example' });
    await flush();
    expect(native.handleLink).toHaveBeenCalledWith('acmebank://prompt?c=launch', 'https://s.example');

    links.listeners[0]({ url: 'acmebank://prompt?c=later' });
    await flush();
    expect(native.handleLink).toHaveBeenLastCalledWith('acmebank://prompt?c=later', 'https://s.example');

    sub.remove();
    expect(links.removed).toBe(1);
    links.listeners[0]({ url: 'acmebank://prompt?c=after' });
    await flush();
    expect(native.handleLink).toHaveBeenCalledTimes(2);
  });
});

describe('handleNotification', () => {
  it('asks the native side on Android', async () => {
    native.handleNotification.mockResolvedValue(true);
    await expect(UseSenseAddress.handleNotification()).resolves.toBe(true);
  });

  it('is false on iOS (the AppDelegate handles notification responses)', async () => {
    platform.OS = 'ios';
    native.handleNotification.mockResolvedValue(true);
    await expect(UseSenseAddress.handleNotification()).resolves.toBe(false);
    expect(native.handleNotification).not.toHaveBeenCalled();
  });
});

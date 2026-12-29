/**
 * Static checks on the native halves of the address bridge, which no JS test
 * can run:
 *
 *   - the Android `AddressBridge` stub (default build) declares every member
 *     the real bridge does, so flipping `useSenseAddress` never breaks the
 *     compile;
 *   - on iOS every reference to the native `UseSenseAddress` or
 *     `awaitingObservation` sits inside `#if USESENSE_ADDRESS`, so the pod
 *     compiles against the pinned native SDK;
 *   - the JS methods, the Kotlin `@ReactMethod`s and the iOS
 *     `RCT_EXTERN_METHOD`s are the same set;
 *   - the build-time configure checks (Gradle and the Xcode script) warn
 *     when the host does not call configure and stay quiet when it does.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const JS_METHODS = [
  'status',
  'isActive',
  'open',
  'stop',
  'clear',
  'setLinkScheme',
  'handleLink',
  'handleNotification',
].sort();

function kotlinMembers(src: string): string[] {
  const funs = [...src.matchAll(/^\s{4}fun (\w+)\(/gm)].map((m) => m[1]);
  const vals = [...src.matchAll(/^\s{4}const val (\w+)/gm)].map((m) => m[1]);
  return [...new Set([...funs, ...vals])].sort();
}

describe('Android', () => {
  const real = read('android/src/address/java/com/usesense/reactnative/address/AddressBridge.kt');
  const stub = read('android/src/addressStub/java/com/usesense/reactnative/address/AddressBridge.kt');

  it('the stub declares every member of the real bridge', () => {
    expect(kotlinMembers(stub)).toEqual(kotlinMembers(real));
  });

  it('only the real bridge touches the native address package', () => {
    // The native API is AddressCheck in ai.usesense:sdk-address.
    expect(real).toContain('import com.usesense.sdk.address.AddressCheck');
    expect(real).not.toMatch(/\bUseSenseAddress\./);
    expect(stub).not.toMatch(/^import com\.usesense\.sdk\.address/m);
  });

  it('the module exposes exactly the JS methods', () => {
    const mod = read('android/src/main/java/com/usesense/reactnative/UseSenseAddressModule.kt');
    const methods = [...mod.matchAll(/@ReactMethod\s+fun (\w+)\(/g)].map((m) => m[1]).sort();
    expect(methods).toEqual(JS_METHODS);
    expect(read('android/src/main/java/com/usesense/reactnative/UseSensePackage.kt')).toContain(
      'UseSenseAddressModule(reactContext)',
    );
  });

  it('one pending open per bridge: a second open settles the first as opened false', () => {
    const mod = read('android/src/main/java/com/usesense/reactnative/UseSenseAddressModule.kt');
    const open = mod.slice(mod.indexOf('fun open('), mod.indexOf('fun stop('));
    expect(open).toMatch(/pendingOpen\?\.resolve\(result\(opened = false, status = null\)\)\s*\n\s*pendingOpen = promise/);
    // The earlier screen's close must not resolve a promise a later open settled.
    expect(open).toContain('if (pendingOpen === promise)');
  });

  it('handles each notification intent once (no reopen for the same old tap)', () => {
    const mod = read('android/src/main/java/com/usesense/reactnative/UseSenseAddressModule.kt');
    expect(mod).toMatch(/fun handleNotification\(promise: Promise\) \{[\s\S]*?handleOnce\(intent\)/);
    expect(mod).toMatch(/override fun onNewIntent\(intent: Intent\) \{\s*handleOnce\(intent\)/);
    expect(mod).toContain('lastHandledIntent?.get() === intent');
    expect(mod).toContain('lastHandledIntent = WeakReference(intent)');
  });

  it('remembers a given API for links and never resets it to the default', () => {
    const mod = read('android/src/main/java/com/usesense/reactnative/UseSenseAddressModule.kt');
    expect(mod).toContain("apiBaseUrl?.takeIf { it.isNotBlank() }?.trim() ?: apiBase");
  });

  it('nothing outside the gated bridge imports the native address package', () => {
    const dir = path.join(ROOT, 'android/src/main/java/com/usesense/reactnative');
    for (const f of fs.readdirSync(dir)) {
      expect(`${f}: ${/^import com\.usesense\.sdk\.address/m.test(fs.readFileSync(path.join(dir, f), 'utf8'))}`).toBe(
        `${f}: false`,
      );
    }
  });
});

describe('iOS', () => {
  it('every native address reference is inside #if USESENSE_ADDRESS', () => {
    for (const file of ['ios/UseSenseAddressBridge.swift', 'ios/UseSenseAddressModule.swift', 'ios/UseSenseFlowsModule.swift']) {
      let depth = 0; // nesting inside #if USESENSE_ADDRESS (its #if branch only)
      const stack: boolean[] = [];
      read(file)
        .split('\n')
        .forEach((line, i) => {
          const t = line.trim();
          if (t.startsWith('#if')) {
            const gated = /^#if\s+USESENSE_ADDRESS\b/.test(t);
            stack.push(gated);
            if (gated) depth += 1;
            return;
          }
          if (t.startsWith('#else') || t.startsWith('#elseif')) {
            if (stack[stack.length - 1]) depth -= 1;
            stack[stack.length - 1] = false;
            return;
          }
          if (t.startsWith('#endif')) {
            if (stack.pop()) depth -= 1;
            return;
          }
          if (t.startsWith('///') || t.startsWith('//')) return;
          if (/\bAddressCheck\.|\bimport UseSenseAddress\b|\.awaitingObservation\b/.test(t)) {
            expect(`${file}:${i + 1} gated=${depth > 0}`).toBe(`${file}:${i + 1} gated=true`);
          }
        });
    }
  });

  it('the extern module declares exactly the JS methods', () => {
    const m = read('ios/UseSenseAddressModule.m');
    const methods = [...m.matchAll(/RCT_EXTERN_METHOD\((\w+):/g)].map((x) => x[1]).sort();
    expect(methods).toEqual(JS_METHODS);
  });

  it('the Objective-C entry point calls the Swift bridge', () => {
    const h = read('ios/RNUseSenseAddress.h');
    const m = read('ios/RNUseSenseAddress.m');
    expect(h).toContain('+ (void)configureWithLaunchOptions:(nullable NSDictionary *)launchOptions');
    expect(h).toContain('+ (BOOL)handleNotificationResponse:(UNNotificationResponse *)response;');
    expect(m).toContain('[UseSenseAddressBridge configureWithLaunchOptions:launchOptions');
    expect(m).toContain('[UseSenseAddressBridge handleNotificationResponse:response]');
  });

  it('passes an API to the native configure only when the caller gave one', () => {
    const bridge = read('ios/UseSenseAddressBridge.swift');
    const set = bridge.slice(bridge.indexOf('static func setLinkScheme('), bridge.indexOf('static func handle(url:'));
    expect(set).toContain('?? currentAPIBaseURL');
    expect(set).not.toContain('defaultAPIBaseURL');
    const mod = read('ios/UseSenseAddressModule.swift');
    expect(mod).toContain('apiBaseURL: base');
  });

  it('the podspec gates the bridge and the check on USESENSE_ADDRESS', () => {
    const spec = read('react-native-usesense.podspec');
    expect(spec).toContain('usesense_address = ENV["USESENSE_ADDRESS"] == "1"');
    expect(spec).toContain('"SWIFT_ACTIVE_COMPILATION_CONDITIONS" => "$(inherited) USESENSE_ADDRESS"');
    expect(spec).toContain('ios/usesense-address-check.sh');
    // The pod_target_xcconfig must be set before install_modules_dependencies,
    // which merges into it.
    expect(spec.indexOf('pod_target_xcconfig')).toBeLessThan(spec.indexOf('install_modules_dependencies(s)'));
  });
});

const hasBash = process.platform !== 'win32' && fs.existsSync('/bin/bash');

(hasBash ? describe : describe.skip)('Xcode configure check script', () => {
  const script = path.join(ROOT, 'ios/usesense-address-check.sh');
  let dir: string;

  const run = () => execFileSync('/bin/bash', [script, dir], { encoding: 'utf8' });
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usesense-check-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('warns when the AppDelegate does not configure the module', () => {
    write('My App/AppDelegate.mm', '- (BOOL)application:(UIApplication *)a didFinishLaunchingWithOptions:(NSDictionary *)o { return YES; }');
    expect(run()).toMatch(/^warning: react-native-usesense: My App\/AppDelegate\.mm does not configure the address module/);
  });

  it.each([
    ['Objective-C', 'AppDelegate.mm', '[RNUseSenseAddress configureWithLaunchOptions:launchOptions deepLinkScheme:@"acme"];'],
    ['Swift through the ObjC header', 'AppDelegate.swift', 'RNUseSenseAddress.configure(withLaunchOptions: launchOptions, deepLinkScheme: "acme")'],
    ['Swift, native SDK', 'AppDelegate.swift', 'UseSenseAddress.configure(launchOptions: launchOptions, deepLinkScheme: "acme")'],
  ])('is quiet when the AppDelegate configures it (%s)', (_l, file, call) => {
    write(`App/${file}`, `didFinishLaunchingWithOptions\n  ${call}\n`);
    expect(run()).toBe('');
  });

  it('ignores Pods and build output', () => {
    write('App/AppDelegate.mm', 'didFinishLaunchingWithOptions');
    write('Pods/X/AppDelegate.mm', 'didFinishLaunchingWithOptions [RNUseSenseAddress configureWithLaunchOptions:nil deepLinkScheme:nil];');
    expect(run()).toContain('does not configure the address module');
  });

  it('says so when there is no AppDelegate, and never fails', () => {
    expect(run()).toContain('could not find the AppDelegate');
    expect(() => execFileSync('/bin/bash', [script, path.join(dir, 'missing')])).not.toThrow();
  });
});

describe('native version pins (M7)', () => {
  it('Android: the library compiles against useSenseNativeVersion, defaulting to the pin', () => {
    expect(read('android/build.gradle')).toMatch(
      /implementation "ai\.usesense:sdk:\$\{rootProject\.findProperty\('useSenseNativeVersion'\) \?: '\d+\.\d+\.\d+'\}"/,
    );
  });

  it('Android: the address module is the same native version as the core', () => {
    const gradle = read('android/build.gradle');
    expect(gradle).toContain('if (project.ext.usesenseAddressEnabled)');
    expect(gradle).toContain('implementation "ai.usesense:sdk-address:${usesenseCore.version}"');
  });

  it('iOS: the frameworks come from ios/native-ios.json, checked by sha256', () => {
    const spec = read('react-native-usesense.podspec');
    expect(spec).toContain('ios/fetch-ios-frameworks.sh');
    expect(spec).toContain('ios/native-ios.json');
    expect(spec).toContain('Frameworks/UseSenseSDK.xcframework');
    expect(spec).not.toMatch(/s\.dependency\s+["']UseSenseSDK["']/);
    // An exclude_files covering ios/Frameworks also strips vendored_frameworks:
    // pod install then succeeds without the SDK and the app cannot compile
    // ("Unable to find module dependency: 'UseSenseSDK'", 4.15.0 device test).
    expect(spec).not.toMatch(/exclude_files[^\n]*Frameworks/);
    expect(spec).toContain('s.source_files = "ios/*.{swift,h,m}"');
    const fetch = read('ios/fetch-ios-frameworks.sh');
    expect(fetch).toContain('sha256');
    expect(fetch).toContain('USESENSE_IOS_FRAMEWORKS');
  });

  it('CI and the example never set the Android override, so they build on the pin', () => {
    expect(read('example/android/gradle.properties')).not.toMatch(/^\s*useSenseNativeVersion\s*=/m);
    for (const wf of fs.readdirSync(path.join(ROOT, '.github/workflows'))) {
      const body = read(`.github/workflows/${wf}`);
      expect(`${wf}: ${/useSenseNativeVersion|USESENSE_IOS_FRAMEWORKS/.test(body)}`).toBe(`${wf}: false`);
    }
  });

  it('the pin script knows both pins', () => {
    const py = read('scripts/native_pins.py');
    expect(py).toContain('useSenseNativeVersion');
    expect(py).toContain('ios/native-ios.json');
  });
});

describe('Gradle configure check', () => {
  const gradle = read('android/usesense-address.gradle');
  it('is gated on useSenseAddress, can be silenced, and only warns', () => {
    expect(gradle).toContain("usesenseFlag('useSenseAddress', false)");
    expect(gradle).toContain("usesenseFlag('useSenseAddressConfigureCheck', true)");
    expect(gradle).toContain('logger.warn(');
    expect(gradle).not.toMatch(/throw new|GradleException/);
    expect(read('android/build.gradle')).toContain("apply from: file('usesense-address.gradle')");
  });

  it('looks for the same calls as the Xcode check', () => {
    expect(gradle).toContain('(?:RNUseSenseAddress|UseSenseAddress)\\s*\\.\\s*configure\\s*\\(');
  });
});

# Changelog

All notable changes to react-native-usesense will be documented in this file.

This project adheres to [Semantic Versioning](https://semver.org/).

## [2.12.0] - 2026-12-29

Native SDKs: Android `ai.usesense:sdk` 4.17.0, iOS `UseSenseSDK` 4.15.0.

### Changed

- **iOS installs without CocoaPods Trunk.** Trunk stopped taking new versions
  on 2 December 2026, so the native iOS SDK now ships inside this package as
  prebuilt XCFrameworks (`ios/Frameworks`, pinned by version and sha256 in
  `ios/native-ios.json`). `pod install` resolves nothing from Trunk, and
  MediaPipe (face mesh) is linked into the framework. A git or path install
  downloads the pinned zips from the iOS release and checks them.
- **The address module is opt-in on both platforms**: `useSenseAddress=true`
  (Gradle) adds `ai.usesense:sdk-address`; `USESENSE_ADDRESS=1 pod install`
  adds `UseSenseAddress.xcframework`. Apps without it carry no location code.

### Fixed

- The address bridge called `UseSenseAddress`, which the native SDKs do not
  have; it now calls their `AddressCheck` (Android and iOS). Android also
  never added `ai.usesense:sdk-address`, so the bridge could not compile.

### Removed

- `USESENSE_NATIVE_VERSION`: the iOS SDK version is the one in
  `ios/native-ios.json`. For a local candidate, `USESENSE_IOS_FRAMEWORKS=<dir>`.

### Added

- **Human at Address (address checks over a few nights).** `UseSenseAddress`:
  `status()`, `isActive()`, `open()` (the native progress screen), `stop()`,
  `clear()`, `setLinkScheme()`, `handleLink()`, `addLinkListener()`,
  `handleNotification()` and `isAvailable()` (a Promise), with one status
  shape on Android and iOS and the Flutter wrapper's method names.
  `setDeepLinkScheme()` and `handleUrl()` are deprecated aliases. Without the
  native address module every call resolves to a no-op result and never
  throws; `apiBaseUrl` is passed on only when given, so a staging API is never
  reset to production.
- **`FlowRunResult.pendingReason`**: a run with an address observation step
  hands back `state: 'pending'` and `pendingReason: 'awaiting_observation'`
  (Android `pendingReason`, iOS `awaitingObservation`). Null otherwise.
- **`RNUseSenseAddress`**, the native line for `MainApplication.onCreate`
  (`RNUseSenseAddress.configure(this, "yourscheme")`) and the AppDelegate
  (`[RNUseSenseAddress configureWithLaunchOptions:launchOptions deepLinkScheme:@"yourscheme"]`).
  `configure` must run in native code at launch, not from JS.
- **Build-time check** (a warning, never an error) when the configure line is
  missing: a Gradle task reads the app's `Application` class, an Xcode build
  phase reads the AppDelegate.

### Known gaps

- Push wake-ups for address observation (`setPushToken`, background push
  handling) are not bridged yet; observation relies on location and
  background tasks.

## [2.10.1] - 2026-11-21

### Fixed

- **Android: face mesh, Play services and an AGP 9 launch crash under R8**,
  through the native SDK 4.16.1. Release builds with
  `enableProguardInReleaseBuilds = true` captured no face mesh and reported no
  Play services (which could reject real people); with AGP 9 they crashed on
  launch.
- **Flows show one end screen** (native SDKs 4.16.1 / 4.14.1): no step result
  ("We couldn't verify you") before the Flow's "Under review".

### Changed

- Native SDKs: Android `4.16.1`, iOS `~> 4.14.1`.

## [2.10.0] - 2026-11-20

### Added
- **`sessionType: 'liveness'`**: a liveness-only session that checks a real
  person is in front of the camera. The server creates no identity, enrols no
  face and runs no 1:N duplicate search. Costs 1 credit. The iOS and Android
  bridges now map `"liveness"` to the native `SessionType` (before, any value
  other than `"authentication"` became enrollment). `startVerification`
  rejects with `INVALID_CONFIG` when an `identityId` is passed with
  `liveness`, as the native SDKs and the server (400) do.
- **Keep the API key off the device**: `UseSense.startVerificationWithToken({
  clientToken, sessionType })` starts a verification from the single-use
  `client_token` your server gets from `POST /v1/sessions/create-token`; the
  native SDK exchanges it (`POST /v1/sessions/exchange-token`). Same capture,
  result and error mapping as `startVerification`. `initialize` is optional
  for it, and `UseSenseConfig.apiKey` is now optional (token-only apps ship no
  key; `startVerification` then rejects with `INVALID_CONFIG`).
- **Embedded capture**: `<UseSenseView />` draws the capture inside your own
  screen (Android `UseSenseFragment`, iOS `UseSenseViewController` as a child
  view controller), from a `request` or a `clientToken`, with the same
  branding (code wins), copy and result, reported through `onComplete`,
  `onError` and `onCancel`. Old and New Architecture (interop).
- **Remote enrollment and verification by ID**:
  `UseSense.startRemoteEnrollment(id)` and `startRemoteVerification(id)`
  resolve with `{ decision }` (`DISPUTED` when the person disputes a remote
  verification).

### Changed
- Native SDKs: iOS `UseSenseSDK` `~> 4.13.1` → **`~> 4.14.0`** (>= 4.14.0,
  < 4.15.0), Android `ai.usesense:sdk` 4.15.0 → **4.16.0** (the first versions
  with liveness, and on Android with the client-token start, a working
  `UseSenseFragment` and remote-flow callbacks).
- `UseSense.initialize` no longer throws when `apiKey` is missing.
- **One error code set on both platforms.** Android's numeric codes (an HTTP
  status such as `404`, or a client code such as `1002`) are now mapped to the
  iOS names (`SESSION_NOT_FOUND`, `CAMERA_PERMISSION_DENIED`, ...), the same
  table the iOS SDK applies to HTTP errors. The raw value is kept in the new
  `UseSenseError.nativeCode`, and iOS now sends `serverCode` too. Cancellation
  is `USER_CANCELLED` on both (was `CANCELLED` on Android and
  `session_cancelled` on iOS), `sdk_not_initialized` is `SDK_NOT_INITIALIZED`,
  and `NO_ACTIVITY` / `no_view_controller` are `NO_HOST_SCREEN`. **Migration:**
  code that compared against the old Android numbers or the old cancellation
  strings should switch to the names (or read `nativeCode`). See the README's
  error code table.

### Fixed
- `apiEndpoint` was ignored on Android (the bridge read a `baseUrl` field the
  JS API never sends), so a custom endpoint silently fell back to production.
  Both platforms now honour `apiEndpoint`, with or without the trailing `/v1`.

## [2.9.1] - 2026-11-18

### Changed
- Raised the iOS SDK floor: `UseSenseSDK` `~> 4.13.0` → **`~> 4.13.1`**
  (>= 4.13.1, < 4.14.0). iOS 4.13.1 sends the device telemetry (CPU, RAM,
  storage) with `deviceCheck()` and the Flows Device Trust step, so iOS devices
  no longer lose those Device Trust points. Android is unchanged
  (`ai.usesense:sdk` 4.15.0 already sends them).

## [2.9.0] - 2026-11-17

### Added
- **`deviceCheck()`: the headless silent device check for Your KYC.** Keep your
  own KYC provider's SDK and run this next to it: no UI, no camera, no
  permission prompt. Create the check on your server (`POST /v1/device-checks`),
  then `start()` before the provider opens and `finish()` after it closes. Both
  resolve to `{ ok, phase, error? }` and never reject. Error codes are
  normalised across iOS and Android to the web SDK's names.

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.14.0` → **`4.15.0`** and
  `UseSenseSDK` `~> 4.12.0` → **`~> 4.13.0`** (>= 4.13.0, < 4.14.0), which
  carry the native device check.

## [2.8.0] - 2026-11-11

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.13.1` → **`4.14.0`** and
  `UseSenseSDK` `~> 4.11.0` → **`~> 4.12.0`** (>= 4.12.0, < 4.13.0).
  - **Challenge `step_events` v2 (iOS and Android).** Each Head Turn step and
    each Follow Dot waypoint after the first reports how the head first moved
    (`first_move_deg`, `first_move_ms`, `max_away_deg`), so the server can
    catch a replayed or looping video that moves the wrong way first. The
    server records these before it enforces anything.
  - **Android: the extra check follows the person (closed loop), as on
    iOS.** A Head Turn step or Follow Dot waypoint ends when the head
    reaches the target and holds it for 0.6 s, with one hint and a second
    try before it moves on. It judges pitch as well as yaw, so up, down and
    vertical dot moves count. A gate failure the turn itself causes no
    longer pauses the check.
- No API change in this wrapper.

## [2.7.0] - 2026-11-11

### Added
- **New capture screens.** The native SDKs ship the guided capture redesign:
  a "Take a quick selfie" primer, a guided align and scan with live hints, an
  extra check on the scan screen when the server asks for one (Head Turn,
  Follow Dot or Speak Digits), an upload sheet, and new result and error
  pages. A face that is too dark to scan asks for more light, with the screen
  as a fill light. The SDKs also upload the LiveSense evidence the server now
  scores (EVIDENCE-v1). No code change is needed to get them.
- **Brand support on the capture screens (BRAND-v1).** `BrandingConfig` takes
  `appearance` (`FlowAppearance`) and `copy` (`FlowCopy`) in session mode, as
  `runFlow` already did. They reach the native `BrandingConfig.appearance` /
  `copy` on iOS and Android and style every capture screen: palette and
  `mode` on the page screens (unset stays dark), fonts, button shape and
  style, logo, icons, loader, and brand accents on the camera (which stays
  dark). New types: `appearance.capture` (`AppearanceCapture`: `ring`,
  `challenge`, `warning`) and `copy.capture` (`CaptureCopy`: every capture
  string, with `{app}` and `{side}` placeholders). Per field, code beats the
  dashboard (Flow, then org), which beats the Sense defaults, and
  `appearance` beats the legacy `primaryColor` / `buttonRadius` /
  `fontFamily` / `logoUrl`. Unset fields still stay unset (2.6.0).

### Fixed
- **Android: `branding.displayName` and `branding.redirectUrl` now reach the
  SDK in session mode.** They were documented as Android fields but were
  never forwarded.

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.11.0` → **`4.13.1`** and
  `UseSenseSDK` `~> 4.9.0` → **`~> 4.11.0`** (>= 4.11.0, < 4.12.0).
- **App size grows:** the native SDKs bundle a covered-face model, about
  +15 MB on Android and +16 MB on iOS.

## [2.6.0] - 2026-11-07

### Fixed
- **Unset branding no longer hides the dashboard.** When `branding` was passed
  without `primaryColor` or `buttonRadius`, the wrapper filled in its own
  values (`#4F63F5`/12 on Android, `#4F7CFF`/10 on iOS), which overrode the
  colour and radius configured in the dashboard. Unset fields now stay unset.

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.9.2` → **`4.11.0`** and
  `UseSenseSDK` `~> 4.8.2` → **`~> 4.9.0`**.
  - **Branding: code wins, field by field.** Values set in code beat the
    dashboard (Flow, then org), which beats the defaults; session mode now gets
    the dashboard branding too.
  - **Capture and result screens match across iOS and Android**, with the
    org's logo on the result and "Powered by Sense" on the capture screens.
    Inside a Flow the result offers only Done.
  - **Android: the decision reaches your callback when the person taps the
    result button** (or leaves the screen), as on iOS.
  - **Android release builds (R8) no longer crash at the face step.**
  - **iOS: "Verifying your presence" can no longer spin forever.**

## [2.5.2] - 2026-10-09

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.9.1` → **`4.9.2`** and `UseSenseSDK` `~> 4.8.1` → **`~> 4.8.2`**. No JS API change.
  - **The face step reuses Device Trust only on the same device.** The native SDKs now send the device fingerprint (and, on iOS, the App Attest key) when the face step starts, so a Device Trust result from another device isn't reused.

## [2.5.1] - 2026-10-08

### Fixed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.9.0` → **`4.9.1`** and `UseSenseSDK` `~> 4.8.0` → **`~> 4.8.1`**. No JS API change.
  - **Face-capture screens take your brand colour.** Inside a branded Flow the challenge instructions, spinners, progress bar and head-turn guide used UseSense blue; they now follow the org's colour.
  - **A Device Trust step without a nonce is re-read once, then fails cleanly** instead of spinning.

## [2.5.0] - 2026-10-08

### Changed
- Bumped the native SDK pins: `ai.usesense:sdk` `4.8.0` → **`4.9.0`** and `UseSenseSDK` `~> 4.7.1` → **`~> 4.8.0`**. No JavaScript API change in this package.
  - **Server step-up (round 2).** When one of your Step-up rules matches the uploaded capture, the native SDK runs one more Head Turn or Follow Dot in the same session instead of the session going to manual review.
  - **Camera-free Device Trust.** A Flow's Device Trust step now checks the device before any camera opens (attestation, emulator/root, app integrity, network) and recommends the face challenge. Older SDKs get a network-only result for that step.
  - Minor version bump because both native SDKs gain new runtime behaviour.

## [2.4.0] - 2026-09-10

### Changed
- Bumped the Android native SDK pin to **4.8.0**: `ai.usesense:sdk` `4.7.1` → **`4.8.0`**. The iOS pin stays `~> 4.7.1`. No JavaScript API change in this package.
  - **Android 4.8.0 is the first Android SDK that actually runs face mesh.** Below it the landmarker and 3D fitter were never called, so no Android session ever uploaded a `verification_package`. The UseSense backend now excludes mesh for older Android SDKs and applies your organisation's mesh integrity policy from 4.8.0.
  - When the package is omitted, Android 4.8.0 reports `verification_package_skip_reason` and the landmarker init result, so a missing package is explained instead of silent.
  - Minor version bump because Android capture now does more work per frame (MediaPipe landmarking and fitting, off the capture thread, with the upload waiting at most 5s for it).

## [2.3.9] - 2026-08-13

### Changed
- Bumped the native SDK pins to **4.7.1** on both platforms: `ai.usesense:sdk` `4.7.0` → **`4.7.1`** and `UseSenseSDK` `~> 4.7.0` → **`~> 4.7.1`**. No API or runtime change in this package.
  - **Android 4.7.1 is the release that makes Android verification work at all.** Every API call was addressed to a doubled `/v1/v1/` path, which the server rejects before reading the request body; because the signals upload carries megabytes, that rejection deadlocked instead of erroring, so the subject watched "Finalizing Enrollment" spin forever and nothing reached the server. No Android integration had ever completed a production verification. Anyone on an older pin is still affected.
  - Android 4.7.1 also un-doubles the front camera preview mirror (CameraX already mirrors it, and a manual flip on top cancelled it, so subjects turned right and saw themselves go left), and both platforms now pass the org's white-label into the capture screens rather than showing default blue on consent, loading and capture.
  - The iOS pin moves from `~> 4.7.0` to `~> 4.7.1` deliberately. `~> 4.7.0` already *permits* 4.7.1, but it also still permits 4.7.0, so a resolver could pick a build without these fixes. Raising the floor is what guarantees them.
  - Supersedes the `4.7.0` pin bump that landed without a version or changelog entry.

## [2.3.8] - 2026-08-05

### Changed
- Bumped the native SDK pins so the runner reports how the subject supplied the document: `ai.usesense:sdk` `4.6.6` → **`4.6.7`** and `UseSenseSDK` `~> 4.6.2` → **`~> 4.6.3`**. No API or runtime change in this package.
  - The server tailors document failure guidance to the capture route. "Hold the document still and wait for the camera to focus" is the right instruction for a live scan and meaningless to someone who chose an existing file: the photo already exists, and there is nothing left to hold. Below these versions the runner never said which route was taken, so the server had to guess from the step's configured capture methods, which is only decisive when a step permits exactly one.

## [2.3.7] - 2026-08-04

### Changed
- Bumped the native SDK pins so an upload that arrives incomplete is no longer reported as an outage: `ai.usesense:sdk` `4.6.5` → **`4.6.6`** and `UseSenseSDK` `~> 4.6.1` → **`~> 4.6.2`**. No API or runtime change in this package.
  - Both SDKs previously had two outcomes on a document upload failure: `provider` → "Verification is temporarily unavailable", everything else → "please retake it". A file that arrived cut short took the first path, so a subject holding a perfectly good document was told to wait out an outage that was not happening, and the retry re-sent identical bytes. The server now reports `reason: "incomplete"` and carries the instruction in `message`; neither old branch fits it, since nothing upstream is wrong and a retake changes nothing.
  - **This bump is not required to fix anything in production.** The corruption that produced those failures was server-side, is already fixed, and applies to every installed build without an update. This only improves what the subject is told when an upload genuinely is cut short.

## [2.3.6] - 2026-07-31

### Changed
- Bumped the native SDK pins to the releases that fix capture from stalling: `ai.usesense:sdk` `4.6.4` → **`4.6.5`** and `UseSenseSDK` `~> 4.6` → **`~> 4.6.1`**. The iOS constraint was widened by accident: `~> 4.6` resolves any 4.6.x, so an existing `Podfile.lock` happily stayed on 4.6.0. `~> 4.6.1` makes the fix a floor while still allowing future patches. No API or runtime change in this package.
  - **Android 4.6.5** — verification could hang forever on "Finalizing Enrollment". The Play Integrity token request had no timeout and the signal upload joined it unbounded, so a Play services call that never settled wedged the whole verification *before the first HTTP request was issued*.
  - **iOS 4.6.1** — a failed document upload tore the runner down and ejected the subject mid-flow; dismissing the scanner or photo picker cancelled the entire verification; full-resolution scans could be rejected as `payload_too_large` after the subject had already done the work.

### Fixed
- **`package-lock.json` reported the wrong package version.** It had been frozen at `2.0.0` since the 2.0 release while `package.json` advanced through 2.3.3-2.3.5, because release commits bumped `package.json` by hand and never regenerated the lock. `npm ci` installs from the lock, so anyone building from source got a package that reported the wrong version of itself. Resynced, and CI now fails on drift rather than shipping it again.

## [2.3.5] - 2026-07-10

### Fixed
- **iOS: `startVerification` / `reset` / `isInitialized` silently failed.** The Objective-C bridge (`UseSenseModule.m`) had drifted from the Swift implementation — it exported `startSession` / `getSdkVersion` / etc. (which don't exist in the Swift) and omitted the methods JS actually calls. Rewrote the bridge to mirror the Swift 1:1, so the Sessions API works on iOS.
- **New Architecture build failure.** `package.json` declared a `codegenConfig` with no accompanying codegen spec files, so building a consumer app with the New Architecture enabled failed at the C++ codegen link step (`Cannot specify link libraries for target react_codegen_RNUseSenseSpec`). Removed the inert config; the plugin now builds cleanly under both architectures via RN's legacy interop layer.

### Verified
- New Architecture support. CI now builds a fresh RN app with the New Architecture **enabled** in addition to the Old-Architecture release build. The plugin is a native bridge module run under New Arch via interop — not a native TurboModule, which isn't required.

### Changed
- Bumped the native SDK pin to `ai.usesense:sdk:4.6.4`, which drops an unused `viewBinding` that had forced `kotlin-stdlib` to 2.2.10 onto consumers. **The `kotlin-stdlib` `resolutionStrategy` force from 2.3.3 is no longer needed** — remove it. The only remaining Android requirement is `minSdkVersion 28`.

## [2.3.3] - 2026-07-09

### Fixed
- **Android was unbuildable for React Native consumers.** The native `ai.usesense:sdk` was compiled with Kotlin 2.2.10 (metadata + stdlib 2.2.0), which no current RN toolchain (RN 0.76 ships Kotlin 1.9) can read — every RN Android build failed with `Class … was compiled with an incompatible version of Kotlin`. Bumped the pin to `ai.usesense:sdk:4.6.3`, which emits Kotlin 2.0-readable metadata **and** pins its own kotlin-stdlib to 2.0.21, so RN's Kotlin 1.9 toolchain can compile against it with no consumer-side workaround.

### Changed — action required
Two settings are required in your app's `android/build.gradle` (RN 0.76+):
- **`ext { minSdkVersion = 28 }`** — the native SDK requires API 28; a lower value fails the release manifest merge.
- **Force `kotlin-stdlib` to `2.0.21`** — the SDK is built with Kotlin 2.2, and something in RN's Gradle graph resolves the stdlib up to 2.2.10, which RN's Kotlin 1.9 compiler can't read. Add:
  ```groovy
  allprojects { configurations.all { resolutionStrategy.eachDependency {
    if (requested.group == 'org.jetbrains.kotlin' && requested.name.startsWith('kotlin-stdlib')) { useVersion '2.0.21' }
  } } }
  ```

### CI
- Re-enabled the Android build job (disabled since the RN 0.73 / Kotlin incompatibility). It scaffolds a fresh RN 0.76 app, installs this plugin, and builds a **release** APK against the published SDK — the guard that would have caught the above. New Architecture is disabled in the guard (this module is old-arch).

## [2.3.2] - 2026-07-09

### Fixed
- **Android release builds failing at manifest merge on AGP 8.x** (`Namespace 'org.tensorflow.lite' is used in multiple modules and/or libraries`). Bumped the native SDK pin `ai.usesense:sdk` `4.6.0` → `4.6.1`, which upgrades TensorFlow Lite to 2.16.1 (fixing the duplicate-namespace collision between `tensorflow-lite` and its transitive `tensorflow-lite-api`) and drops the unused `tensorflow-lite-support`. Integrators no longer need a `resolutionStrategy`/`exclude` workaround. No API or runtime change.

### Changed — action required
- **Minimum Android SDK is now 28** (was declared 24). The native `ai.usesense:sdk` has required `minSdk 28` since v4.1; declaring 24 here failed a consuming app's release manifest merge against the SDK's own minSdk. **Consuming apps must set `minSdkVersion 28`.**

## [2.3.1] - 2026-06-28

### Changed

- **Pinned native SDK to 4.6.0** (iOS `~> 4.6`, Android `ai.usesense:sdk:4.6.0`).
  The Android dependency was hard-pinned to the old `4.5.0`; this bumps it to
  4.6.0 to match the iOS pod and ships the Sense rebrand footers.

## [2.2.0] - 2026-06-27

### Added

- **White-label appearance + copy.** `UseSenseFlows.runFlow` accepts optional
  `appearance` (FlowAppearance) and `copy` (FlowCopy) overrides, forwarded through
  the iOS and Android bridges to the native `UseSenseFlows.run` so the verification
  flow's look and subject-facing copy can be customised from the SDK or the dashboard.

### Changed

- **Pinned UseSenseSDK to 4.5.0** (iOS `~> 4.5`, Android `ai.usesense:sdk:4.5.0`),
  which ships the appearance/copy API the bridge calls. Earlier 4.4.x releases
  predate it.

## [2.1.1] - 2026-06-23

### Fixed

- **Android build failure.** The Android bridge (`UseSenseModule.kt`) passed
  `antispoofOnDeviceEnabled` + `liveSenseV4Enabled` to `UseSenseConfig`, but
  those params shipped only on the iOS SDK — the pinned Android SDK
  (`ai.usesense:sdk:4.3.0`) lacked them, so Android consumers failed to compile.
  Bumped the Android SDK pin to `4.4.0`, which adds both params (and on-device
  antispoof + LiveSense v4) at iOS parity, and the iOS pod pin to `~> 4.4`.

## [2.1.0] - 2026-06-16

Tracks the native SDK 4.3.0 release. Additive and backward-compatible —
existing integrations are unaffected; both new flags default to `false`.

### Added

- **`UseSenseConfig.liveSenseV4Enabled`** — opt the session into the
  LiveSense v4 capture flow (constitutive zoom-motion phase + per-frame
  capture-phase tagging + `x-usesense-sdk-version: v4` header). The org
  must also have `livesense_v4_enabled` in its server-side features map.
- **`UseSenseConfig.antispoofOnDeviceEnabled`** — opt in to the on-device
  CelebA-Spoof classifier (native loads the bundled model and attaches
  per-frame spoof probabilities to the upload). Defaults off, in which
  case the watchtower backend runs the classifier server-side.

### Changed

- Native SDK dependency bumped to `4.3.0` (iOS `UseSenseSDK ~> 4.3` via
  CocoaPods; Android `ai.usesense:sdk:4.3.0` via Maven Central). The
  example app's temporary git-branch override for the iOS SDK is removed.

## [2.0.0] - 2026-04-11

**Breaking release.** The plugin's entire JavaScript API has been
rewritten against the native SDKs' v4.x API surface, and the result
shape has been reduced to the native SDKs' redacted five-field
shape. This is a security-motivated change — see the migration
section below.

### The TL;DR

- `react-native-usesense@1.0.0` was written against the v1.x native
  SDKs and exposed `channelTrustScore`, `livenessScore`,
  `matchSenseRiskScore`, `presenceConfidence`, `reasons`,
  `ruleTriggered`, `recommendedAction`, and `sessionSignature`
  directly in the `UseSenseResult` JS object.
- The native iOS and Android SDKs were rewritten in v4.0 to
  explicitly **strip** all of those fields before returning the
  decision to the host app. The goal was to prevent reverse-
  engineering of the server-side scoring logic and to force
  access-control decisions onto the backend where they belong.
- The React Native plugin was never updated to match. `1.0.0` has
  been leaking the internal server verdict to JS the whole time —
  not because the authors wanted to, but because the plugin stayed
  pinned to `UseSenseSDK ~> 1.0` and compiled against the old
  unredacted result type.
- Bumping the iOS native dep to `~> 4.2` broke compilation because
  those pillar-score accessors no longer exist on
  `RedactedDecisionObject`. The fix required a full rewrite of the
  iOS bridge, the TypeScript types, and the example app.

### Breaking changes

#### Result shape reduced to five fields + three booleans

`UseSenseResult` is now:

```ts
interface UseSenseResult {
  sessionId: string;
  sessionType: string | null;
  identityId: string | null;
  decision: 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW';
  timestamp: string;
  isApproved: boolean;
  isRejected: boolean;
  isPendingReview: boolean;
}
```

The following fields are **removed** from the JS surface and can
only be consumed via the HMAC-signed webhook delivered to your
backend:

- `channelTrustScore`
- `livenessScore`
- `matchSenseRiskScore`
- `presenceConfidence`
- `reasons`
- `ruleTriggered`
- `recommendedAction`
- `sessionSignature`

#### Decision values are now uppercase

`'approved'` → `'APPROVE'`, `'rejected'` → `'REJECT'`,
`'manual_review'` → `'MANUAL_REVIEW'`. Matches the native SDKs
exactly — previously the plugin was lowercasing them, which was
extra friction for anyone debugging across a webhook log.

Use the new `result.isApproved` / `isRejected` / `isPendingReview`
convenience booleans instead of string-comparing `decision`.

#### API renamed: `startSession` → `startVerification`

```ts
// Before (v1.x)
const result = await UseSense.startSession({ sessionType: 'enrollment' });

// After (v2.0)
const result = await UseSense.startVerification({ sessionType: 'enrollment' });
```

The new name matches the native SDKs' `startVerification` methods
directly. No behavioural difference.

#### Removed methods

- `UseSense.cancelSession()` — the native SDKs don't expose a
  programmatic cancel. Sessions are cancelled by the user via the
  back / dismiss button in the native camera UI, which causes
  `startVerification` to reject with `USER_CANCELLED` /
  `session_cancelled`.
- `UseSense.getSessionStatus(sessionId)` — the native SDKs don't
  expose a session-status query. Poll your backend instead, which
  has full access to the session's state via the UseSense API.
- `UseSense.getSdkVersion()` — not supported by the current native
  SDK's public API.

#### `UseSenseConfig` reshaped

Several fields are removed because they don't exist on the native
SDKs' v4.x `UseSenseConfig`:

- `organizationId` — inferred from the API key by the server.
- `sessionType` (at config level) — now a per-call property of
  `VerificationRequest`.
- `identityId` (at config level) — same, per-call.
- `challengePolicy` — no longer a client-side config; the server
  decides.
- `enableAudio` — same, server-side policy.
- `timeout` — the native SDKs enforce their own timeouts.
- `metadata` (at config level) — now a per-call property of
  `VerificationRequest`.

The v2.0 config is:

```ts
interface UseSenseConfig {
  apiKey: string;
  environment?: 'sandbox' | 'production' | 'auto';
  apiEndpoint?: string;
  branding?: BrandingConfig;
}
```

#### Error codes are now uppercase strings

Previously a mix of `'camera_permission_denied'` and
`'CAMERA_PERMISSION_DENIED'`. Now always uppercase, matching the
native SDKs' `UseSenseErrorCode` enum rawValues. Bridge-specific
codes (`'session_cancelled'`, `'sdk_not_initialized'`,
`'no_view_controller'`, `'invalid_config'`) remain lowercase.

### Added

- **Native SDK deps** bumped:
  - iOS: `UseSenseSDK` `~> 1.0` → `~> 4.2` (minimum v4.2.2, which has
    the terminal-screen centering fix)
  - Android: `ai.usesense:sdk:1.0.0` → `4.2.1` (now on Maven
    Central — `mavenCentral()` is in every Android project by
    default, so no custom Maven repo declaration is needed)
- **iOS bridge rewritten** against the v4.x native SDK API. Uses the
  instance-based `UseSense(config:)` client, `startVerification(request:)`
  session pattern, and `UseSenseViewController` for presentation.
  Event subscription is set up synchronously inside `initialize` so
  there's no frame gap between `UseSense.initialize` and events
  being wired; the previous v1.x bridge didn't have this because
  iOS SDK events weren't exposed at all.
- **`UseSense.reset()`** method — clears event listeners and
  releases the native client. Useful for test teardown or when
  re-initializing with a different key.
- **`UseSense.isInitialized()`** method — returns whether the
  native plugin has an active SDK client. Useful for
  feature-flagging UI.
- **Example app rewritten** to accept the API key at runtime via a
  masked `TextInput` with show/hide toggle, a sandbox/production
  `Switch`, and `AsyncStorage` persistence across launches.
  Matches the iOS example's `@AppStorage("apiKey")` + `SecureField`
  pattern and the Android example's `SharedPreferences` pattern.
  No source editing required — clone, run, paste key, test. Adds
  `@react-native-async-storage/async-storage` as an example-only
  dep.
- **`.github/` governance files**: `CODEOWNERS`, PR template, bug
  report + feature request issue templates. Matches the layout of
  `qudusadeyemi/usesense-ios-sdk` and `qudusadeyemi/usesense-android-sdk`.
- **`CONTRIBUTING.md`** gains a "Maintainer notes" section covering
  the plugin architecture, Turbo Module vs Bridge, native SDK
  version management, release process, and the npm publish flow.

### Fixed

- **iOS bridge compilation** against the current iOS SDK (v4.x).
  Previously the bridge only compiled against `~> 1.0` because it
  referenced accessors like `useSenseResult.channelTrustScore` that
  were removed in v4.0's `RedactedDecisionObject`.
- **Android bridge** no longer passes `gatewayKey` to
  `UseSenseConfig`. The field was removed from the v4.0 native
  Android SDK when the Cloudflare Worker proxy took over gateway
  responsibilities server-side. The JS API no longer exposes the
  field; any stale callers that still pass it will have the key
  silently ignored.
- **Stale URL references** across README and INTEGRATION_GUIDE
  updated from `app.usesense.ai` to `watchtower.usesense.ai`
  (the dashboard moved in April 2026 as part of the watchtower
  consolidation).
- **Decision string values in INTEGRATION_GUIDE's production
  checklist** updated from lowercase `approved`/`rejected`/
  `manual_review` to uppercase `APPROVE`/`REJECT`/`MANUAL_REVIEW`.

### Migration guide

If you're upgrading from `react-native-usesense@1.0.0`:

1. **Replace `startSession` with `startVerification`**:
   ```diff
   - const result = await UseSense.startSession({ sessionType: 'enrollment' });
   + const result = await UseSense.startVerification({ sessionType: 'enrollment' });
   ```

2. **Uppercase decision string comparisons**:
   ```diff
   - if (result.decision === 'approved') { ... }
   + if (result.isApproved) { ... }
   ```

3. **Remove any reads of pillar scores or signature fields** from
   your JS code. If you were using them for UI feedback, consider
   using the `decision` / `isApproved` / `isRejected` /
   `isPendingReview` fields instead. If you were using them for
   access-control decisions, **you must move that logic to your
   backend** and read the pillar scores from the webhook payload
   — the client-side values were never trustworthy and should
   never have been exposed.

4. **Remove any calls to `cancelSession`, `getSessionStatus`, or
   `getSdkVersion`**. Cancellation is now user-driven through the
   native camera UI; session status comes from your backend
   querying the UseSense API; SDK version is no longer exposed.

5. **Remove any `UseSenseConfig` fields other than `apiKey`,
   `environment`, `apiEndpoint`, and `branding`**. Move
   `sessionType`, `identityId`, and `metadata` to the
   `VerificationRequest` argument of `startVerification`.

6. **Bump your `@react-native-async-storage/async-storage` peer
   dependency** if you want to use the example app's runtime
   key-input pattern.

## [1.0.0] - 2026-03-13

### Added
- Initial public release
- `UseSense.initialize()` for plugin configuration
- `UseSense.startSession()` for enrollment and authentication
- `UseSense.cancelSession()` for programmatic cancellation
- `UseSense.getSessionStatus()` for polling session state
- `UseSense.addListener()` for real-time event streaming
- `UseSense.getSdkVersion()` for native SDK version retrieval
- Three-pillar result model: `channelTrustScore`, `livenessScore`, `matchSenseRiskScore`
- Fused `presenceConfidence` score
- Full error code set with recovery guidance
- Turbo Module support (New Architecture)
- Old Architecture backward compatibility via interop layer
- Full TypeScript declarations
- iOS support via CocoaPods (UseSenseSDK dependency)
- Android support via Maven Central (ai.usesense:sdk dependency)
- npm distribution with react-native-builder-bob
- GitHub Actions CI/CD (PR checks + tagged release publishing)
- Complete example app demonstrating enrollment, authentication, and event streaming

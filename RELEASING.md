# Releasing the UseSense SDKs

Five SDKs ship together: Android (`ai.usesense:sdk`), iOS (`UseSenseSDK` +
`UseSenseMediaPipe`), web (`@usesense/web-sdk`), Flutter (`usesense_flutter`)
and React Native (`react-native-usesense`). Flutter and React Native are thin
wrappers over the native SDKs and must always pin the latest native versions.

## One batch, one update

Customers should update once per batch of work. Hold a release until every
change planned for that platform in the batch is merged, and release the
wrappers once, after the native SDKs they need are published.

## Order

1. **Native first.** Merge to `main`, check every version constant (Android:
   `gradle.properties` `sdkVersion` and `DeviceSignalCollector.SDK_VERSION`;
   iOS: both podspecs and `UseSense.version`), then push the tag `vX.Y.Z`.
   `release-android.yml` publishes to Maven Central; `release-ios.yml` builds
   the isolated MediaPipe bundle, creates the GitHub release and pushes both pods
   to CocoaPods trunk. Web: tag `vX.Y.Z` in `usesense-web-sdk` (npm).
2. **Wait for the registries.** Maven Central and the CocoaPods CDN version
   index lag the publish by minutes (the index file is cached for up to 10
   minutes). `python3 scripts/native_pins.py wait` in a wrapper waits for both.
3. **Wrappers.** Every hour, each wrapper's `bump-native-pins.yml` checks the
   registries. Once a newer native release is installable it opens (or
   refreshes) a `bot/native-pins` PR that moves every pin (Gradle, podspec,
   README, the React Native example `Podfile.lock`) to it, bumps the wrapper's
   patch version, adds a CHANGELOG line and starts CI on the branch. Merge it,
   then tag the wrapper (`release.yml`). To skip the wait, run the workflow by
   hand (Actions, Bump native SDK pins, Run workflow).

## Guards

- **`native-pins.yml`** (both wrappers): every PR, every push to `main` and
  daily, `scripts/native_pins.py check` fails if any native pin is behind the
  latest release. To ship a wrapper that intentionally lags, label the PR
  `native-pins-lag-ok`.
- Every place a wrapper names a native version is listed in `PINS` in
  `scripts/native_pins.py`. If you add another, add it there too, or the check
  reports it as missing.

## Human at Address: pins to raise in the release that ships it

> **TODO (HaA spec 8.14, SDK-42).** The address bridge (`UseSenseAddress`,
> `RNUseSenseAddress`, `pendingReason`) is merged behind a build flag because the
> native SDKs with the address module are not released. Do **not** point any pin
> at an unreleased version: every install would fail to resolve. In the release
> that ships Human at Address, raise every pin below and remove the flag, in one
> PR.
>
> Expected versions: **Android `ai.usesense:sdk` 4.17.0** and **iOS
> `UseSenseSDK` 4.15.0** (the next minors after the current pins 4.16.1 and
> 4.14.1), **React Native 2.12.0**. The real numbers follow the native
> release: if Android or iOS ships the address module under another version,
> use that version everywhere below.

Pins (wrapper pins follow native, every place; `scripts/native_pins.py` `PINS`
lists 1 to 4, so `check` fails if one is missed):

| # | Where | Now | Raise to |
|---|-------|-----|----------|
| 1 | `android/build.gradle`: the default of `useSenseNativeVersion` on the library's `implementation "ai.usesense:sdk:${rootProject.findProperty('useSenseNativeVersion') ?: '...'}"` line (the exact pin), plus a floor line in the comment above it ("4.17.0 is the floor: the address module, Human at Address") | `4.16.1` | `4.17.0` |
| 2 | `react-native-usesense.podspec`: the default of `USESENSE_NATIVE_VERSION` in `usesense_native_ios = ENV["USESENSE_NATIVE_VERSION"] \|\| "..."`, which `s.dependency "UseSenseSDK", "~> #{usesense_native_ios}"` uses, plus a floor line in the comment above it | `4.14.1` | `4.15.0` |
| 3 | `README.md`, iOS setup: "pinned to `~> ...`" | `~> 4.14.1` | `~> 4.15.0` |
| 4 | `example/ios/Podfile.lock`: `UseSenseSDK (...)`, `UseSenseMediaPipe (...)`, `UseSenseMediaPipe (= ...)`, `UseSenseSDK (~> ...)`. Regenerate, never edit: `cd example/ios && pod update UseSenseSDK UseSenseMediaPipe` | `4.14.1` | `4.15.0` |
| 5 | `package.json` `version`, and `package-lock.json` `version` and `packages[""].version` (CI fails when they differ: `npm install --package-lock-only`) | `2.10.1` | `2.12.0` |
| 6 | `CHANGELOG.md`: the release's "Native SDKs: Android `...`, iOS `~> ...`" line, and the `[Unreleased]` HaA entries moved under `[2.12.0]` | | `4.17.0` / `~> 4.15.0` |

`python3 scripts/native_pins.py bump --android 4.17.0 --ios 4.15.0` moves 1 to 3;
then regenerate 4 and run `python3 scripts/native_pins.py check`. The hourly
`bot/native-pins` PR moves the same pins but bumps only the patch version and
does not remove the flag, so do this release by hand (minor version).

The overrides `useSenseNativeVersion` (Gradle property) and
`USESENSE_NATIVE_VERSION` (pod install environment) exist only to build against
a local native candidate before release (README, "Address checks"; example
README). CI and published installs never set them, so they always build on
the defaults above. Keep the overrides after the release (they cost nothing
and serve the next candidate), but never commit a value for them.

Version mentions to keep in step (text, not pins):

- `README.md`, "Address checks (Human at Address)": the availability note naming
  Android 4.17.0 and iOS 4.15.0 and `~> 4.14.1` (drop the opt-in part, keep the
  minimums).
- `INTEGRATION_GUIDE.md`, "Address checks (Human at Address): native setup": the
  opt-in paragraph naming the same versions and `~> 4.14.1`.
- `CHANGELOG.md`, `[Unreleased]` Notes: the expected versions.
- `example/README.md` (the `4.17.0-local` example and `~> 4.14.1`),
  `example/ios/Podfile` and `example/android/gradle.properties` comments.
- Comments: `android/build.gradle` and `react-native-usesense.podspec` (the
  TODO lines above the pins), `android/src/address/java/.../AddressBridge.kt`
  ("expected Android 4.17.0 and later") and `ios/UseSenseAddressBridge.swift`
  ("expected iOS 4.15.0").
- Tests: `src/__tests__/addressNative.test.ts` asserts the default pins
  (`4.16.1`, `4.14.1`); move them with the pins.

Remove the flag in the same PR:

- **Android** (`android/usesense-address.gradle`): move
  `src/address/java/com/usesense/reactnative/address/AddressBridge.kt` into
  `src/main/java`, delete `src/addressStub`, drop the `useSenseAddress` source
  set switch, and run the configure check on every build (keep
  `useSenseAddressConfigureCheck=false` to silence it).
- **iOS** (`react-native-usesense.podspec`, `ios/UseSenseAddressBridge.swift`):
  delete the `#if USESENSE_ADDRESS` / `#else` stubs (keep the real branches) and
  the `USESENSE_ADDRESS` condition, and add the configure check script phase
  unconditionally (keep `USESENSE_ADDRESS_CHECK=0` to skip it).
- **Example**: `useSenseAddress=false` in `example/android/gradle.properties`,
  `ENV['USESENSE_ADDRESS'] ||= '0'` in `example/ios/Podfile`, and the
  "behind a build flag" paragraphs in `example/README.md` and
  `example/src/screens/AddressScreen.tsx`.
- **Tests**: `src/__tests__/addressNative.test.ts` asserts the flag (stub parity,
  the `#if USESENSE_ADDRESS` gating, the podspec condition); replace those
  assertions with "the bridge is always compiled".
- **Device test** (above): run a Flow with an address observation step on the
  A03 and an iPhone; check the run hands back `pending` /
  `awaiting_observation`, `UseSenseAddress.status()` and `open()` show the
  window, the build warning fires without the configure line, and a cold start
  (Android: force stop, iOS: background relaunch) resumes collection.

## No stored tokens

The automation uses only each run's built-in `GITHUB_TOKEN` (scoped to that
repo, expires with the run). There is no personal or cross-repo token to leak.
A PR opened with `GITHUB_TOKEN` does not start `pull_request` workflows, so the
bump run starts `ci.yml` and `native-pins.yml` on its branch with
`workflow_dispatch`; their checks show on the PR.

Publishing stays in your hands: pushing a `v*` tag is what releases each SDK.
Protect `v*` tags and `main` in every SDK repo (Settings, Rules, Rulesets) so
only maintainers can tag or merge.

## Device test before publishing (required)

Nothing is published (no tag, no registry push) until the **release candidate itself** has passed on real phones. Unit tests and CI builds are not enough. They passed for every release that later failed on a phone:

- Android 4.16.0: under R8, no face mesh, and Play services read false. The cause was missing protobuf keep rules, and real people were rejected.
- Android 4.16.0 with AGP 9: a launch crash (ML Kit registrars).
- Flutter 2.11.0: every iOS start failed under UIScene.
- Web 4.16.1: double `complete` events, and a ring that never filled.

Customers pay for every update they have to ship (store review, user upgrades), and repeated updates lost us a customer. So each platform gets **one** release, tested first.

### How
1. Build the candidate **the way a customer does**:
   - a **release** build, with R8 / minify **on** for Android;
   - the native SDK from the candidate artifact (`publishToMavenLocal` with the release version, or the podspec and xcframework zip the release will publish), not a debug build of the repo;
   - wrappers pinned to the candidate native versions.
2. Run it on a **Galaxy A03** (Android) and an **iPhone** with a production sandbox key. Run every applicable step and **check each result on the server**: decision, face mesh tier, Play services / attestation, and the Flow run state in both KV and Postgres.

| Step | What to check |
|---|---|
| Liveness, full screen, client token | Face lines show. The ring fills. APPROVE or the expected review, and the face mesh tier is `pass`. |
| Liveness, embedded, client token | As above, inside the host screen. |
| Enrolment, embedded, API key | It is an `enrollment` session and an identity is created. |
| Enrolment, full screen | As above. |
| Run a Flow that ends in review (`flw_66502aee-...`, NIN `00000000001`) | Only the Flow's "Under review" screen shows, and the run is `awaiting_review` with one `review_pending`. |
| Web, Chrome on the A03 and Safari on the iPhone (web SDK only) | The ring fills, the order matches the apps, there is no magnified first frame, and `complete` fires once. |

3. Write the results (session and run ids) in the release PR. A failure means fix, rebuild the candidate, and test again. Never publish and patch later.

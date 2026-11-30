require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "react-native-usesense"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = { :type => "Proprietary", :file => "LICENSE" }
  s.authors      = { "UseSense Technologies Ltd." => "support@usesense.ai" }
  s.source       = { :git => package["repository"]["url"], :tag => "v#{s.version}" }

  # Minimum iOS 15.0 to match the native UseSense iOS SDK's floor
  # (v4.x uses SwiftUI features that require iOS 15.0 and up).
  s.platforms    = { :ios => "15.0" }
  s.swift_version = "5.9"

  s.source_files = "ios/**/*.{swift,h,m}"

  # Human at Address (HaA spec 8.11, 8.14; SDK-41, SDK-42). The address bridge
  # calls the native `UseSenseAddress`, which only the iOS SDK release after
  # the current pin ships. Until the wrapper release that raises the pin
  # (RELEASING.md, "Human at Address"), it is compiled only when the pod is
  # installed with USESENSE_ADDRESS=1 (and a UseSenseSDK that has the module,
  # for example `pod 'UseSenseSDK', :path => ...` in the Podfile). Otherwise
  # every address call reports that no check runs here, so installs still build.
  #
  # A :path UseSenseSDK must satisfy the dependency below: CocoaPods resolves
  # one version for the whole app, and a local candidate versioned past
  # `~> <pin>` (for example 4.15.0 against `~> 4.14.1`) fails `pod install`
  # with "could not find compatible versions". Install with
  # USESENSE_NATIVE_VERSION=<candidate version> to move this constraint to
  # `~> <candidate>`. Unset (CI, every published install) it is the pin.
  usesense_address = ENV["USESENSE_ADDRESS"] == "1"
  if usesense_address
    s.pod_target_xcconfig = {
      "SWIFT_ACTIVE_COMPILATION_CONDITIONS" => "$(inherited) USESENSE_ADDRESS",
    }
    # SDK-41: warn (never fail) when the AppDelegate does not call
    # RNUseSenseAddress configureWithLaunchOptions. USESENSE_ADDRESS_CHECK=0 skips it.
    unless ENV["USESENSE_ADDRESS_CHECK"] == "0"
      s.script_phase = {
        :name => "[react-native-usesense] Check the address module is configured",
        :script => 'bash "${PODS_TARGET_SRCROOT}/ios/usesense-address-check.sh" "${PODS_ROOT}/.."',
        :execution_position => :before_compile,
        :always_out_of_date => "1",
      }
    end
  end

  # React Native dependency (supports both old and new architecture)
  install_modules_dependencies(s)

  # Native UseSense iOS SDK. Minimum 4.2.2 — earlier 4.x releases had
  # terminal-screen centering bugs, and the 1.x series used a pre-
  # redaction result type with a completely different UseSenseConfig
  # init signature. See CHANGELOG [2.0.0] for the full rewrite
  # rationale.
  # 4.6.1 raised the floor: earlier 4.6.x tore the runner down on a failed
  # document upload, ejecting the subject mid-flow, and cancelling the
  # scanner or photo picker cancelled the whole verification.
  # 4.6.2 is the floor: below it an upload that arrived incomplete was reported
  # as `provider`, so the runner told a subject holding a perfectly good
  # document that verification was "temporarily unavailable" and offered a
  # retry that re-sent identical bytes.
  # 4.6.3 is the floor: from it the runner reports whether the subject scanned
  # the document or chose a file, so failure guidance can name an action they
  # can actually take. Below it the server has to guess from the step config.
  # 4.7.0 is the floor: below it the signals upload could not complete on a
  # slow connection. Frames were encoded at the camera's full 1080x1920 with no
  # downscale, so a session put 12.9 MB on the wire, against a 30s request
  # timeout and a 120s URLSession resource timeout. A measured production
  # session uploaded at 14.6 KB/s, so the transfer was cancelled every time and
  # the subject just saw a spinner. 4.7.0 caps frames at 960, raises both
  # timeouts to 300s, gzips the metadata, and emits real upload progress.
  #
  # Note `~> 4.7.0` means >= 4.7.0, < 4.8.0. The previous `~> 4.6.3` excluded
  # 4.7.0 outright, so this pin has to be raised by hand for every native fix.
  #
  # 4.8.0 is the floor: it adds server step-up round 2 and the camera-free
  # Device Trust step. `~> 4.8.0` means >= 4.8.0, < 4.9.0.
  # 4.8.1: face-capture screens take the org brand colour; a nonce-less
  # Device Trust step no longer spins.
  # 4.9.0: code-wins branding, matching capture/result screens, watchdog fix.
  # `~> 4.9.0` means >= 4.9.0, < 4.10.0.
  # 4.11.0 is the floor: the guided capture redesign, the extra check on the
  # scan screen, the LiveSense evidence upload (EVIDENCE-v1), the covered-face
  # model (about +16 MB) and BrandingConfig.appearance / copy on every capture
  # screen (BRAND-v1). `~> 4.11.0` means >= 4.11.0, < 4.12.0.
  # 4.12.0 is the floor: step_events v2, the first move per Head Turn step
  # and Follow Dot waypoint, for the server's replay checks.
  # 4.13.0 is the floor: the headless silent device check for Your KYC
  # (UseSense.deviceCheck), bridged as deviceCheck().
  # 4.13.1 is the floor: device checks send the device telemetry (cpu_abi,
  # RAM, storage) the server scores; 4.13.0 scored them 0 on every iOS check.
  # 4.14.0 is the floor: SessionType.liveness (liveness-only sessions).
  # 4.14.1: one Flow end screen. `~> 4.14.1` means >= 4.14.1, < 4.15.0.
  # TODO(HaA, SDK-42): raise to the release with UseSenseAddress (expected
  # `~> 4.15.0`; the real number follows the native release) in the release
  # that ships Human at Address, never before it is on CocoaPods trunk. Every
  # pin: RELEASING.md, "Human at Address". USESENSE_NATIVE_VERSION overrides it
  # for a local candidate (see above).
  usesense_native_ios = ENV["USESENSE_NATIVE_VERSION"] || "4.14.1"
  s.dependency "UseSenseSDK", "~> #{usesense_native_ios}"
end

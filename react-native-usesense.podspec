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

  # Top level of ios/ only: ios/Frameworks holds the vendored frameworks, whose
  # headers must not compile as this pod's sources. (An exclude_files on
  # ios/Frameworks also strips vendored_frameworks: CocoaPods then installs
  # without the SDK and the bridge cannot find UseSenseSDK.)
  s.source_files = "ios/*.{swift,h,m}"

  # Native UseSense iOS SDK, vendored. CocoaPods Trunk is read-only from
  # 2026-12-02, so this package ships the native frameworks instead of naming
  # the UseSenseSDK pod. ios/native-ios.json is the one place the native
  # version and the sha256 of each framework zip are written
  # (scripts/native_pins.py keeps it on the latest native release). The npm
  # package carries the frameworks; a git checkout downloads and checks them
  # here. USESENSE_IOS_FRAMEWORKS=<dir of zips> uses a local release candidate.
  native_pin = File.join(__dir__, "ios", "native-ios.json")
  unless system("bash", File.join(__dir__, "ios", "fetch-ios-frameworks.sh"), native_pin, File.join(__dir__, "ios", "Frameworks"))
    raise "[react-native-usesense] could not get the UseSense iOS frameworks (see the message above)"
  end

  # Human at Address (HaA spec 8.11, 8.14; SDK-41, SDK-42) is optional.
  # UseSenseAddress links CoreLocation, MapKit and BackgroundTasks; an app that
  # does not use it must not carry it (App Store review flags location APIs
  # without location purpose strings). Install with USESENSE_ADDRESS=1 to add
  # the module and compile the address bridge; otherwise every address call
  # reports that no check runs here.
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

  s.vendored_frameworks = ["ios/Frameworks/UseSenseSDK.xcframework"] +
                          (usesense_address ? ["ios/Frameworks/UseSenseAddress.xcframework"] : [])
  s.preserve_paths = "ios/Frameworks/**/*", "ios/native-ios.json", "ios/fetch-ios-frameworks.sh"
end

#!/bin/bash
# react-native-usesense: Human at Address configure check (spec 8.11, SDK-41).
#
# Run by Xcode as a build phase of the react-native-usesense pod (see the
# podspec) when the address module is compiled in. It looks for the host app's
# AppDelegate under the iOS project directory and prints an Xcode warning when
# none calls RNUseSenseAddress configureWithLaunchOptions (or the native
# UseSenseAddress.configure(launchOptions:...)). Without that call iOS cannot
# resume an address check after a background relaunch, and Sense falls back
# to check-ins. It never fails the build.
#
# Usage: usesense-address-check.sh [ios project directory]
# Default directory: $PODS_ROOT/.. (the folder holding the Podfile).
# Silence: USESENSE_ADDRESS_CHECK=0 when running pod install.

dir="${1:-${PODS_ROOT:+$PODS_ROOT/..}}"
if [ -z "$dir" ] || [ ! -d "$dir" ]; then
  exit 0
fi

warn() {
  echo "warning: react-native-usesense: $1"
}

fix='To fix, add [RNUseSenseAddress configureWithLaunchOptions:launchOptions deepLinkScheme:@"yourscheme"]; (#import "RNUseSenseAddress.h") to application:didFinishLaunchingWithOptions: before it returns. See the react-native-usesense README, "Address checks (Human at Address)". Silence with USESENSE_ADDRESS_CHECK=0 pod install.'

delegates=()
while IFS= read -r f; do
  delegates+=("$f")
done < <(find "$dir" -maxdepth 4 \
  \( -name Pods -o -name build -o -name DerivedData -o -name node_modules -o -name '*.xcodeproj' -o -name '*.xcworkspace' \) -prune -o \
  -type f \( -name '*.m' -o -name '*.mm' -o -name '*.swift' \) -print0 2>/dev/null \
  | xargs -0 grep -l -E 'didFinishLaunchingWithOptions' 2>/dev/null)

if [ ${#delegates[@]} -eq 0 ]; then
  warn "could not find the AppDelegate (application:didFinishLaunchingWithOptions:) under $dir to check that it configures the address module. $fix"
  exit 0
fi

for f in "${delegates[@]}"; do
  if grep -q -E 'RNUseSenseAddress[[:space:]]+configureWithLaunchOptions|RNUseSenseAddress\.configure\(|UseSenseAddress\.configure\([[:space:]]*launchOptions' "$f"; then
    exit 0
  fi
done

warn "${delegates[0]#"$dir"/} does not configure the address module at launch. Without it an address check stops after iOS relaunches the app in the background, and Sense falls back to check-ins. $fix"
exit 0

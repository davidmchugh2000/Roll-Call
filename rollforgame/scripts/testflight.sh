#!/bin/bash
# Build, archive and upload Roll For Game to TestFlight.
# Usage: scripts/testflight.sh <version> <build>      e.g. scripts/testflight.sh 1.1.0 6
#        SKIP_UPLOAD=1 scripts/testflight.sh 1.1.0 6  (archive + export IPA only)
#        UPLOAD_ONLY=1 scripts/testflight.sh 1.1.0 6  (upload an archive built earlier)
# Needs: secrets.ts present, and either an App Store Connect API key (preferred) or
# Xcode signed in to the Apple ID for team LW3A67M9JB.
#
# After pulling a commit that changes icons or native packages, update ios/ first
# (this script doesn't): npm install, copy the icon sets into
# ios/RollCall/Images.xcassets and list the theme icons in
# ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES (plugins/withThemeIcons.js has the
# names), make the splash edits in plugins/withMidnightSplash.js, then pod install.
# Without the pod the "Match app icon to theme" switch is hidden.
#
# The API key keeps uploads working when Xcode's Apple ID sign-in expires
# ("Failed to Use Accounts ... missing Xcode-Token"). It lives outside the repo:
#   ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8
#   ~/.appstoreconnect/rollcall.env   with lines  ASC_KEY_ID=...  and  ASC_ISSUER_ID=...
set -euo pipefail
VERSION="${1:?version, e.g. 1.1.0}"
BUILD="${2:?build number, must be higher than the last upload}"
export LANG=en_US.UTF-8
export PATH="/Users/David/.nvm/versions/node/v20.20.0/bin:/usr/local/opt/ruby/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$APP_DIR/ios"
[ -f "$APP_DIR/secrets.ts" ] || { echo "secrets.ts missing (BGG token)"; exit 1; }

# Sign in with the App Store Connect API key when one is set up; else use Xcode's account.
AUTH=()
ASC_ENV="$HOME/.appstoreconnect/rollcall.env"
if [ -f "$ASC_ENV" ]; then
  # shellcheck disable=SC1090
  source "$ASC_ENV"
  : "${ASC_KEY_ID:?ASC_KEY_ID missing in $ASC_ENV}" "${ASC_ISSUER_ID:?ASC_ISSUER_ID missing in $ASC_ENV}"
  KEY_FILE="$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
  [ -f "$KEY_FILE" ] || { echo "API key file not found: $KEY_FILE"; exit 1; }
  AUTH=(-authenticationKeyPath "$KEY_FILE" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
  echo "Signing in with App Store Connect API key $ASC_KEY_ID"
else
  echo "No $ASC_ENV: using the Apple ID signed in to Xcode"
fi

ARCHIVE="$IOS/build/RollCall-$VERSION-$BUILD.xcarchive"
if [ "${UPLOAD_ONLY:-}" = "1" ]; then
  [ -d "$ARCHIVE" ] || { echo "No archive at $ARCHIVE"; exit 1; }
else
  # ios/ is gitignored, so the version lives in Info.plist + pbxproj, not app.json.
  /usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $VERSION" -c "Set CFBundleVersion $BUILD" "$IOS/RollCall/Info.plist"
  sed -i '' -E "s/CURRENT_PROJECT_VERSION = [^;]+;/CURRENT_PROJECT_VERSION = $BUILD;/; s/MARKETING_VERSION = [^;]+;/MARKETING_VERSION = $VERSION;/" "$IOS/RollCall.xcodeproj/project.pbxproj"
  xcodebuild -workspace "$IOS/RollCall.xcworkspace" -scheme RollCall -configuration Release \
    -destination "generic/platform=iOS" -archivePath "$ARCHIVE" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} archive
fi

DEST=upload; [ "${SKIP_UPLOAD:-}" = "1" ] && DEST=export
OPTS="$IOS/build/ExportOptions-$DEST.plist"
cat > "$OPTS" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$DEST</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>LW3A67M9JB</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>uploadSymbols</key><true/>
  <key>testFlightInternalTestingOnly</key><false/>
</dict></plist>
EOF
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist "$OPTS" \
  -exportPath "$IOS/build/export-$VERSION-$BUILD" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"}
echo "Done: $VERSION ($BUILD) -> $DEST"

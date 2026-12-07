#!/bin/bash
# Build, archive and upload Roll For Game to TestFlight.
# Usage: scripts/testflight.sh <version> <build>      e.g. scripts/testflight.sh 1.1.0 6
#        SKIP_UPLOAD=1 scripts/testflight.sh 1.1.0 6  (archive + export IPA only)
# Needs: Xcode signed in to the Apple ID for team LW3A67M9JB, secrets.ts present.
set -euo pipefail
VERSION="${1:?version, e.g. 1.1.0}"
BUILD="${2:?build number, must be higher than the last upload}"
export LANG=en_US.UTF-8
export PATH="/Users/David/.nvm/versions/node/v20.20.0/bin:/usr/local/opt/ruby/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$APP_DIR/ios"
[ -f "$APP_DIR/secrets.ts" ] || { echo "secrets.ts missing (BGG token)"; exit 1; }

# ios/ is gitignored, so the version lives in Info.plist + pbxproj, not app.json.
/usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $VERSION" -c "Set CFBundleVersion $BUILD" "$IOS/RollCall/Info.plist"
sed -i '' -E "s/CURRENT_PROJECT_VERSION = [^;]+;/CURRENT_PROJECT_VERSION = $BUILD;/; s/MARKETING_VERSION = [^;]+;/MARKETING_VERSION = $VERSION;/" "$IOS/RollCall.xcodeproj/project.pbxproj"

ARCHIVE="$IOS/build/RollCall-$VERSION-$BUILD.xcarchive"
xcodebuild -workspace "$IOS/RollCall.xcworkspace" -scheme RollCall -configuration Release \
  -destination "generic/platform=iOS" -archivePath "$ARCHIVE" -allowProvisioningUpdates archive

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
  -exportPath "$IOS/build/export-$VERSION-$BUILD" -allowProvisioningUpdates
echo "Done: $VERSION ($BUILD) -> $DEST"

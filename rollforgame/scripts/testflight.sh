#!/bin/bash
# Build, archive and upload Roll For Game to TestFlight.
# Usage: scripts/testflight.sh [options] <version> <build>   e.g. scripts/testflight.sh 1.1.0 6
#        scripts/testflight.sh --generate-ios                (make ios/ from the repo, then stop)
#        SKIP_UPLOAD=1 scripts/testflight.sh 1.1.0 6         (archive + export IPA only)
#        UPLOAD_ONLY=1 scripts/testflight.sh 1.1.0 6         (upload an archive built earlier)
# Options:
#   --beta         for TestFlight testers only: go on when check-release fails
#   --allow-dirty  go on when the build doesn't match a commit that is on GitHub
# Needs: secrets.ts present, and either an App Store Connect API key (preferred) or
# Xcode signed in to the Apple ID for team LW3A67M9JB.
#
# Nothing is built unless check-release, the type check and the tests pass.
#
# ios/ is not in git. --generate-ios makes it from app.json, plugins/ and the installed
# packages; an ios/ that is already there is moved to ios-copies/<date> first, never
# deleted. Run it again after a commit that changes app.json, plugins, assets or packages.
#
# The API key keeps uploads working when Xcode's Apple ID sign-in expires
# ("Failed to Use Accounts ... missing Xcode-Token"). It lives outside the repo:
#   ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8
#   ~/.appstoreconnect/rollcall.env   with lines  ASC_KEY_ID=...  and  ASC_ISSUER_ID=...
set -euo pipefail

stop() { echo "Stopped: $*" >&2; exit 1; }

VERSION=""; BUILD=""; BETA=""; ALLOW_DIRTY=""; GENERATE=""
for arg in "$@"; do
  case "$arg" in
    --beta) BETA=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    --generate-ios) GENERATE=1 ;;
    -*) stop "unknown option $arg" ;;
    *) if [ -z "$VERSION" ]; then VERSION="$arg"
       elif [ -z "$BUILD" ]; then BUILD="$arg"
       else stop "too many arguments: $arg"; fi ;;
  esac
done
if [ -n "$GENERATE" ]; then
  [ -z "$VERSION" ] || stop "use --generate-ios on its own, then run the script again to build"
else
  : "${VERSION:?version, e.g. 1.1.0}" "${BUILD:?build number, must be higher than the last upload}"
fi
export LANG=en_US.UTF-8
export PATH="/Users/David/.nvm/versions/node/v20.20.0/bin:/usr/local/opt/ruby/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$APP_DIR/ios"
cd "$APP_DIR"

# What ios/ is made from. A change here means ios/ has to be generated again.
IOS_SOURCES=(app.json plugins assets package.json package-lock.json)

changes() { git status --porcelain --untracked-files=normal -- "$@"; }

generate_ios() {
  local copies stamp old=""
  copies="$(dirname "$APP_DIR")/ios-copies"
  stamp="$(date +%Y-%m-%d-%H%M%S)"
  [ -d node_modules ] || stop "node_modules is missing. Run: npm ci"
  command -v pod >/dev/null || stop "CocoaPods (pod) was not found. ios/ was not touched."
  if [ -e "$IOS" ]; then
    old="$copies/$stamp"
    [ ! -e "$old" ] || stop "$old already exists. ios/ was not touched."
    mkdir -p "$copies"
    mv "$IOS" "$old"
    echo "Moved the old ios/ to $old"
  fi
  if ! CI=1 npx --no -- expo prebuild --platform ios --no-install; then
    if [ -e "$IOS" ]; then mkdir -p "$copies"; mv "$IOS" "$copies/$stamp-failed"; fi
    if [ -n "$old" ]; then mv "$old" "$IOS"; fi
    stop "the iOS project could not be generated. ios/ is as it was before."
  fi
  # Lets a later build see whether ios/ is still up to date with the repo.
  if [ -z "$(changes "${IOS_SOURCES[@]}")" ]; then git rev-parse HEAD > "$IOS/generated-from"; fi
  (cd "$IOS" && pod install) || stop "ios/ was generated, but pod install failed. Fix that and run it again in ios/.${old:+ The old project is in $old}"
  echo "Done: ios/ was generated from the repo."
  if [ -n "$old" ]; then
    echo "To go back: move ios/ away and move $old to ios. Delete the copy once a new build works."
  fi
}

if [ -n "$GENERATE" ]; then generate_ios; exit 0; fi

# Stops when the build would not match a commit on GitHub, unless --allow-dirty was given.
mismatch() {
  [ -n "$ALLOW_DIRTY" ] || stop "$1 To go on anyway, add --allow-dirty."
  echo "Warning (--allow-dirty): $1"
}

NAME=""
for workspace in "$IOS"/*.xcworkspace; do
  [ -d "$workspace" ] || continue
  [ -z "$NAME" ] || stop "there is more than one .xcworkspace in ios/"
  NAME="$(basename "$workspace" .xcworkspace)"
done
[ -n "$NAME" ] || stop "there is no .xcworkspace in ios/. Make one with: scripts/testflight.sh --generate-ios"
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

ARCHIVE="$IOS/build/$NAME-$VERSION-$BUILD.xcarchive"
RECORD="$IOS/build/$NAME-$VERSION-$BUILD.commit"
if [ "${UPLOAD_ONLY:-}" = "1" ]; then
  [ -d "$ARCHIVE" ] || { echo "No archive at $ARCHIVE"; exit 1; }
  COMMIT="$(cat "$RECORD" 2>/dev/null || true)"
  case "$COMMIT" in
    "") COMMIT="unknown"; mismatch "it is not known which commit this archive was built from." ;;
    *" "*) mismatch "this archive was built with changes that are not committed." ;;
  esac
else
  APP_VERSION="$(node -p "require('./app.json').expo.version")"
  [ "$VERSION" = "$APP_VERSION" ] || stop "the version in app.json is $APP_VERSION, not $VERSION. Settings shows the one in app.json, so change it there first."
  COMMIT="$(git rev-parse HEAD)"
  CHANGES="$(changes ..)"
  if [ -n "$CHANGES" ]; then
    echo "$CHANGES"
    mismatch "these changes are not committed."
    COMMIT="$COMMIT (with changes that are not committed)"
  fi
  if [ ! -f "$IOS/generated-from" ]; then
    echo "Note: this ios/ was not made by --generate-ios from a commit, so it may differ from the repo."
  elif ! git diff --quiet "$(cat "$IOS/generated-from")" HEAD -- "${IOS_SOURCES[@]}"; then
    mismatch "app.json, plugins, assets or packages changed since ios/ was generated. Run: scripts/testflight.sh --generate-ios"
  fi
fi
if [ "$COMMIT" != "unknown" ] && [ -z "$(git branch -r --contains "${COMMIT%% *}")" ]; then
  mismatch "commit ${COMMIT%% *} is not pushed to GitHub."
fi
echo "Roll For Game $VERSION ($BUILD), commit $COMMIT"

if [ "${UPLOAD_ONLY:-}" != "1" ]; then
  if ! node scripts/check-release.js; then
    [ -n "$BETA" ] || stop "the release checks failed, see above. Nothing was built. For a TestFlight build that does not go to the App Store, add --beta."
    echo "Going on for TestFlight testers only (--beta)."
  fi
  echo "Type check..."
  npx --no -- tsc --noEmit --pretty false || stop "the type check failed, see above. Nothing was built."
  echo "Tests..."
  npx --no -- jest --ci --testTimeout 30000 || stop "the tests failed, see above. Nothing was built."

  # An archive counts as built from a commit only once the build is through and nothing changed meanwhile.
  mkdir -p "$IOS/build"
  : > "$RECORD"
  # ios/ is gitignored, so the version and build number are set in Info.plist + pbxproj.
  /usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $VERSION" -c "Set CFBundleVersion $BUILD" "$IOS/$NAME/Info.plist"
  sed -i '' -E "s/CURRENT_PROJECT_VERSION = [^;]+;/CURRENT_PROJECT_VERSION = $BUILD;/; s/MARKETING_VERSION = [^;]+;/MARKETING_VERSION = $VERSION;/" "$IOS/$NAME.xcodeproj/project.pbxproj"
  xcodebuild -workspace "$IOS/$NAME.xcworkspace" -scheme "$NAME" -configuration Release \
    -destination "generic/platform=iOS" -archivePath "$ARCHIVE" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} archive
  if [ "$(git rev-parse HEAD)" != "${COMMIT%% *}" ] || [ "$(changes ..)" != "$CHANGES" ]; then
    mismatch "files in the repo changed during the build."
    COMMIT="${COMMIT%% *} (with changes that are not committed)"
  fi
  echo "$COMMIT" > "$RECORD"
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
echo "Done: $VERSION ($BUILD), commit $COMMIT -> $DEST"

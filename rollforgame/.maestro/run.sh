#!/usr/bin/env bash
# Installs the APK on a running emulator and taps through it:
#   bash rollforgame/.maestro/run.sh app.apk results-folder
# Works on an emulator without Google Play only, because it needs root there.
set -euo pipefail

APP=com.rollforgame.app
FLOWS=$(cd "$(dirname "$0")" && pwd)
APK=$(realpath "$1")
mkdir -p "$2"
cd "$2"

# Another app being slow must not cover this one with a dialog.
adb shell settings put global hide_error_dialogs 1
adb root
adb wait-for-device
adb install -r "$APK"
adb logcat -c
# Whatever happens, leave the log and the screenshots where they are easy to find.
finish() {
  adb logcat -d > logcat.txt || true
  find debug -name '*.png' -exec mv {} . \; || true
}
trap finish EXIT

# A video of a cold start, to see the splash screen. Not worth failing for.
adb shell screenrecord --time-limit 15 /sdcard/start.mp4 &
sleep 2
adb shell monkey -p "$APP" -c android.intent.category.LAUNCHER 1 > /dev/null
wait $! || true
adb pull /sdcard/start.mp4 cold-start.mp4 || true

maestro test --debug-output debug/smoke "$FLOWS/smoke.yaml"

# Mechanisms come from BGG, which the dummy token can't reach. So give the app
# a few games that have them, as if they had been added by hand.
adb shell am force-stop "$APP"
db=/data/data/$APP/databases/RKStorage
adb shell sqlite3 "$db" < "$FLOWS/games.sql"
rc=0; maestro test --debug-output debug/games "$FLOWS/games.yaml" || rc=1
maestro test --debug-output debug/explore "$FLOWS/explore.yaml" || true
adb shell settings put system font_scale 1.5
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
sleep 3
maestro test --debug-output debug/explore2 "$FLOWS/explore2.yaml" || true
[ $rc = 0 ]

if adb logcat -d | grep -A 20 "FATAL EXCEPTION" | grep "$APP"; then
  echo "The app crashed: see logcat.txt"
  exit 1
fi

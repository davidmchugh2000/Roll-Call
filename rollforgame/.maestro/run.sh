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

# Right after booting, the connection can drop once.
for _ in 1 2 3 4 5; do adb root && break; sleep 3; done
adb wait-for-device
# A new emulator's home screen is often "not responding" at first, and that
# dialog would cover the app. Give it time, then restart the home screen.
sleep 20
adb shell am force-stop com.google.android.apps.nexuslauncher
adb install -r "$APK"
adb logcat -c
# Whatever happens, leave the log and the screenshots where they are easy to find.
finish() {
  status=$?
  adb logcat -d > logcat.txt || true
  find debug -name '*.png' -exec mv {} . \; || true
  if [ $status != 0 ]; then
    echo "What the phone logged about the app:"
    grep -E "AndroidRuntime|ReactNativeJS|Fatal signal|ANR in|lowmemorykiller|ActivityTaskManager.*$APP" logcat.txt | tail -60 || true
  fi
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
maestro test --debug-output debug/games "$FLOWS/games.yaml"

if adb logcat -d | grep -A 20 "FATAL EXCEPTION" | grep "$APP"; then
  echo "The app crashed: see logcat.txt"
  exit 1
fi

#!/usr/bin/env bash
# Install and launch the trial APK on a disposable emulator, with no user data.
set -euo pipefail
apk="$1"
pkg=io.github.tkwebse.sonaris.trial
adb install "$apk"
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
for i in $(seq 1 30); do
  if adb shell pidof "$pkg" >/dev/null 2>&1; then break; fi
  sleep 2
done
sleep 15
adb shell pidof "$pkg"
adb shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp" | grep -q "$pkg"
if adb logcat -d -b crash | grep -q "$pkg"; then adb logcat -d -b crash | tail -40; exit 1; fi
adb exec-out screencap -p > home.png
test "$(stat -c %s home.png)" -gt 10000
echo "launched $pkg"

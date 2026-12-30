set -u
adb reverse tcp:8000 tcp:8000
adb install -r -g apk/debug/app-debug.apk && adb install -r -g apk/androidTest/debug/app-debug-androidTest.apk
mkdir -p out; bad=0
run() {
  [ "${2:-}" = keep ] || adb shell pm clear me.aresa.chat
  adb shell rm -rf /sdcard/Android/data/me.aresa.chat/files/shots
  email="phone-$(date +%s%3N)+clerk_test@example.com"; echo "$email" > /tmp/person-email
  adb logcat -c
  adb shell am instrument -w -e class "me.aresa.chat.PhoneWalk#$1" -e email "$email" me.aresa.chat.test/androidx.test.runner.AndroidJUnitRunner > "out/$1.txt" 2>&1
  adb logcat -d > "out/$1.log"; adb pull /sdcard/Android/data/me.aresa.chat/files/shots "out/$1" > /dev/null 2>&1
  # pageLeft and forksLeft end by killing the app.
  if grep -q "^OK" "out/$1.txt" || { [ "${3:-}" = dies ] && grep -q "Process crashed" "out/$1.txt" && ! grep -q "Exception" "out/$1.txt"; }; then echo "ok $1"; else echo "FAILED $1"; grep -m3 -E "Exception|Error" "out/$1.txt"; bad=1; fi
}
run access; run pageAfterPage; run pageOut; run pageLeft clear dies; run pageNext keep; run chatFromPage; run tasks; run forksLeft clear dies; run forksNext keep; run walk
exit $bad

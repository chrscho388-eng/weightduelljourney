mkdir -p probe-out; adb logcat -G 16M
adb install android/app/build/outputs/apk/debug/app-debug.apk
adb shell appwidget grantbind --package de.weightplan.app --user 0
adb shell am start -W -n de.weightplan.app/.WidgetProbe; sleep 5; adb exec-out screencap -p > probe-out/leer.png
adb shell am force-stop de.weightplan.app; adb shell am start -W -n de.weightplan.app/.WidgetProbe --ez data true; sleep 5; adb exec-out screencap -p > probe-out/hell.png
# background refresh with the app closed: seed the page's storage, run the planned job, then tap the symbol
P=de.weightplan.app
data() { adb shell run-as $P cat shared_prefs/widget.xml | sed 's/&quot;/"/g'; }
adb shell cmd uimode night yes; sleep 12; adb exec-out screencap -p > probe-out/dunkel.png
adb shell dumpsys jobscheduler | grep -A12 "WidgetSync" | head -40 > probe-out/jobs.txt
adb shell am force-stop $P; adb shell am start -W -n $P/.WidgetProbe --ez seed true; sleep 12
adb shell am start -W -n $P/.WidgetProbe; adb shell am start -n $P/.WidgetProbe -f 0x10008000; sleep 6
adb shell cmd jobscheduler run -f $P 41; sleep 20; data > probe-out/d1.txt
adb shell uiautomator dump /sdcard/ui.xml > /dev/null; adb shell cat /sdcard/ui.xml > probe-out/ui.xml
B=$(grep -o 'content-desc="Aktualisieren"[^>]*bounds="[^"]*"' probe-out/ui.xml | head -1 | grep -o '\[[0-9,]*\]\[[0-9,]*\]'); read X1 Y1 X2 Y2 <<< "$(echo "$B" | tr -c '0-9' ' ')"
echo "::notice::Symbol bei $B"
adb shell input tap $(( (X1 + X2) / 2 )) $(( (Y1 + Y2) / 2 )); sleep 15; data > probe-out/d2.txt; adb exec-out screencap -p > probe-out/sync.png
adb logcat -d -s PROBE:* AndroidRuntime:* AppWidgetHostView:* chromium:* | tee probe-out/log.txt
# the run fails when the widget was not bound, could not be shown, or its colours are missing in a picture
trap 'echo "::error::Zeile $LINENO: $BASH_COMMAND | $(grep -A6 "FATAL\|PROBE\|inflating" probe-out/log.txt | cut -c1-160 | head -9 | tr "\n" "~")"' ERR
set -eE
test "$(grep -c 'bind true' probe-out/log.txt || true)" -ge 4
! grep -qi "error inflating\|FATAL EXCEPTION\|couldn't add widget\|updateAppWidget couldn't" probe-out/log.txt
pip install -q pillow --break-system-packages
python3 - <<'P'
from PIL import Image
def n(f, c):
    im = Image.open(f"probe-out/{f}.png").convert("RGB"); w = [int(c[i:i+2], 16) for i in (0, 2, 4)]
    return sum(1 for p in im.getdata() if all(abs(a - b) < 6 for a, b in zip(p, w)))
r = {k: n(*k) for k in [("leer", "FFFFFF"), ("leer", "2E6A4E"), ("hell", "FFFFFF"), ("hell", "2E6A4E"), ("hell", "B42318"), ("dunkel", "1C221E"), ("dunkel", "6CC296"), ("dunkel", "F08A7E"), ("dunkel", "FFFFFF")]}
print("::notice::Farben " + str(r))
assert r["leer", "FFFFFF"] > 200000 and r["leer", "2E6A4E"] < 200, "empty state"
assert r["hell", "FFFFFF"] > 200000 and r["hell", "2E6A4E"] > 20000 and r["hell", "B42318"] > 1000, "light"
assert r["dunkel", "1C221E"] > 200000 and r["dunkel", "6CC296"] > 20000 and r["dunkel", "F08A7E"] > 1000 and r["dunkel", "FFFFFF"] < 20000, "dark"
P
grep -q "seeded" probe-out/log.txt || { echo "::error::nicht befüllt"; exit 1; }
cat probe-out/d1.txt probe-out/d2.txt probe-out/jobs.txt
grep -q '"kin":1[2-9]' probe-out/d1.txt || { echo "::error::Hintergrundlauf liefert keine Werte: $(tr -d '\n' < probe-out/d1.txt | cut -c1-600)"; exit 1; }
A1=$(grep -o '"at":[0-9]*' probe-out/d1.txt); A2=$(grep -o '"at":[0-9]*' probe-out/d2.txt)
[ "$A1" != "$A2" ] || { echo "::error::Tippen auf das Symbol aktualisiert nicht ($A1)"; exit 1; }
echo "::notice::Hintergrundlauf und Symbol in Ordnung: $(tr -d '\n' < probe-out/d2.txt | cut -c1-600)"

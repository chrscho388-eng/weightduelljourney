mkdir -p probe-out
adb install android/app/build/outputs/apk/debug/app-debug.apk
adb shell appwidget grantbind --package de.weightplan.app --user 0
adb shell am start -W -n de.weightplan.app/.WidgetProbe; sleep 5; adb exec-out screencap -p > probe-out/leer.png
adb shell am force-stop de.weightplan.app; adb shell am start -W -n de.weightplan.app/.WidgetProbe --ez data true; sleep 5; adb exec-out screencap -p > probe-out/hell.png
adb shell cmd uimode night yes; sleep 4; adb exec-out screencap -p > probe-out/dunkel.png
adb logcat -d | grep -i "PROBE\|AppWidgetHostView\|AndroidRuntime" | tail -60 | tee probe-out/log.txt
# the run fails when the widget was not bound, could not be shown, or its colours are missing in a picture
set -e
test "$(grep -c 'bind true' probe-out/log.txt)" -ge 4
! grep -qi "error inflating\|FATAL EXCEPTION\|couldn't add widget\|updateAppWidget couldn't" probe-out/log.txt
pip install -q pillow --break-system-packages
python3 - <<'P'
from PIL import Image
def n(f, c):
    im = Image.open(f"probe-out/{f}.png").convert("RGB"); w = [int(c[i:i+2], 16) for i in (0, 2, 4)]
    return sum(1 for p in im.getdata() if all(abs(a - b) < 6 for a, b in zip(p, w)))
r = {k: n(*k) for k in [("leer", "FFFFFF"), ("leer", "2E6A4E"), ("hell", "FFFFFF"), ("hell", "2E6A4E"), ("hell", "B42318"), ("dunkel", "1C221E"), ("dunkel", "6CC296"), ("dunkel", "F08A7E"), ("dunkel", "FFFFFF")]}
print(r)
assert r["leer", "FFFFFF"] > 200000 and r["leer", "2E6A4E"] < 200, "empty state"
assert r["hell", "FFFFFF"] > 200000 and r["hell", "2E6A4E"] > 20000 and r["hell", "B42318"] > 1000, "light"
assert r["dunkel", "1C221E"] > 200000 and r["dunkel", "6CC296"] > 20000 and r["dunkel", "F08A7E"] > 1000 and r["dunkel", "FFFFFF"] < 20000, "dark"
P

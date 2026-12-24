mkdir -p probe-out
adb install android/app/build/outputs/apk/debug/app-debug.apk
adb shell appwidget grantbind --package de.weightplan.app --user 0
adb shell am start -W -n de.weightplan.app/.WidgetProbe; sleep 5; adb exec-out screencap -p > probe-out/leer.png
adb shell am force-stop de.weightplan.app; adb shell am start -W -n de.weightplan.app/.WidgetProbe --ez data true; sleep 5; adb exec-out screencap -p > probe-out/hell.png
adb shell cmd uimode night yes; sleep 4; adb exec-out screencap -p > probe-out/dunkel.png
adb logcat -d | grep -i "PROBE\|AppWidgetHostView\|AndroidRuntime" | tail -60 | tee probe-out/log.txt

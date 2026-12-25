package de.weightplan.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Iterator;
import java.util.Locale;

/**
 * Steps from the phone's own step counter (TYPE_STEP_COUNTER: steps since the last restart).
 * Each reading adds the difference to the previous reading to the day it happens on; an alarm
 * shortly before midnight closes the day. After a restart the counter starts at 0 again: the
 * new value then counts as the difference. Nothing before the first reading is counted.
 */
final class PhoneSteps {
    static final String PREFS = "phonesteps";
    static final String ACTION = "de.weightplan.app.STEPS";

    private PhoneSteps() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean on(Context ctx) {
        return prefs(ctx).getBoolean("on", false);
    }

    static boolean allowed(Context ctx) {
        return Build.VERSION.SDK_INT < 29 || ctx.checkSelfPermission("android.permission.ACTIVITY_RECOGNITION") == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasSensor(Context ctx) {
        SensorManager sm = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        return sm != null && sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null;
    }

    /** Stored steps per day, e.g. {"2026-12-06":5321}. */
    static String days(Context ctx) {
        return prefs(ctx).getString("days", "{}");
    }

    /** Short state for the settings page. */
    static String info(Context ctx) {
        if (!hasSensor(ctx)) return "Dieses Handy hat keinen Schrittzähler.";
        if (!allowed(ctx)) return "Berechtigung „Körperliche Aktivität“ fehlt: Schalter aus- und wieder einschalten oder in den Android-Einstellungen der App erlauben.";
        try {
            long n = new JSONObject(days(ctx)).optLong(ReminderReceiver.today(), 0);
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            boolean exact = Build.VERSION.SDK_INT < 31 || (am != null && am.canScheduleExactAlarms());
            return "Aktiv, heute bisher " + n + " Schritte vom Handy." + (exact ? "" : " Exakte Wecker sind nicht erlaubt: die Ablesungen am Abend können sich verschieben.");
        } catch (Exception e) {
            return "Aktiv.";
        }
    }

    /** The last readings, newest last: [{"t":"2026-12-12 10:51","day":"2026-12-12","n":1654,"src":"app"}]. */
    static String log(Context ctx) {
        return prefs(ctx).getString("log", "[]");
    }

    /** Reads the counter once (or gives up after 8 s) and then runs done on the main thread; src names the trigger for the log. */
    static void read(Context ctx, String date, Runnable done) {
        read(ctx, date, date == null ? "app" : "abend", done);
    }

    static void read(Context ctx, String date, String src, Runnable done) {
        final Context app = ctx.getApplicationContext();
        final Handler h = new Handler(Looper.getMainLooper());
        final SensorManager sm = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
        final Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (s == null || !allowed(app)) { h.post(done); return; }
        final boolean[] fin = {false};
        final SensorEventListener l = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent e) {
                if (fin[0]) return;
                fin[0] = true;
                sm.unregisterListener(this);
                record(app, (long) e.values[0], date, src);
                done.run();
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {}
        };
        h.post(() -> {
            try {
                sm.registerListener(l, s, SensorManager.SENSOR_DELAY_NORMAL, h);
            } catch (Exception e) {
                fin[0] = true;
                done.run();
            }
        });
        h.postDelayed(() -> { if (!fin[0]) { fin[0] = true; sm.unregisterListener(l); done.run(); } }, 8000);
    }

    private static synchronized void record(Context ctx, long counter, String date, String src) {
        SharedPreferences p = prefs(ctx);
        long last = p.getLong("last", -1);
        long boot = System.currentTimeMillis() - SystemClock.elapsedRealtime();
        boolean restarted = Math.abs(boot - p.getLong("boot", boot)) > 120000 || counter < last;
        long delta;
        if (last < 0) delta = 0;                  // first reading: counting starts now
        else if (restarted) delta = counter;      // the counter began at 0 again
        else delta = counter - last;
        if (delta < 0 || delta > 100000) delta = 0;
        String d = date != null ? date : ReminderReceiver.today();
        try {
            JSONObject days = new JSONObject(days(ctx));
            days.put(d, days.optLong(d, 0) + delta);
            // keep 60 days
            Calendar c = Calendar.getInstance();
            c.add(Calendar.DAY_OF_YEAR, -60);
            String min = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(c.getTime());
            for (Iterator<String> it = days.keys(); it.hasNext(); ) if (it.next().compareTo(min) < 0) it.remove();
            JSONArray log = new JSONArray(log(ctx));
            // readings for the widget come every half hour and would push the others out of the log
            if (!"widget".equals(src)) log.put(new JSONObject().put("t", new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).format(Calendar.getInstance().getTime()))
                    .put("day", d).put("n", delta).put("src", src + (restarted && last >= 0 ? ", nach Neustart" : "")));
            JSONArray keep = new JSONArray();
            for (int k = Math.max(0, log.length() - 40); k < log.length(); k++) keep.put(log.get(k));
            p.edit().putLong("last", counter).putLong("boot", boot).putString("days", days.toString()).putString("log", keep.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    /** Date for an alarm reading: a reading in the first half hour after midnight still belongs to the day before. */
    static String alarmDate() {
        Calendar c = Calendar.getInstance();
        if (c.get(Calendar.HOUR_OF_DAY) == 0 && c.get(Calendar.MINUTE) < 30) c.add(Calendar.DAY_OF_YEAR, -1);
        return new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(c.getTime());
    }

    // evening readings: if one is skipped, the next one still closes the day (00:05 counts for the day before, see alarmDate)
    private static final int[][] TIMES = {{22, 0}, {23, 0}, {23, 55}, {0, 5}};

    /** Plans the next evening reading as an exact alarm (or cancels it when the feature is off). */
    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(ctx, ReminderReceiver.class).setAction(ACTION);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 20, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        if (!on(ctx)) return;
        long now = System.currentTimeMillis(), best = Long.MAX_VALUE;
        for (int[] hm : TIMES) {
            Calendar at = Calendar.getInstance();
            at.set(Calendar.HOUR_OF_DAY, hm[0]);
            at.set(Calendar.MINUTE, hm[1]);
            at.set(Calendar.SECOND, 0);
            at.set(Calendar.MILLISECOND, 0);
            if (at.getTimeInMillis() <= now + 1000) at.add(Calendar.DAY_OF_YEAR, 1);
            best = Math.min(best, at.getTimeInMillis());
        }
        // an exact alarm also fires in Doze; without the permission Android may move it by hours (12.12.: 23:52 never came)
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, best, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, best, pi);
    }
}

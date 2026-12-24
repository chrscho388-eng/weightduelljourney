package de.weightplan.app;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * Draws the content of the home screen widget: today's numbers on the left, one balance bar per day of the
 * balance week on the right. Everything is in dp; the caller scales the canvas.
 * Data (from the page): {"date","at","kin","out","target","std","days":[{"d":"2026-12-22","l":"Di","bal":-900 or null}, ... 7]}.
 */
final class WidgetDrawing {
    private static final Typeface BOLD = Typeface.create("sans-serif-condensed", Typeface.BOLD);
    private static final Typeface TEXT = Typeface.create("sans-serif-condensed", Typeface.NORMAL);

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int fg, muted, line, good, bad;

    private WidgetDrawing(Canvas c, boolean dark) {
        this.c = c;
        fg = dark ? 0xFFE6EAE4 : 0xFF1C221E;
        muted = dark ? 0xFF9AA59D : 0xFF5F6A62;
        line = dark ? 0xFF323A35 : 0xFFDCDFD5;
        good = dark ? 0xFF6CC296 : 0xFF2E6A4E;
        bad = dark ? 0xFFF08A7E : 0xFFB42318;
    }

    static void draw(Canvas c, float w, float h, JSONObject data, String today, boolean dark) {
        new WidgetDrawing(c, dark).all(w, h, data, today);
    }

    private void all(float w, float h, JSONObject data, String today) {
        float pad = 14, s = Math.max(.5f, Math.min(1.35f, Math.min((h - 2 * pad) / 116f, w / 230f)));
        if (data == null) {
            text("Weightplan einmal öffnen,", pad, h / 2 - 3, 14, fg, TEXT, Paint.Align.LEFT, w - 2 * pad);
            text("dann erscheinen hier deine Werte.", pad, h / 2 + 15, 14, muted, TEXT, Paint.Align.LEFT, w - 2 * pad);
            return;
        }
        float leftW = Math.min(150 * s, (w - 2 * pad) * .44f), gap = Math.min(22, w * .05f);
        today(pad, pad, leftW, h - 2 * pad, s, data, today);
        week(pad + leftW + gap, pad, w - pad, h - pad, s, data, today);
    }

    private void today(float x, float y, float w, float h, float s, JSONObject o, String today) {
        // a new day has begun and the app was not opened yet: nothing eaten so far, burn and balance are not known
        boolean fresh = today.equals(o.optString("date"));
        int kin = fresh ? o.optInt("kin") : 0, target = fresh ? o.optInt("target", 2000) : o.optInt("std", 2000), out = o.optInt("out");
        y += Math.max(0, (h - 116 * s) / 2);
        text("HEUTE", x, y + 10 * s, 11 * s, muted, BOLD, Paint.Align.LEFT, w * .4f);
        String at = stamp(o, today); // how old the numbers are
        if (at != null) text(at, x + w, y + 10 * s, 11 * s, muted, TEXT, Paint.Align.RIGHT, w * .58f);
        text(num(kin), x, y + 41 * s, 34 * s, fg, BOLD, Paint.Align.LEFT, w);
        text("von " + num(target) + " kcal", x, y + 57 * s, 13 * s, muted, TEXT, Paint.Align.LEFT, w);
        float by = y + 65 * s, bh = 6 * s;
        p.setColor(line); c.drawRoundRect(new RectF(x, by, x + w, by + bh), bh / 2, bh / 2, p);
        float part = target > 0 ? Math.min(1, kin / (float) target) : 0;
        if (part > 0) { p.setColor(kin > target ? bad : good); c.drawRoundRect(new RectF(x, by, x + Math.max(bh, w * part), by + bh), bh / 2, bh / 2, p); }
        row("Verbrauch", fresh ? num(out) : "–", x, y + 92 * s, w, s, fg);
        row("Bilanz", fresh ? signed(kin - out) : "–", x, y + 111 * s, w, s, !fresh ? fg : kin > out ? bad : good);
    }

    private void row(String label, String value, float x, float y, float w, float s, int color) {
        text(label, x, y, 13 * s, muted, TEXT, Paint.Align.LEFT, w * .56f);
        text(value, x + w, y, 15 * s, color, BOLD, Paint.Align.RIGHT, w * .42f);
    }

    private void week(float l, float t, float r, float b, float s, JSONObject o, String today) {
        JSONArray days = o.optJSONArray("days");
        if (days == null || days.length() == 0) return;
        int n = days.length();
        // past the last day of the stored week: the new week starts empty
        boolean over = today.compareTo(days.optJSONObject(n - 1).optString("d")) > 0;
        double sum = 0, lo = 0, hi = 0; int cnt = 0;
        Double[] v = new Double[n];
        for (int i = 0; i < n; i++) {
            JSONObject d = days.optJSONObject(i);
            if (over || d.isNull("bal")) continue;
            v[i] = d.optDouble("bal");
            lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]);
            if (d.optString("d").compareTo(today) < 0) { sum += v[i]; cnt++; } // a running day does not count, as in the app
        }
        float w = r - l, band = w / n, fs = 11 * s;
        boolean values = band >= 21;
        text("WOCHE", l, t + 10 * s, fs, muted, BOLD, Paint.Align.LEFT, w * .4f);
        String avg = cnt == 0 ? "Ø –" : "Ø " + signed(Math.round(sum / cnt / 5) * 5) + (w > 130 ? " kcal" : "");
        text(avg, r, t + 10 * s, 13 * s, cnt == 0 ? muted : sum > 0 ? bad : good, BOLD, Paint.Align.RIGHT, w * .58f);

        float vs = Math.min(10.5f * s, band * .42f); // one size for all values, so that the longest one fits
        if (values) for (Double x : v) if (x != null) {
            p.setTypeface(TEXT); p.setTextSize(vs);
            float tw = p.measureText(signed(Math.round(x / 5) * 5)); if (tw > band - 1) vs *= (band - 1) / tw;
        }
        float labels = b - 1, top = t + 17 * s, bottom = b - 14 * s, room = values ? vs + 3 : 1;
        // room for a value only on the sides that have bars
        float a = top + (hi > 0 ? room : 1), z = bottom - (lo < 0 ? room : 1);
        double span = hi - lo; if (span < 500) { lo = hi > 0 ? lo : -500; span = Math.max(500, hi - lo); }
        float zero = (float) (a + hi / span * (z - a)), k = (float) ((z - a) / span), bw = Math.min(26, band * .66f);
        p.setColor(muted); p.setStrokeWidth(1); c.drawLine(l, zero, r, zero, p);
        for (int i = 0; i < n; i++) {
            JSONObject d = days.optJSONObject(i);
            float cx = l + band * (i + .5f);
            boolean now = !over ? d.optString("d").equals(today) : d.optString("l").equals(weekday(today));
            text(d.optString("l"), cx, labels, fs, now ? fg : muted, now ? BOLD : TEXT, Paint.Align.CENTER, band);
            if (v[i] == null) continue;
            boolean plus = v[i] > 0;
            float len = Math.max(1.5f, (float) Math.abs(v[i]) * k), rad = Math.min(3, len / 2);
            p.setColor(plus ? bad : good); p.setAlpha(now ? 140 : 255); // the running day is paler
            c.drawRoundRect(plus ? new RectF(cx - bw / 2, zero - len, cx + bw / 2, zero) : new RectF(cx - bw / 2, zero, cx + bw / 2, zero + len), rad, rad, p);
            p.setAlpha(255);
            if (values) text(signed(Math.round(v[i] / 5) * 5), cx, plus ? zero - len - 3 : zero + len + vs, vs, fg, TEXT, Paint.Align.CENTER, band - 1);
        }
    }

    /** Draws one line of text; it gets smaller when it is wider than max. */
    private void text(String t, float x, float y, float size, int color, Typeface f, Paint.Align align, float max) {
        p.setTypeface(f); p.setTextAlign(align); p.setColor(color); p.setTextSize(size);
        float w = p.measureText(t); if (w > max && w > 0) p.setTextSize(size * max / w);
        c.drawText(t, x, y, p);
    }

    static String num(long n) { return String.format(Locale.GERMANY, "%,d", n); }

    static String signed(long n) { return n == 0 ? "0" : (n > 0 ? "+" : "−") + num(Math.abs(n)); }

    private static String weekday(String day) {
        try {
            Calendar k = Calendar.getInstance();
            k.setTime(new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(day));
            return new String[]{"So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"}[k.get(Calendar.DAY_OF_WEEK) - 1];
        } catch (Exception e) { return ""; }
    }

    private static String stamp(JSONObject o, String today) {
        long at = o.optLong("at"); if (at <= 0) return null;
        boolean same = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(at)).equals(today);
        return new SimpleDateFormat(same ? "HH:mm" : "dd.MM. HH:mm", Locale.GERMANY).format(new Date(at));
    }
}

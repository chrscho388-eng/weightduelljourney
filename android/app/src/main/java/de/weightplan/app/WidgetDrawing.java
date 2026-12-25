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
 * Draws the content of the home screen widget: ring with today's kcal and the steps on the left, one balance bar per day of the
 * balance week on the right. Everything is in dp; the caller scales the canvas.
 * Data (from the page): {"date","at","kin","out","target","std","steps","goal","days":[{"d":"2026-12-22","l":"Di","bal":-900 or null}, ... 7]}.
 */
final class WidgetDrawing {
    private static final Typeface BOLD = Typeface.create("sans-serif-condensed", Typeface.BOLD);
    private static final Typeface TEXT = Typeface.create("sans-serif-condensed", Typeface.NORMAL);

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int fg, muted, line, good, bad, walk;

    private WidgetDrawing(Canvas c, boolean dark) {
        this.c = c;
        fg = dark ? 0xFFE6EAE4 : 0xFF1C221E;
        muted = dark ? 0xFF9AA59D : 0xFF5F6A62;
        line = dark ? 0xFF323A35 : 0xFFDCDFD5;
        good = dark ? 0xFF6CC296 : 0xFF2E6A4E;
        walk = dark ? 0xFFF0A35E : 0xFFC8731F;
        bad = dark ? 0xFFF08A7E : 0xFFB42318;
    }

    static void draw(Canvas c, float w, float h, JSONObject data, String today, boolean dark, boolean busy) {
        new WidgetDrawing(c, dark).all(w, h, data, today, busy);
    }

    private void all(float w, float h, JSONObject data, String today, boolean busy) {
        float pad = 14, iw = w - 2 * pad, gap = Math.min(20, w * .05f);
        if (data == null) {
            refresh(w - pad - 6, pad + 6, 6);
            text("Weightplan einmal öffnen,", pad, h / 2 - 3, 14, fg, TEXT, Paint.Align.LEFT, iw);
            text("dann erscheinen hier deine Werte.", pad, h / 2 + 15, 14, muted, TEXT, Paint.Align.LEFT, iw);
            return;
        }
        // full: ring plus "Gegessen", "Verbrauch" and "Bilanz" beside it; too narrow for that: only the ring
        float s = Math.max(.5f, Math.min(1.4f, (h - 2 * pad) / 129f));
        boolean full = iw >= FULL * s + gap + 130;
        if (!full) s = Math.max(.4f, Math.min(s, (iw - gap) * .5f / RING));
        float leftW = (full ? FULL : RING) * s;
        today(pad, pad + Math.max(0, (h - 2 * pad - 129 * s) / 2), leftW, s, full, data, today);
        week(pad + leftW + gap, pad, w - pad, h - pad, Math.min(s, 1.25f), data, today, busy);
    }

    private static final float FULL = 164, RING = 104;

    private void today(float x, float y, float w, float s, boolean full, JSONObject o, String today) {
        // a new day has begun and nothing came from the app yet: nothing eaten so far, burn and steps are not known
        boolean fresh = today.equals(o.optString("date"));
        int kin = fresh ? o.optInt("kin") : 0, target = fresh ? o.optInt("target", 2000) : o.optInt("std", 2000), left = target - kin;
        int steps = fresh ? o.optInt("steps") : 0, goal = o.optInt("goal");
        float cx = x + 52 * s, cy = y + 52 * s, r = 47 * s;
        ring(cx, cy, r, 9 * s, target > 0 ? Math.min(1, kin / (float) target) : 0, left < 0 ? bad : good);
        text(num(Math.abs(left)), cx, cy + 6 * s, 30 * s, left < 0 ? bad : fg, BOLD, Paint.Align.CENTER, 76 * s);
        text(left < 0 ? "kcal drüber" : "kcal übrig", cx, cy + 21 * s, 12 * s, muted, TEXT, Paint.Align.CENTER, 74 * s);
        if (full) {
            float tx = x + 112 * s, tw = w - 112 * s;
            int out = o.optInt("out");
            pair("Gegessen", num(kin), fg, tx, y + 13 * s, tw, s);
            pair("Verbrauch", fresh ? num(out) : "–", fg, tx, y + 48 * s, tw, s);
            pair("Bilanz", fresh ? signed(kin - out) : "–", !fresh ? fg : kin > out ? bad : good, tx, y + 83 * s, tw, s);
        }
        // steps with their goal as a bar
        String count = fresh ? num(steps) : "–", of = full && goal > 0 ? " / " + num(goal) : "";
        text("Schritte", x, y + 119 * s, 12.5f * s, muted, TEXT, Paint.Align.LEFT, w * .45f);
        p.setTypeface(TEXT); p.setTextSize(12 * s); float ow = p.measureText(of);
        text(of, x + w, y + 119 * s, 12 * s, muted, TEXT, Paint.Align.RIGHT, w);
        text(count, x + w - ow, y + 119 * s, 13 * s, fg, BOLD, Paint.Align.RIGHT, w * .5f);
        float by = y + 124 * s, bh = 5 * s;
        p.setColor(line); c.drawRoundRect(new RectF(x, by, x + w, by + bh), bh / 2, bh / 2, p);
        if (steps > 0 && goal > 0) { p.setColor(walk); c.drawRoundRect(new RectF(x, by, x + Math.max(bh, w * Math.min(1, steps / (float) goal)), by + bh), bh / 2, bh / 2, p); }
    }

    private void pair(String label, String value, int color, float x, float y, float w, float s) {
        text(label, x, y, 12 * s, muted, TEXT, Paint.Align.LEFT, w);
        text(value, x, y + 16 * s, 16 * s, color, BOLD, Paint.Align.LEFT, w);
    }

    private void ring(float cx, float cy, float r, float width, float part, int color) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeWidth(width);
        RectF box = new RectF(cx - r, cy - r, cx + r, cy + r);
        p.setColor(line); c.drawArc(box, 0, 360, false, p);
        if (part > 0) { p.setColor(color); c.drawArc(box, -90, 360 * part, false, p); }
        p.setStyle(Paint.Style.FILL); p.setStrokeCap(Paint.Cap.BUTT);
    }

    /** The refresh symbol: an open circle with an arrow head. */
    private void refresh(float cx, float cy, float r) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeWidth(r * .28f); p.setColor(muted);
        c.drawArc(new RectF(cx - r, cy - r, cx + r, cy + r), 0, 290, false, p);
        float ax = cx + r * .34f, ay = cy - r * .94f; // end of the arc
        c.drawLine(ax, ay, ax - r * .15f, ay - r * .6f, p);
        c.drawLine(ax, ay, ax - r * .55f, ay + r * .4f, p);
        p.setStyle(Paint.Style.FILL); p.setStrokeCap(Paint.Cap.BUTT);
    }

    private void week(float l, float t, float r, float b, float s, JSONObject o, String today, boolean busy) {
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
        // header: title, how old the numbers are, week average, refresh symbol
        float icon = 6 * Math.min(1.2f, s), rr = r - 2 * icon - 7 * s;
        refresh(r - icon, t + 6 * s, icon);
        String avg = "Ø " + (cnt == 0 ? "–" : signed(Math.round(sum / cnt / 5) * 5)), at = busy ? "lädt …" : stamp(o, today);
        text(avg, rr, t + 10 * s, 13 * s, cnt == 0 ? muted : sum > 0 ? bad : good, BOLD, Paint.Align.RIGHT, (rr - l) * .6f);
        float rest = rr - l - p.measureText(avg) - 6 * s;
        p.setTypeface(BOLD); p.setTextSize(fs); float title = p.measureText("WOCHE") + 5 * s;
        p.setTypeface(TEXT); boolean both = at != null && title + p.measureText(at) <= rest;
        // narrow: the time matters more than the title
        if (both || at == null) text("WOCHE", l, t + 10 * s, fs, muted, BOLD, Paint.Align.LEFT, rest);
        if (at != null) text(at, both ? l + title : l, t + 10 * s, fs, muted, TEXT, Paint.Align.LEFT, rest);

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

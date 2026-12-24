package de.weightplan.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONObject;

/**
 * Home screen widget (6x2 cells, resizable). The page sends its numbers through the bridge (widgetData);
 * the widget draws the last ones. The system also calls onUpdate every 30 minutes, so a new day shows without the app.
 */
public class WeightWidget extends AppWidgetProvider {
    private static final String PREFS = "widget";

    /** New numbers from the page: store them and redraw all placed widgets. */
    static void store(Context ctx, String json) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", json).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        if (m == null) return;
        for (int id : m.getAppWidgetIds(new ComponentName(ctx, WeightWidget.class))) show(ctx, m, id);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) show(ctx, m, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle options) {
        show(ctx, m, id); // resized
    }

    private static void show(Context ctx, AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        // upright phone: the narrow width and the tall height are the real size
        float w = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (w < 60) w = 360;
        if (h < 40) h = 150;
        JSONObject data = null;
        try { data = new JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "")); } catch (Exception e) { /* the page has not sent anything yet */ }
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        // one picture for day and one for night: the layout shows the fitting one, also when the phone switches later
        v.setImageViewBitmap(R.id.widget_light, picture(ctx, w, h, data, false));
        v.setImageViewBitmap(R.id.widget_dark, picture(ctx, w, h, data, true));
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(id, v);
    }

    private static Bitmap picture(Context ctx, float w, float h, JSONObject data, boolean dark) {
        // sharp on the screen, but at most about 1 million pixels: the system limits the memory of a widget
        float k = Math.min(ctx.getResources().getDisplayMetrics().density, (float) Math.sqrt(1_000_000 / (w * h)));
        Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.scale(k, k);
        WidgetDrawing.draw(c, w, h, data, ReminderReceiver.today(), dark);
        return b;
    }
}

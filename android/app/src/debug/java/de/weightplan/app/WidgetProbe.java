package de.weightplan.app;
import android.app.Activity; import android.appwidget.*; import android.content.*; import android.os.Bundle; import android.util.Log; import android.widget.*;
import org.json.*; import java.text.*; import java.util.*;
/** Test only (debug build): shows the widget in several sizes. */
public class WidgetProbe extends Activity {
  @Override protected void onCreate(Bundle b) { super.onCreate(b);
    LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setBackgroundColor(0xFF55708A); l.setPadding(20, 120, 0, 0); setContentView(l);
    AppWidgetHost host = new AppWidgetHost(this, 7); host.startListening();
    float d = getResources().getDisplayMetrics().density; AppWidgetManager m = AppWidgetManager.getInstance(this);
    int[][] sz = {{380, 150}, {250, 120}, {180, 110}, {380, 250}};
    for (int[] s : sz) { int id = host.allocateAppWidgetId(); Bundle o = new Bundle(); o.putInt("appWidgetMinWidth", s[0]); o.putInt("appWidgetMaxWidth", s[0] * 2); o.putInt("appWidgetMinHeight", s[1] / 2); o.putInt("appWidgetMaxHeight", s[1]);
      boolean ok = m.bindAppWidgetIdIfAllowed(id, new ComponentName(this, WeightWidget.class), o); Log.i("PROBE", "bind " + ok); if (!ok) continue;
      AppWidgetHostView v = host.createView(this, id, m.getAppWidgetInfo(id)); v.setPadding(0, 0, 0, 0); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams((int) (s[0] * d), (int) (s[1] * d)); p.bottomMargin = 30; l.addView(v, p); }
    if (getIntent().getBooleanExtra("data", false)) try { JSONObject o = new JSONObject(); JSONArray a = new JSONArray(); SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US); Calendar c = Calendar.getInstance(); c.add(Calendar.DATE, -5); int[] v = {-900, -1150, 420, -650, -240, -1180}; String[] n = {"Di", "Mi", "Do", "Fr", "Sa", "So", "Mo"};
      for (int i = 0; i < 7; i++) { a.put(new JSONObject().put("d", f.format(c.getTime())).put("l", n[i]).put("bal", i < 6 ? v[i] : JSONObject.NULL)); c.add(Calendar.DATE, 1); }
      o.put("date", ReminderReceiver.today()).put("at", System.currentTimeMillis()).put("kin", 1420).put("out", 2600).put("target", 2000).put("std", 2000).put("days", a); WeightWidget.store(this, o.toString()); } catch (Exception e) { Log.e("PROBE", "x", e); }
  }
}

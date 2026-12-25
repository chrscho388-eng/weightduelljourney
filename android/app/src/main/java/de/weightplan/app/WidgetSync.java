package de.weightplan.app;

import android.annotation.SuppressLint;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.util.Calendar;

/**
 * Fetches fresh numbers for the widget while the app is closed: reads the step counter, then opens the app's page
 * unseen. The page (PEEK in 00-core-start.js) reads GitHub, counts and reports through widgetData; it writes nothing,
 * so it can never collide with entries made in the open app.
 */
public class WidgetSync extends JobService {
    private static final int PERIODIC = 41, NOW = 42;
    private static final long TIMEOUT = 45000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private JobParameters job;
    private WebView page;

    static void schedule(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js == null || js.getPendingJob(PERIODIC) != null) return; // planning again would start the interval anew
        js.schedule(new JobInfo.Builder(PERIODIC, new ComponentName(ctx, WidgetSync.class))
                .setPeriodic(30 * 60 * 1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }

    static void cancel(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js != null) { js.cancel(PERIODIC); js.cancel(NOW); }
    }

    /** Right now, after a tap on the symbol; without a network condition, so it also ends (with the stored numbers) when offline. */
    static boolean now(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js == null) return false;
        JobInfo.Builder b = new JobInfo.Builder(NOW, new ComponentName(ctx, WidgetSync.class));
        if (Build.VERSION.SDK_INT >= 31) {
            if (js.schedule(b.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) return true;
            b = new JobInfo.Builder(NOW, new ComponentName(ctx, WidgetSync.class)); // today's share of urgent jobs is used up
        }
        return js.schedule(b.setOverrideDeadline(0).build()) == JobScheduler.RESULT_SUCCESS;
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (p.getJobId() == PERIODIC && hour >= 1 && hour < 6) return false; // nothing new at night
        if (job != null) return false; // one at a time, the running one brings the same numbers
        job = p;
        main.postDelayed(this::finish, TIMEOUT);
        if (PhoneSteps.on(this)) PhoneSteps.read(this, null, "widget", this::open);
        else open();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        job = null; // the system ends it itself
        close();
        return false;
    }

    @Override
    public void onDestroy() {
        close();
        super.onDestroy();
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void open() {
        if (job == null || page != null) return;
        try {
            final WebViewAssetLoader loader = MainActivity.assetLoader(this);
            page = new WebView(this);
            page.getSettings().setJavaScriptEnabled(true);
            page.getSettings().setDomStorageEnabled(true);
            page.getSettings().setAllowFileAccess(false);
            page.addJavascriptInterface(new Bridge(), "WeightplanAndroid");
            page.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    return MainActivity.pageResponse(WidgetSync.this, loader, request.getUrl());
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    finish(); // the system needed the memory: try again next time instead of crashing
                    return true;
                }
            });
            page.loadUrl(MainActivity.START_URL);
        } catch (Exception e) { // e.g. while the system updates its WebView
            finish();
        }
    }

    private void finish() {
        JobParameters p = job;
        job = null;
        close();
        if (p != null) jobFinished(p, false);
    }

    private void close() {
        main.removeCallbacksAndMessages(null);
        if (page != null) { WebView w = page; page = null; w.destroy(); }
        WeightWidget.busy(this, false);
    }

    /** What the unseen page may call; peek() tells it that it must not write. */
    private class Bridge {
        @JavascriptInterface
        public boolean peek() { return true; }

        @JavascriptInterface
        public String phoneSteps() { return PhoneSteps.days(WidgetSync.this); }

        /** Switches are the open app's business; the page needs the method to count phone steps at all. */
        @JavascriptInterface
        public void phoneSetup(boolean steps, boolean scale, boolean ask) {}

        @JavascriptInterface
        public void widgetData(String json) { WeightWidget.store(WidgetSync.this, json); }

        @JavascriptInterface
        public void peekDone() { main.post(WidgetSync.this::finish); }
    }
}

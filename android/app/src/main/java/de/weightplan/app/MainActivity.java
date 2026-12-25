package de.weightplan.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Runs the Weightplan web app bundled in assets/index.html inside a WebView.
 * The page runs in its standalone mode: data in localStorage, kcal estimates
 * through the user's own Anthropic API key. The bridge below covers what a
 * WebView does not do by itself: file picking (photos, backups) and saving
 * the backup file into Downloads.
 */
public class MainActivity extends Activity {

    static final String START_URL = "https://appassets.androidplatform.net/assets/index.html";
    private static final int FILE_CHOOSER_REQUEST = 1;
    private static final String APK_URL = "https://github.com/chrscho388-eng/weightduelljourney/releases/download/latest/Weightplan.apk";
    private static final String UPDATE_JSON = "https://github.com/chrscho388-eng/weightduelljourney/releases/download/latest/update.json";
    private static final String PAGE_URL = "https://github.com/chrscho388-eng/weightduelljourney/releases/download/latest/Weightplan-page.html";
    /**
     * Version of the native shell (Java code, bridge, manifest). Raise it whenever something here changes:
     * releases with a higher number need a real APK install; all others only swap the page (no installer).
     */
    static final int NATIVE = 12;
    /** Build 106 is shown as 4.0; the build number itself keeps rising, updates compare that. Same rule in build.gradle and android.yml. */
    private static final int V4_BUILD = 106;

    static String versionName(int build) {
        return build >= V4_BUILD ? "4." + (build - V4_BUILD) : "3." + build;
    }

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final WebViewAssetLoader assetLoader = assetLoader(this);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);

        webView.addJavascriptInterface(new Bridge(), "WeightplanAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return pageResponse(MainActivity.this, assetLoader, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("appassets.androidplatform.net".equals(url.getHost())) return false;
                // External links (e.g. console.anthropic.com) open in the browser.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
                pendingFileCallback = callback;
                Intent pick = params.createIntent();
                Intent chooser = Intent.createChooser(pick, null);
                String[] types = params.getAcceptTypes();
                boolean wantsImage = types != null && types.length > 0 && types[0].startsWith("image");
                if (wantsImage) {
                    // Offer the camera next to the gallery for photo estimates.
                    Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    Uri photoUri = newPhotoUri();
                    if (photoUri != null) {
                        lastPhotoUri = photoUri;
                        camera.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
                        camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                    }
                }
                try {
                    startActivityForResult(chooser, FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException e) {
                    pendingFileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (savedInstanceState != null) {
            // the system may end the app while the camera is open: remember where the photo goes
            String lp = savedInstanceState.getString("lastPhotoUri");
            if (lp != null) lastPhotoUri = Uri.parse(lp);
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    private Uri lastPhotoUri;
    private Uri[] orphanPhotos;

    private String asDataUrl(Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); if (out.size() > 25 * 1024 * 1024) return null; }
            String type = getContentResolver().getType(uri);
            if (type == null || !type.startsWith("image/")) type = "image/jpeg";
            return "data:" + type + ";base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    private Uri newPhotoUri() {
        try {
            File dir = new File(getCacheDir(), "photos");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File file = new File(dir, "meal-" + System.currentTimeMillis() + ".jpg");
            return androidx.core.content.FileProvider.getUriForFile(this, getPackageName() + ".files", file);
        } catch (Exception e) {
            return null;
        }
    }

    private static final int HC_REQUEST = 9, STEPS_REQUEST = 8;

    @Override
    protected void onResume() {
        super.onResume();
        phoneRefresh();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == STEPS_REQUEST) {
            if (hcAskPending) { hcAskPending = false; askHc(); } else phoneRefresh();
        }
    }

    /** Calls window.<fn>(arg) on the page, if the page defines it. */
    private void toJs(final String fn, final String arg) {
        runOnUiThread(() -> webView.evaluateJavascript("window." + fn + " && window." + fn + "(" + JSONObject.quote(arg) + ")", null));
    }

    private SharedPreferences phonePrefs() {
        return PhoneSteps.prefs(this);
    }

    /** Reads the step counter and the weighings from Health Connect and hands both to the page. */
    private void phoneRefresh() {
        if (PhoneSteps.on(this)) {
            PhoneSteps.read(this, null, () -> {
                toJs("__wpPhoneSteps", PhoneSteps.days(this));
                toJs("__wpPhoneInfo", PhoneSteps.info(this));
            });
        }
        if (phonePrefs().getBoolean("scale", false)) {
            new Thread(() -> {
                try {
                    if (!HealthScale.available(this)) { toJs("__wpHcInfo", "Health Connect ist auf diesem Handy nicht verfügbar oder muss aktualisiert werden."); return; }
                    if (!HealthScale.granted(this)) { toJs("__wpHcInfo", "Keine Berechtigung für Gewicht: Schalter aus- und wieder einschalten, um sie zu erteilen."); return; }
                    String json = HealthScale.read(this, System.currentTimeMillis() - 14L * 24 * 3600 * 1000);
                    toJs("__wpScale", json);
                    JSONObject o = new JSONObject(json);
                    String last = null;
                    for (java.util.Iterator<String> it = o.keys(); it.hasNext(); ) { String k = it.next(); if (last == null || k.compareTo(last) > 0) last = k; }
                    toJs("__wpHcInfo", last == null ? "Verbunden, keine Wiegung in den letzten 14 Tagen."
                            : "Verbunden, letzte Wiegung " + last + " " + o.getJSONObject(last).optString("at") + ": " + o.getJSONObject(last).optDouble("kg") + " kg.");
                } catch (Throwable e) {
                    toJs("__wpHcInfo", "Health Connect: Fehler beim Lesen (" + e.getClass().getSimpleName() + ").");
                }
            }).start();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == HC_REQUEST) { phoneRefresh(); return; }
        if (requestCode != FILE_CHOOSER_REQUEST) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK) {
            ClipData clip = data != null ? data.getClipData() : null;
            if (clip != null && clip.getItemCount() > 0) {
                // file managers answer a multiple selection with ClipData only, which parseResult may drop
                java.util.List<Uri> uris = new java.util.ArrayList<>();
                for (int i = 0; i < clip.getItemCount(); i++) { Uri u = clip.getItemAt(i).getUri(); if (u != null) uris.add(u); }
                if (!uris.isEmpty()) result = uris.toArray(new Uri[0]);
            }
            if (result == null && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            } else if (result == null && lastPhotoUri != null) {
                result = new Uri[]{lastPhotoUri}; // photo taken with the camera
            }
        }
        if (pendingFileCallback != null) {
            pendingFileCallback.onReceiveValue(result);
        } else if (result != null) {
            // the app was restarted while the camera or file picker was open: the page picks these up itself
            orphanPhotos = result;
            webView.postDelayed(() -> webView.evaluateJavascript("window.__wpPhotoPoll && window.__wpPhotoPoll()", null), 1500);
        }
        pendingFileCallback = null;
        lastPhotoUri = null;
    }

    /** Sends a result to the page: window.__wpUpdate(kind, value). */
    private void toPage(final String kind, final String value) {
        runOnUiThread(() -> webView.evaluateJavascript("window.__wpUpdate && window.__wpUpdate(" + JSONObject.quote(kind) + "," + JSONObject.quote(value) + ")", null));
    }

    static WebViewAssetLoader assetLoader(Context ctx) {
        return new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(ctx)).build();
    }

    /** The page for a request; also used by the unseen page of the widget (WidgetSync). */
    static WebResourceResponse pageResponse(Context ctx, WebViewAssetLoader loader, Uri u) {
        // a newer page downloaded from the release replaces the bundled one
        if ("appassets.androidplatform.net".equals(u.getHost()) && "/assets/index.html".equals(u.getPath()) && pageActive(ctx)) {
            try {
                return new WebResourceResponse("text/html", "utf-8", new java.io.FileInputStream(pageFile(ctx)));
            } catch (Exception ignored) {
            }
        }
        return loader.shouldInterceptRequest(u);
    }

    private static File pageFile(Context ctx) {
        return new File(new File(ctx.getFilesDir(), "web"), "index.html");
    }

    private static int pageBuild(Context ctx) {
        return ctx.getSharedPreferences("app", MODE_PRIVATE).getInt("pageBuild", 0);
    }

    /** The downloaded page counts only while it is newer than the page inside the installed APK. */
    private static boolean pageActive(Context ctx) {
        return pageBuild(ctx) > ownBuild(ctx) && pageFile(ctx).exists();
    }

    private int currentBuild() {
        return pageActive(this) ? pageBuild(this) : ownBuild(this);
    }

    private static String readAll(HttpURLConnection c) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) { byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) buf.write(b, 0, n); }
        return buf.toString("UTF-8");
    }

    /** Downloads the page of a release into files/web/index.html; true on success. */
    private boolean downloadPage(int build) {
        try {
            HttpURLConnection c = open(PAGE_URL);
            if (c.getResponseCode() != 200) return false;
            String html = readAll(c);
            // only a complete page: the script block has to be closed
            if (html.lastIndexOf("</script>") < html.lastIndexOf("<script>") || html.length() < 10000) return false;
            File dir = pageFile(this).getParentFile();
            if (!dir.exists() && !dir.mkdirs()) return false;
            File tmp = new File(dir, "index.tmp");
            try (OutputStream out = new FileOutputStream(tmp)) { out.write(html.getBytes(StandardCharsets.UTF_8)); }
            if (!tmp.renameTo(pageFile(this))) return false;
            getSharedPreferences("app", MODE_PRIVATE).edit().putInt("pageBuild", build).apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static int ownBuild(Context ctx) {
        try {
            String v = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
            return Integer.parseInt(v.substring(v.indexOf('.') + 1));
        } catch (Exception e) {
            return 0;
        }
    }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestProperty("User-Agent", "Weightplan-App");
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        return c;
    }

    /**
     * The address behind the APK link. The GitHub app takes over every github.com link and shows the release page instead;
     * the file server's own address goes straight to the browser's download. It is valid for a few minutes, so it is asked for on each tap.
     */
    private String directApkUrl() {
        try {
            String url = APK_URL;
            for (int i = 0; i < 4; i++) {
                HttpURLConnection c = open(url);
                c.setInstanceFollowRedirects(false);
                int code = c.getResponseCode();
                String next = c.getHeaderField("Location");
                c.disconnect();
                if (code < 300 || code > 399 || next == null) break;
                url = new URL(new URL(url), next).toString();
                Uri u = Uri.parse(url);
                if ("https".equals(u.getScheme()) && u.getHost() != null && u.getHost().endsWith(".githubusercontent.com")) return url;
            }
        } catch (Exception e) { /* no connection or GitHub changed something: the normal link */ }
        return APK_URL;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
        if (lastPhotoUri != null) outState.putString("lastPhotoUri", lastPhotoUri.toString());
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private boolean hcAskPending;

    /** Opens Health Connect's permission screen when weight may not be read yet; refreshes otherwise. */
    private void askHc() {
        new Thread(() -> {
            try {
                if (HealthScale.available(this) && !HealthScale.granted(this)) {
                    runOnUiThread(() -> {
                        try {
                            startActivityForResult(HealthScale.permissionIntent(this), HC_REQUEST);
                        } catch (Exception e) {
                            toJs("__wpHcInfo", "Berechtigungsdialog von Health Connect ließ sich nicht öffnen.");
                        }
                    });
                    return;
                }
            } catch (Throwable ignored) {
            }
            phoneRefresh();
        }).start();
    }

    /** Called from the page as window.WeightplanAndroid. */
    private class Bridge {
        /** Stored phone steps per day as JSON, e.g. {"2026-12-06":5321}. */
        @JavascriptInterface
        public String phoneSteps() {
            return PhoneSteps.days(MainActivity.this);
        }

        /** The last step readings as JSON (time, day, steps added, trigger). */
        @JavascriptInterface
        public String phoneLog() {
            return PhoneSteps.log(MainActivity.this);
        }

        /** Reads steps and weighings again; results come through __wpPhoneSteps, __wpScale and the info callbacks. */
        @JavascriptInterface
        public void phoneRefresh() {
            MainActivity.this.phoneRefresh();
        }

        /**
         * Switches phone steps and scale weight on or off; asks for the missing permissions
         * when ask is true (first start, or the user just switched it on).
         */
        @JavascriptInterface
        public void phoneSetup(boolean steps, boolean scale, boolean ask) {
            SharedPreferences.Editor e = phonePrefs().edit().putBoolean("on", steps).putBoolean("scale", scale);
            if (steps && !PhoneSteps.on(MainActivity.this)) e.remove("last"); // counting starts again now, not with the steps while it was off
            e.apply();
            PhoneSteps.schedule(MainActivity.this);
            if (!steps) toJs("__wpPhoneInfo", "Aus.");
            if (!scale) toJs("__wpHcInfo", "Aus.");
            if (ask && steps && !PhoneSteps.allowed(MainActivity.this) && PhoneSteps.hasSensor(MainActivity.this)) {
                // one dialog at a time: Health Connect asks after this one
                hcAskPending = scale;
                runOnUiThread(() -> requestPermissions(new String[]{"android.permission.ACTIVITY_RECOGNITION"}, STEPS_REQUEST));
            } else if (ask && scale) {
                askHc();
            } else {
                MainActivity.this.phoneRefresh();
            }
        }

        /** Photos that arrived after the app was restarted (camera open while the system ended the app), as a JSON array of data URLs; empty afterwards. */
        @JavascriptInterface
        public String takePendingPhotos() {
            Uri[] list = orphanPhotos; orphanPhotos = null;
            org.json.JSONArray arr = new org.json.JSONArray();
            if (list != null) for (int i = 0; i < list.length && i < 4; i++) { String d = asDataUrl(list[i]); if (d != null) arr.put(d); }
            return arr.toString();
        }

        /** Version name of the installed app, e.g. "4.2". */
        @JavascriptInterface
        public String getVersion() {
            return versionName(currentBuild());
        }

        /** Shows a freshly downloaded page right away. */
        @JavascriptInterface
        public void reloadPage() {
            runOnUiThread(() -> webView.loadUrl(START_URL));
        }

        /** Reminder settings from the page, e.g. {"weigh":{"on":true,"time":"07:00"},"steps":{"on":true,"time":"20:30"}}. */
        @JavascriptInterface
        public void setReminders(String json) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit().putString("config", json).apply();
            ReminderReceiver.schedule(MainActivity.this);
            boolean any = json.contains("\"on\":true");
            if (any && Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7));
            }
        }

        /** Today's state from the page, so a reminder is skipped when the thing is already logged. */
        @JavascriptInterface
        public void dayState(String date, boolean weighed, boolean steps) {
            if (!date.equals(ReminderReceiver.today())) return;
            SharedPreferences.Editor e = getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit();
            if (weighed) e.putString("weighed", date);
            if (steps) e.putString("steps", date);
            e.apply();
        }

        /** Numbers for the home screen widget as JSON, see WidgetDrawing. */
        @JavascriptInterface
        public void widgetData(String json) {
            WeightWidget.store(MainActivity.this, json);
        }

        /**
         * Looks up the newest release. Only the page changed: it is downloaded right away ("page").
         * The native shell changed: an APK install is needed ("available"). Otherwise "current" or "error".
         */
        @JavascriptInterface
        public void checkUpdate() {
            new Thread(() -> {
                try {
                    HttpURLConnection u = open(UPDATE_JSON);
                    if (u.getResponseCode() == 200) {
                        JSONObject j = new JSONObject(readAll(u));
                        int build = j.optInt("build", 0), nat = j.optInt("native", 0);
                        if (nat > NATIVE) { toPage("available", versionName(build)); return; }
                        if (build <= currentBuild()) { toPage("current", versionName(currentBuild())); return; }
                        boolean ok = downloadPage(build);
                        toPage(ok ? "page" : "error", ok ? versionName(build) : "Download der neuen Version fehlgeschlagen.");
                        return;
                    }
                    toPage("error", "Keine Update-Info gefunden (" + u.getResponseCode() + ").");
                } catch (Exception e) {
                    toPage("error", "Keine Verbindung zu GitHub.");
                }
            }).start();
        }

        /**
         * A new native shell: open the APK link in the browser (the app itself does not install apps;
         * Play Protect flags apps that download and install other APKs).
         */
        @JavascriptInterface
        public void installUpdate() {
            new Thread(() -> {
                String url = directApkUrl();
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                        toPage("browser", "");
                    } catch (ActivityNotFoundException e) {
                        toPage("error", "Kein Browser gefunden.");
                    }
                });
            }).start();
        }

        /** Saves a text file into Downloads and returns where it went, or "" on failure. */
        @JavascriptInterface
        public String saveFile(String name, String content) {
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return "";
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        out.write(bytes);
                    }
                    return "Downloads/" + name;
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return "";
                    File file = new File(dir, name);
                    try (FileOutputStream out = new FileOutputStream(file)) {
                        out.write(bytes);
                    }
                    return file.getAbsolutePath();
                }
            } catch (Exception e) {
                return "";
            }
        }
    }
}

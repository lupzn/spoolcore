package de.lupzn.spoolcore;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.nfc.tech.MifareClassic;
import android.nfc.tech.MifareUltralight;
import android.nfc.tech.Ndef;
import android.nfc.tech.NdefFormatable;
import android.nfc.tech.NfcA;
import android.nfc.tech.NfcB;
import android.nfc.tech.NfcBarcode;
import android.nfc.tech.NfcF;
import android.nfc.tech.NfcV;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * SpoolCore as an app: the web app from the stock server full screen, plus an NFC reader for the chips
 * on Bambu Lab rolls. Every chip read is handed to the page through window.__lupznTag(json).
 *
 * The app has no address built in. It learns its server on first start: typed in, or handed over by
 * the link "connect the app" in the web app (spoolcore://connect?server=…). At home it talks to
 * that server directly. From outside it uses the public address with the key it fetched at home
 * (see {@link Routes}). The way is checked again whenever the network changes.
 *
 * Chips arrive through NFC foreground dispatch, the same way the BambuMan app gets them: Android
 * hands every roll to the activity as a new intent and the listening is switched on again on every
 * resume. Up to 1.3 the app used reader mode; see the README for why that changed and what is still open.
 */
public class MainActivity extends Activity {

    private static final String PREF_URL = "server";     // another home address, typed on the error screen
    private static final String PREF_KEY = "key";        // app key, fetched from the server in the home network
    private static final String PREF_PUBLIC = "public";  // public address, as the server names it
    private static final String PREF_SOUND = "sound";    // beep after a chip read, on unless switched off
    private static final String PREF_VIBRATE = "vibrate"; // vibrate after a chip read, on unless switched off
    private static final String PREF_THEME = "theme";    // light or dark, as the page last reported it
    private static final int NO_ANSWER = 1;
    private static final int NO_KEY = 2;
    private static final int BAD_KEY = 3;
    private static final int NO_SERVER = 4;
    private static final int VOID = Color.rgb(6, 6, 16);
    private static final int GOLD = Color.rgb(212, 165, 68);
    private static final int MUTED = Color.rgb(163, 171, 198);
    private static final int DAYLIGHT = Color.rgb(243, 244, 249);    // ground of the light theme
    private static final int DAYLIGHT_TEXT = Color.rgb(69, 77, 110);

    /** Where the stock answered: address and, from outside, the key. Or the reason why nothing answered. */
    private static final class Found {
        final String url;
        final String key;
        final int problem;

        Found(String url, String key, int problem) {
            this.url = url;
            this.key = key;
            this.problem = problem;
        }
    }

    private final ExecutorService io = Executors.newSingleThreadExecutor();     // network
    private final ExecutorService nfcIo = Executors.newSingleThreadExecutor();  // chip reads, never queued behind a network probe
    private final Diag diag = new Diag();
    private final String session = Long.toHexString(System.nanoTime() ^ System.currentTimeMillis());
    private SharedPreferences prefs;
    private WebView web;
    private LinearLayout errorBox;
    private TextView errorTitle;
    private TextView errorText;
    private Button retryButton;
    private TextView statusText;
    private EditText urlField;
    private NfcAdapter nfc;
    private PendingIntent nfcIntent;
    private IntentFilter[] nfcFilters;
    private String[][] nfcTechs;
    private ConnectivityManager.NetworkCallback netCallback;
    private String base;          // address in use, null until one answered
    private String baseKey;       // key that goes with it, null in the home network
    private boolean connecting;
    private boolean pageReady;
    private boolean loadFailed;
    private String pendingTag;
    private ToneGenerator tones;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("spoolcore", MODE_PRIVATE);
        nfc = NfcAdapter.getDefaultAdapter(this);
        prepareNfc();
        diag.add("start", "v" + BuildConfig.VERSION_NAME + " sdk=" + Build.VERSION.SDK_INT + " model=" + Build.MODEL
                + " nfc=" + (nfc == null ? "none" : nfc.isEnabled() ? "on" : "off"));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(VOID);
        web = new WebView(this);
        web.setBackgroundColor(VOID);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        statusText = new TextView(this);
        statusText.setText(R.string.status_connecting);
        statusText.setTextColor(MUTED);
        statusText.setTextSize(16);
        statusText.setGravity(Gravity.CENTER);
        statusText.setBackgroundColor(VOID);
        root.addView(statusText, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        errorBox = buildErrorBox();
        root.addView(errorBox, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        paint(prefs.getString(PREF_THEME, "dark"));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        CookieManager.getInstance().setAcceptCookie(true);
        web.addJavascriptInterface(new Bridge(), "LupznApp");
        web.setWebViewClient(new Client());

        if (!takeConnectLink(getIntent())) {
            connect(openFragment(getIntent()));
        }
        startWatch();
    }

    /** A notification about a spool change opens the printer page. */
    private static String openFragment(Intent intent) {
        String f = intent == null ? null : intent.getStringExtra(WatchService.EXTRA_OPEN);
        return f != null && f.startsWith("#/") ? f : "";
    }

    /** The watch for spools swapped in the printer; from Android 13 on it needs the permission to notify. */
    private void startWatch() {
        if (!prefs.getBoolean(WatchService.PREF_WATCH, true)) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7);
        }
        WatchService.startIfWanted(this);
    }

    private static String normalize(String url) {
        String u = url.trim();
        if (!u.startsWith("http://") && !u.startsWith("https://")) {
            u = "http://" + u;
        }
        return u.endsWith("/") ? u : u + "/";
    }

    /**
     * The web app's "connect the app" link: spoolcore://connect?server=http://host:3080/
     * A first server is taken as it is; replacing one that is already set asks first, because any
     * web page can fire such a link.
     */
    private boolean takeConnectLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"spoolcore".equals(data.getScheme()) || !"connect".equals(data.getHost())) {
            return false;
        }
        String server = data.getQueryParameter("server");
        if (server == null || !(server.startsWith("http://") || server.startsWith("https://"))) {
            return false;
        }
        final String url = normalize(server);
        String current = prefs.getString(PREF_URL, "");
        if (current.isEmpty() && BuildConfig.DEFAULT_SERVER.isEmpty() || current.equals(url)) {
            useServer(url);
            return true;
        }
        new AlertDialog.Builder(this)
                .setTitle(R.string.switch_title)
                .setMessage(getString(R.string.switch_message, url))
                .setPositiveButton(R.string.connect, (d, w) -> useServer(url))
                .setNegativeButton(R.string.cancel, null)
                .show();
        return false;
    }

    private void useServer(String url) {
        prefs.edit().putString(PREF_URL, url).remove(PREF_KEY).remove(PREF_PUBLIC).apply();
        diag.add("setup", "server set");
        base = null;
        baseKey = null;
        pageReady = false;
        connect("");
    }

    // ---------- finding the server ----------

    /** Background thread. Home network first; there the app also picks up its key for outside. */
    private Found findRoute() {
        String custom = prefs.getString(PREF_URL, "");
        String preset = BuildConfig.DEFAULT_SERVER;   // empty unless this is a personal build
        java.util.LinkedHashSet<String> home = new java.util.LinkedHashSet<>();
        if (!custom.isEmpty()) {
            home.add(custom);
        }
        if (!preset.isEmpty()) {
            home.add(preset);
        }
        if (home.isEmpty()) {
            return new Found(null, null, NO_SERVER);
        }
        for (String url : home) {
            if (Routes.probe(url, null, Routes.LAN_TIMEOUT_MS) != Routes.OK) {
                continue;
            }
            String[] paired = Routes.pair(url);
            if (paired != null) {
                SharedPreferences.Editor e = prefs.edit().putString(PREF_KEY, paired[0]);
                if (paired[1] != null) {
                    e.putString(PREF_PUBLIC, paired[1]);
                }
                e.apply();
            }
            return new Found(url, null, 0);
        }
        String key = prefs.getString(PREF_KEY, null);
        if (key == null) {
            return new Found(null, null, NO_KEY);
        }
        String pub = prefs.getString(PREF_PUBLIC, null);
        if (pub == null) {
            return new Found(null, null, NO_ANSWER);   // this server is only reachable in the home network
        }
        int state = Routes.probe(pub, key, Routes.PUBLIC_TIMEOUT_MS);
        if (state == Routes.OK) {
            return new Found(pub, key, 0);
        }
        return new Found(null, null, state == Routes.DENIED ? BAD_KEY : NO_ANSWER);
    }

    /** Looks for the stock in the background and opens it where it answers. */
    private void connect(final String fragment) {
        if (connecting) {
            return;
        }
        connecting = true;
        final String before = base;
        final boolean wasReady = pageReady;
        pageReady = false;
        errorBox.setVisibility(View.GONE);
        statusText.setVisibility(View.VISIBLE);
        run(io, () -> {
            final Found found = findRoute();
            runOnUiThread(() -> {
                connecting = false;
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                if (found.url == null) {
                    diag.add("route", "none, problem " + found.problem);
                    showError(found.problem);
                    return;
                }
                diag.add("route", found.key == null ? "home" : "outside");
                base = found.url;
                baseKey = found.key;
                loadFailed = false;
                if (wasReady && found.url.equals(before)) {
                    // Same address as before and the page is still there: nothing to load.
                    statusText.setVisibility(View.GONE);
                    pageReady = true;
                    flushPendingTag();
                    uploadDiag();
                    return;
                }
                if (found.key != null) {
                    CookieManager cookies = CookieManager.getInstance();
                    cookies.setCookie(found.url, Routes.cookie(found.url, found.key));
                    cookies.flush();
                }
                web.loadUrl(found.url + fragment);
                uploadDiag();
            });
        });
    }

    /** After a network change: does the address in use still answer? If not, look again. */
    private void recheck() {
        final String current = base;
        final String key = baseKey;
        if (current == null || connecting) {
            return;
        }
        run(io, () -> {
            int timeout = key == null ? Routes.LAN_TIMEOUT_MS : Routes.PUBLIC_TIMEOUT_MS;
            if (Routes.probe(current, key, timeout) == Routes.OK) {
                return;
            }
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || !current.equals(base)) {
                    return;
                }
                diag.add("route", "lost, looking again");
                String url = web.getUrl();
                int hash = url == null ? -1 : url.indexOf('#');
                connect(hash >= 0 ? url.substring(hash) : "");
            });
        });
    }

    private LinearLayout buildErrorBox() {
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(VOID);
        box.setVisibility(View.GONE);

        errorTitle = new TextView(this);
        errorTitle.setTextColor(Color.WHITE);
        errorTitle.setTextSize(22);
        box.addView(errorTitle);

        errorText = new TextView(this);
        errorText.setTextColor(MUTED);
        errorText.setTextSize(15);
        errorText.setPadding(0, pad / 3, 0, pad / 2);
        box.addView(errorText);

        Button retry = new Button(this);
        retryButton = retry;
        retry.setTextColor(VOID);
        retry.setBackgroundColor(GOLD);
        retry.setAllCaps(false);
        retry.setOnClickListener(v -> {
            String url = urlField.getText().toString().trim();
            if (url.isEmpty()) {
                prefs.edit().remove(PREF_URL).apply();
            } else {
                prefs.edit().putString(PREF_URL, normalize(url)).apply();
            }
            connect("");
        });
        box.addView(retry, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView hint = new TextView(this);
        hint.setText(R.string.hint_address);
        hint.setTextColor(MUTED);
        hint.setTextSize(13);
        hint.setPadding(0, pad, 0, 0);
        box.addView(hint);

        urlField = new EditText(this);
        urlField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlField.setTextColor(Color.WHITE);
        urlField.setHintTextColor(MUTED);
        urlField.setHint("192.168.1.50:3080");
        urlField.setSingleLine(true);
        box.addView(urlField);
        return box;
    }

    private void showError(int problem) {
        loadFailed = true;
        base = null;
        baseKey = null;
        statusText.setVisibility(View.GONE);
        errorTitle.setText(problem == NO_SERVER ? R.string.title_setup : R.string.title_unreachable);
        retryButton.setText(problem == NO_SERVER ? R.string.connect : R.string.retry);
        if (problem == NO_SERVER) {
            errorText.setText(R.string.err_no_server);
        } else if (problem == NO_KEY) {
            errorText.setText(R.string.err_no_key);
        } else if (problem == BAD_KEY) {
            errorText.setText(R.string.err_bad_key);
        } else {
            errorText.setText(R.string.err_no_answer);
        }
        urlField.setText(prefs.getString(PREF_URL, ""));
        errorBox.setVisibility(View.VISIBLE);
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri target = request.getUrl();
            Uri home = base == null ? null : Uri.parse(base);
            if (home != null && target.getHost() != null && target.getHost().equals(home.getHost()) && target.getPort() == home.getPort()) {
                return false;
            }
            // Play Store, GitHub and the like belong in the browser, not in the stock app.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, target));
            } catch (RuntimeException ignored) {
                // no app can open it, stay where we are
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                diag.add("page", "load error " + error.getErrorCode() + " " + error.getDescription());
                showError(NO_ANSWER);
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() == 401) {
                diag.add("page", "401, key refused");
                showError(BAD_KEY);
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (loadFailed) {
                return;
            }
            statusText.setVisibility(View.GONE);
            pageReady = true;
            flushPendingTag();
        }
    }

    /** What the page may ask the app. */
    private final class Bridge {
        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public boolean nfc() {
            return nfc != null && nfc.isEnabled();
        }

        @JavascriptInterface
        public String server() {
            return base == null ? "" : base;
        }

        /** For the settings page: what this app does after a scan, and where its updates come from. */
        @JavascriptInterface
        public String settings() {
            JSONObject o = new JSONObject();
            try {
                o.put("sound", prefs.getBoolean(PREF_SOUND, true));
                o.put("vibrate", prefs.getBoolean(PREF_VIBRATE, true));
                o.put("watch", prefs.getBoolean(WatchService.PREF_WATCH, true));
                o.put("channel", BuildConfig.UPDATE_CHANNEL);
                o.put("version", BuildConfig.VERSION_NAME);
            } catch (JSONException ignored) {
                // booleans and strings always fit
            }
            return o.toString();
        }

        @JavascriptInterface
        public void setSound(boolean on) {
            prefs.edit().putBoolean(PREF_SOUND, on).apply();
            if (on) {
                runOnUiThread(() -> beep(true));
            }
        }

        @JavascriptInterface
        public void setVibrate(boolean on) {
            prefs.edit().putBoolean(PREF_VIBRATE, on).apply();
            if (on) {
                runOnUiThread(() -> buzz(true));
            }
        }

        /** Notifications about spools swapped in the printer, on or off. */
        @JavascriptInterface
        public void setWatch(boolean on) {
            prefs.edit().putBoolean(WatchService.PREF_WATCH, on).apply();
            runOnUiThread(() -> {
                if (on) {
                    startWatch();
                } else {
                    WatchService.stop(MainActivity.this);
                }
            });
        }

        /** The page switched between light and dark: the bars and the loading screen follow. */
        @JavascriptInterface
        public void theme(String mode) {
            final String m = "light".equals(mode) ? "light" : "dark";
            prefs.edit().putString(PREF_THEME, m).apply();
            runOnUiThread(() -> paint(m));
        }

        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(MainActivity.this::askServer);
        }
    }

    // ---------- settings ----------

    /** After every chip read: a short beep and a tap when it worked, a low tone and a double tap when not. */
    private void feedback(boolean ok) {
        if (prefs.getBoolean(PREF_VIBRATE, true)) {
            buzz(ok);
        }
        if (prefs.getBoolean(PREF_SOUND, true)) {
            beep(ok);
        }
    }

    private void buzz(boolean ok) {
        int kind;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            kind = ok ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.REJECT;
        } else {
            kind = ok ? HapticFeedbackConstants.VIRTUAL_KEY : HapticFeedbackConstants.LONG_PRESS;
        }
        web.performHapticFeedback(kind);
    }

    /** On the notification stream, so a phone set to silent stays silent. */
    private void beep(boolean ok) {
        try {
            if (tones == null) {
                tones = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 70);
            }
            tones.startTone(ok ? ToneGenerator.TONE_PROP_BEEP : ToneGenerator.TONE_PROP_NACK, ok ? 120 : 300);
        } catch (RuntimeException e) {
            diag.add("sound", "tone failed: " + e);
        }
    }

    @SuppressWarnings("deprecation")
    private void paint(String mode) {
        boolean light = "light".equals(mode);
        int ground = light ? DAYLIGHT : VOID;
        getWindow().setStatusBarColor(ground);
        getWindow().setNavigationBarColor(ground);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility() & ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (light) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
        web.setBackgroundColor(ground);
        statusText.setBackgroundColor(ground);
        statusText.setTextColor(light ? DAYLIGHT_TEXT : MUTED);
        ((View) web.getParent()).setBackgroundColor(ground);
    }

    /** From the settings page: connect to another stock. The current one stays until the new one is confirmed. */
    private void askServer() {
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        final EditText field = new EditText(this);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setSingleLine(true);
        field.setHint("192.168.1.50:3080");
        String current = prefs.getString(PREF_URL, "");
        field.setText(current.isEmpty() && base != null && baseKey == null ? base : current);
        FrameLayout wrap = new FrameLayout(this);
        wrap.setPadding(pad, pad / 2, pad, 0);
        wrap.addView(field);
        new AlertDialog.Builder(this)
                .setTitle(R.string.change_title)
                .setMessage(R.string.hint_address)
                .setView(wrap)
                .setPositiveButton(R.string.connect, (d, w) -> {
                    String url = field.getText().toString().trim();
                    if (!url.isEmpty()) {
                        diag.add("setup", "server changed in settings");
                        useServer(normalize(url));
                    }
                })
                .setNegativeButton(R.string.cancel, null)
                .show();
    }

    // ---------- lifecycle ----------

    @Override
    protected void onResume() {
        super.onResume();
        listenForChips();
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        if (cm != null && netCallback == null) {
            netCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    runOnUiThread(MainActivity.this::retryOrRecheck);
                }

                @Override
                public void onLost(Network network) {
                    runOnUiThread(MainActivity.this::recheck);
                }
            };
            cm.registerDefaultNetworkCallback(netCallback);
        }
        retryOrRecheck();
    }

    /** Error screen showing: try again by itself. Otherwise make sure the address in use still answers. */
    private void retryOrRecheck() {
        if (isFinishing() || isDestroyed()) {
            return;
        }
        if (base == null) {
            if (!connecting && errorBox.getVisibility() == View.VISIBLE && !urlField.hasFocus()) {
                connect("");
            }
        } else {
            recheck();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (nfc != null) {
            try {
                nfc.disableForegroundDispatch(this);
            } catch (RuntimeException e) {
                diag.add("nfc", "switch off failed: " + e);
            }
        }
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        if (cm != null && netCallback != null) {
            cm.unregisterNetworkCallback(netCallback);
            netCallback = null;
        }
    }

    @Override
    protected void onDestroy() {
        if (tones != null) {
            tones.release();
            tones = null;
        }
        io.shutdownNow();
        nfcIo.shutdownNow();
        super.onDestroy();
    }

    private static void run(ExecutorService pool, Runnable job) {
        try {
            pool.execute(job);
        } catch (RejectedExecutionException ignored) {
            // the activity is closing
        }
    }

    // ---------- NFC ----------

    /** Foreground dispatch: while the app is in front, Android hands it every chip as a new intent. */
    private void prepareNfc() {
        if (nfc == null) {
            return;
        }
        Intent self = new Intent(this, getClass()).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // Android fills the chip into the intent, so from Android 12 on it has to be mutable.
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
        nfcIntent = PendingIntent.getActivity(this, 0, self, flags);

        IntentFilter ndef = new IntentFilter(NfcAdapter.ACTION_NDEF_DISCOVERED);
        try {
            ndef.addDataType("*/*");
        } catch (IntentFilter.MalformedMimeTypeException e) {
            throw new IllegalStateException(e);
        }
        IntentFilter tech = new IntentFilter(NfcAdapter.ACTION_TECH_DISCOVERED);
        tech.addCategory(Intent.CATEGORY_DEFAULT);
        nfcFilters = new IntentFilter[]{ndef, tech};
        // Every chip type, so a stray card does not open some other app while the stock is in front.
        nfcTechs = new String[][]{
                {IsoDep.class.getName()}, {MifareClassic.class.getName()}, {MifareUltralight.class.getName()},
                {Ndef.class.getName()}, {NdefFormatable.class.getName()}, {NfcA.class.getName()}, {NfcB.class.getName()},
                {NfcBarcode.class.getName()}, {NfcF.class.getName()}, {NfcV.class.getName()}};
    }

    /** Switched on again on every resume; every chip pauses and resumes the activity once. */
    private void listenForChips() {
        if (nfc == null || nfcIntent == null) {
            return;
        }
        try {
            nfc.enableForegroundDispatch(this, nfcIntent, nfcFilters, nfcTechs);
        } catch (RuntimeException e) {
            diag.add("nfc", "switch on failed: " + e);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (takeConnectLink(intent)) {
            return;
        }
        String open = openFragment(intent);
        if (!open.isEmpty()) {
            if (pageReady && base != null) {
                web.evaluateJavascript("location.hash=" + JSONObject.quote(open), null);
            } else {
                connect(open);
            }
            return;
        }
        String action = intent == null ? null : intent.getAction();
        if (!NfcAdapter.ACTION_TECH_DISCOVERED.equals(action) && !NfcAdapter.ACTION_NDEF_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TAG_DISCOVERED.equals(action)) {
            return;
        }
        final Tag tag = tagOf(intent);
        if (tag == null) {
            diag.add("chip", "intent without chip");
            return;
        }
        byte[] id = tag.getId();
        StringBuilder techs = new StringBuilder();
        for (String t : tag.getTechList()) {
            techs.append(techs.length() == 0 ? "" : ",").append(t.substring(t.lastIndexOf('.') + 1));
        }
        diag.add("chip", "uid=" + (id == null ? "?" : BambuTag.hex(id, 0, id.length)) + " " + techs);
        run(nfcIo, () -> readChip(tag));
    }

    @SuppressWarnings("deprecation")
    private static Tag tagOf(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(NfcAdapter.EXTRA_TAG, Tag.class);
        }
        return intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
    }

    /** Background thread: read the chip, then hand the result (or the reason it failed) to the page. */
    private void readChip(Tag tag) {
        long started = SystemClock.elapsedRealtime();
        String json;
        boolean ok = false;
        try {
            BambuTag.Chip chip = BambuTag.read(tag);
            json = toJson(chip);
            ok = true;
            diag.add("read ok", "ms=" + (SystemClock.elapsedRealtime() - started) + " retries=" + chip.retries
                    + " tray=" + chip.trayUid.substring(0, Math.min(8, chip.trayUid.length())));
        } catch (BambuTag.ReadException e) {
            String sticker = e.reason == BambuTag.Reason.NO_MIFARE ? Sticker.uidOf(tag.getId()) : null;
            if (sticker != null) {
                // Not a Bambu Lab chip but an NFC sticker: the page asks the server which spool carries it.
                diag.add("sticker", "ms=" + (SystemClock.elapsedRealtime() - started));
                json = stickerJson(sticker);
                ok = true;
            } else {
                diag.add("read failed", "ms=" + (SystemClock.elapsedRealtime() - started) + " " + e.diag);
                json = errorJson(e.reason, chipText(e.reason), e.reason == BambuTag.Reason.UNREADABLE ? e.diag : "");
            }
        } catch (RuntimeException e) {
            // Never lose a scan without a word.
            diag.add("read crashed", e.toString());
            json = errorJson(BambuTag.Reason.TOO_SHORT, chipText(BambuTag.Reason.TOO_SHORT), "");
        }
        final String payload = json;
        final boolean read = ok;
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            feedback(read);
            deliver(payload);
            web.postDelayed(this::uploadDiag, 1500);
        });
    }

    private static String toJson(BambuTag.Chip chip) {
        JSONObject o = new JSONObject();
        try {
            o.put("tagUid", chip.tagUid);
            o.put("variantId", chip.variantId);
            o.put("materialId", chip.materialId);
            o.put("type", chip.type);
            o.put("detail", chip.detail);
            o.put("color", chip.color);
            o.put("weight", chip.weight);
            o.put("trayUid", chip.trayUid);
            o.put("made", chip.made);
        } catch (JSONException ignored) {
            // strings and ints always fit
        }
        return o.toString();
    }

    private static String stickerJson(String uid) {
        JSONObject o = new JSONObject();
        try {
            o.put("sticker", uid);
        } catch (JSONException ignored) {
            // a plain string always fits
        }
        return o.toString();
    }

    private String chipText(BambuTag.Reason reason) {
        switch (reason) {
            case NOT_BAMBU:
                return getString(R.string.chip_not_bambu);
            case NO_MIFARE:
                return getString(R.string.chip_no_mifare);
            case UNREADABLE:
                return getString(R.string.chip_unreadable);
            default:
                return getString(R.string.chip_too_short);
        }
    }

    /** The code lets the page show its own wording in its own language; the sentence is for older pages. */
    private static String errorJson(BambuTag.Reason reason, String message, String detail) {
        JSONObject o = new JSONObject();
        try {
            o.put("code", reason.code);
            o.put("error", message);
            if (!detail.isEmpty()) {
                o.put("detail", detail.length() > 80 ? detail.substring(0, 80) : detail);
            }
        } catch (JSONException ignored) {
            // a plain string always fits
        }
        return o.toString();
    }

    private void deliver(String json) {
        if (!pageReady) {
            pendingTag = json;
            diag.add("deliver", "kept, page not ready (address " + (base == null ? "none" : "set") + ", connecting " + connecting + ")");
            if (base == null && !connecting) {
                connect("");
            }
            return;
        }
        String js = "(function(){try{if(!window.__lupznTag)return 'no handler';window.__lupznTag(" + json + ");return 'ok';}"
                + "catch(e){return 'error: '+e.message;}})()";
        web.evaluateJavascript(js, value -> diag.add("deliver", "page says " + value));
    }

    private void flushPendingTag() {
        if (pendingTag != null) {
            String json = pendingTag;
            pendingTag = null;
            deliver(json);
        }
    }

    /** Sends what the log has collected to the stock server. Failed uploads stay in the log for the next try. */
    private void uploadDiag() {
        final String url = base;
        final String key = baseKey;
        if (url == null) {
            return;
        }
        final List<String> events = diag.take();
        if (events.isEmpty()) {
            return;
        }
        final String body = "{\"src\":\"app\",\"v\":" + Diag.quote(BuildConfig.VERSION_NAME) + ",\"model\":" + Diag.quote(Build.MODEL)
                + ",\"sdk\":" + Build.VERSION.SDK_INT + ",\"session\":" + Diag.quote(session) + ",\"events\":[" + TextUtils.join(",", events) + "]}";
        try {
            io.execute(() -> {
                if (!Routes.post(url + "api/app/log", key, body)) {
                    diag.putBack(events);
                }
            });
        } catch (RejectedExecutionException e) {
            diag.putBack(events);
        }
    }

    @Override
    public void onBackPressed() {
        if (errorBox.getVisibility() != View.VISIBLE && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}

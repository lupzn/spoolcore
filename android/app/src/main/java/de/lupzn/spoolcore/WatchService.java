package de.lupzn.spoolcore;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Watches the stock for spools swapped in the printer and tells the phone. Asks the server every 15 seconds, at home
 * directly, on the road over the public address with the app key. No cloud: the phone asks, the server never pushes.
 * While it runs, Android shows a quiet notification that it does.
 */
public final class WatchService extends Service {

    static final String PREFS = "spoolcore";
    static final String PREF_WATCH = "watch";         // on unless switched off in the settings
    private static final String PREF_SHOWN = "shown"; // change ids with a notification on the phone
    private static final String CH_WATCH = "watch";
    private static final String CH_CHANGES = "changes";
    private static final String ACTION_CONFIRM = "de.lupzn.spoolcore.CONFIRM";
    private static final String EXTRA_ID = "id";
    private static final String EXTRA_SPOOL = "spool";
    static final String EXTRA_OPEN = "open";
    private static final int ONGOING = 1;
    private static final long EVERY_MS = 15000;

    private HandlerThread thread;
    private Handler handler;
    private SharedPreferences prefs;
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            poll();
            handler.postDelayed(this, EVERY_MS);
        }
    };

    /** Starts the watch if it is switched on and the app knows a stock. */
    static void startIfWanted(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, MODE_PRIVATE);
        boolean known = !p.getString("server", "").isEmpty() || !BuildConfig.DEFAULT_SERVER.isEmpty();
        if (!known || !p.getBoolean(PREF_WATCH, true)) {
            return;
        }
        try {
            ctx.startForegroundService(new Intent(ctx, WatchService.class));
        } catch (RuntimeException e) {
            // Android refused (e.g. started from the background on a newer system): the next app start tries again.
        }
    }

    static void stop(Context ctx) {
        ctx.stopService(new Intent(ctx, WatchService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel quiet = new NotificationChannel(CH_WATCH, getString(R.string.watch_channel), NotificationManager.IMPORTANCE_MIN);
        quiet.setShowBadge(false);
        nm.createNotificationChannel(quiet);
        nm.createNotificationChannel(new NotificationChannel(CH_CHANGES, getString(R.string.changes_channel), NotificationManager.IMPORTANCE_HIGH));
        thread = new HandlerThread("watch");
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification ongoing = new Notification.Builder(this, CH_WATCH)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(getString(R.string.watch_running))
                .setContentIntent(openApp(null))
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(ONGOING, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(ONGOING, ongoing);
        }
        if (intent != null && ACTION_CONFIRM.equals(intent.getAction())) {
            final String id = intent.getStringExtra(EXTRA_ID);
            final long spool = intent.getLongExtra(EXTRA_SPOOL, -1);
            handler.post(() -> confirm(id, spool));
        }
        handler.removeCallbacks(tick);
        handler.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        thread.quitSafely();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** Where the stock answers right now: {address, key}. Key null at home. Null when it answers nowhere. */
    private String[] route() {
        String lan = prefs.getString("server", "");
        if (lan.isEmpty()) {
            lan = BuildConfig.DEFAULT_SERVER;
        }
        if (!lan.isEmpty() && Routes.probe(lan, null, Routes.LAN_TIMEOUT_MS) == Routes.OK) {
            return new String[]{lan, null};
        }
        String pub = prefs.getString("public", null);
        String key = prefs.getString("key", null);
        if (pub != null && key != null && Routes.probe(pub, key, Routes.PUBLIC_TIMEOUT_MS) == Routes.OK) {
            return new String[]{pub, key};
        }
        return null;
    }

    private void poll() {
        String[] r = route();
        if (r == null) {
            return;
        }
        String json = Routes.get(r[0] + "api/slot-changes", r[1], Routes.PUBLIC_TIMEOUT_MS, Locale.getDefault().getLanguage());
        if (json == null) {
            return;
        }
        List<Changes.Change> now;
        try {
            now = Changes.parse(json);
        } catch (Exception e) {
            return;
        }
        Set<String> shown = new HashSet<>(prefs.getStringSet(PREF_SHOWN, new HashSet<>()));
        NotificationManager nm = getSystemService(NotificationManager.class);
        for (String id : Changes.gone(now, shown)) {
            nm.cancel(Changes.notificationId(id));
            shown.remove(id);
        }
        for (Changes.Change c : Changes.fresh(now, shown)) {
            nm.notify(Changes.notificationId(c.id), note(c));
            shown.add(c.id);
        }
        prefs.edit().putStringSet(PREF_SHOWN, shown).apply();
    }

    private Notification note(Changes.Change c) {
        Notification.Builder b = new Notification.Builder(this, CH_CHANGES)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(c.title)
                .setContentText(c.body)
                .setStyle(new Notification.BigTextStyle().bigText(c.body))
                .setContentIntent(openApp("#/drucker"))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER);
        if (c.spoolId != null) {
            Intent ok = new Intent(this, WatchService.class).setAction(ACTION_CONFIRM)
                    .putExtra(EXTRA_ID, c.id).putExtra(EXTRA_SPOOL, c.spoolId.longValue());
            PendingIntent pi = PendingIntent.getService(this, Changes.notificationId(c.id), ok,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.addAction(new Notification.Action.Builder(null, getString(R.string.confirm), pi).build());
        }
        return b.build();
    }

    private PendingIntent openApp(String fragment) {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (fragment != null) {
            i.putExtra(EXTRA_OPEN, fragment);
        }
        return PendingIntent.getActivity(this, fragment == null ? 0 : 1, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** "Confirm" in the notification: the recognised spool sits in the slot. */
    private void confirm(String id, long spool) {
        if (id == null || spool < 0) {
            return;
        }
        String[] r = route();
        if (r == null) {
            return;
        }
        if (Routes.post(r[0] + "api/slot-changes/" + id, r[1], "{\"spoolId\":" + spool + "}")) {
            getSystemService(NotificationManager.class).cancel(Changes.notificationId(id));
        }
        poll();
    }
}

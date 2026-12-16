package de.lupzn.spoolcore;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The two ways to the stock server and how the app tells them apart.
 *
 * At home the app talks to the stock server directly, no login. From outside it uses the public address, which
 * only answers requests that carry the app key. The app fetches that key from the server while it is in
 * the home network ({@link #pair}), so nobody has to type anything.
 *
 * Plain java.net only, so the unit test can run the same code against a real server.
 */
final class Routes {

    static final int DOWN = 0;      // no answer, or something else lives at that address
    static final int OK = 1;
    static final int DENIED = -1;   // reachable, but the key is missing or wrong

    static final int LAN_TIMEOUT_MS = 1500;
    static final int PUBLIC_TIMEOUT_MS = 7000;

    private static final Pattern KEY = Pattern.compile("\"key\"\\s*:\\s*\"([0-9a-f]{64})\"");
    // https only, so the key never travels in the clear outside the home network.
    static final Pattern URL_FIELD = Pattern.compile("\"url\"\\s*:\\s*\"(https://[a-z0-9.-]+(?::\\d+)?/(?:[A-Za-z0-9._~/-]*/)?)\"");

    private Routes() {
    }

    /** Is the stock behind this address? {@code key} is null in the home network. */
    static int probe(String base, String key, int timeoutMs) {
        HttpURLConnection c = null;
        try {
            c = open(base + "health", timeoutMs);
            if (key != null) {
                c.setRequestProperty("Cookie", "spoolcore_key=" + key);
            }
            int code = c.getResponseCode();
            if (code == 401) {
                return DENIED;
            }
            // The marker keeps the app from mistaking a stranger's device in another network with the same address range for the stock server.
            return code == 200 && body(c).contains("\"spoolcore\"") ? OK : DOWN;
        } catch (IOException | RuntimeException e) {
            return DOWN;
        } finally {
            if (c != null) {
                c.disconnect();
            }
        }
    }

    /** Home network only: {key, public address}. Null when the server has no key to give; the address may be null. */
    static String[] pair(String lanBase) {
        HttpURLConnection c = null;
        try {
            c = open(lanBase + "api/app/key", LAN_TIMEOUT_MS);
            if (c.getResponseCode() != 200) {
                return null;
            }
            String json = body(c);
            Matcher k = KEY.matcher(json);
            if (!k.find()) {
                return null;
            }
            Matcher u = URL_FIELD.matcher(json);
            return new String[]{k.group(1), u.find() ? u.group(1) : null};
        } catch (IOException | RuntimeException e) {
            return null;
        } finally {
            if (c != null) {
                c.disconnect();
            }
        }
    }

    /** Sends a small JSON document, for the diagnostics log. {@code key} is null in the home network. */
    static boolean post(String url, String key, String json) {
        HttpURLConnection c = null;
        try {
            c = open(url, PUBLIC_TIMEOUT_MS);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            if (key != null) {
                c.setRequestProperty("Cookie", "spoolcore_key=" + key);
            }
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = c.getOutputStream()) {
                out.write(body);
            }
            return c.getResponseCode() == 200;
        } catch (IOException | RuntimeException e) {
            return false;
        } finally {
            if (c != null) {
                c.disconnect();
            }
        }
    }

    /** Reads a JSON answer (up to 256 KB), in the phone's language. Null when the server does not answer with 200. */
    static String get(String url, String key, int timeoutMs, String lang) {
        HttpURLConnection c = null;
        try {
            c = open(url, timeoutMs);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("x-spoolcore-lang", lang);
            if (key != null) {
                c.setRequestProperty("Cookie", "spoolcore_key=" + key);
            }
            if (c.getResponseCode() != 200) {
                return null;
            }
            return body(c, 256 * 1024);
        } catch (IOException | RuntimeException e) {
            return null;
        } finally {
            if (c != null) {
                c.disconnect();
            }
        }
    }

    /** Cookie line for the WebView, limited to the app's own path on the public host. */
    static String cookie(String publicBase, String key) {
        String path = URI.create(publicBase).getPath();
        if (path == null || path.isEmpty()) {
            path = "/";
        } else if (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        return "spoolcore_key=" + key + "; Path=" + path + "; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax";
    }

    private static HttpURLConnection open(String url, int timeoutMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(timeoutMs);
        c.setReadTimeout(timeoutMs);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        return c;
    }

    private static String body(HttpURLConnection c) throws IOException {
        return body(c, 4096);
    }

    private static String body(HttpURLConnection c, int limit) throws IOException {
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < limit) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}

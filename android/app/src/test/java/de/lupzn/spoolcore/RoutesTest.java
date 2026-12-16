package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import org.junit.Test;

public class RoutesTest {

    private static final String SOME_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    @Test
    public void cookieIsLimitedToTheAppPath() {
        assertEquals("spoolcore_key=" + SOME_KEY + "; Path=/spoolcore; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax",
                Routes.cookie("https://spoolcore.example.org/spoolcore/", SOME_KEY));
        assertTrue(Routes.cookie("https://example.test/", SOME_KEY).contains("; Path=/;"));
    }

    @Test
    public void deadAddressIsDown() {
        // TEST-NET-1 (RFC 5737), never routed.
        assertEquals(Routes.DOWN, Routes.probe("http://192.0.2.1:3080/", null, 600));
    }

    /**
     * Runs the app's own code against a real stock server: home route, pairing, public route with and
     * without key. Skipped unless android/local.properties names one (spoolcore.defaultServer). Never prints the key.
     */
    @Test
    public void liveRoutes() {
        String home = System.getProperty("spoolcore.liveServer", "");
        assumeTrue("no server configured", !home.isEmpty());
        assumeTrue("server not reachable from here", Routes.probe(home, null, Routes.LAN_TIMEOUT_MS) == Routes.OK);

        String[] paired = Routes.pair(home);
        assumeTrue("server has no public port switched on", paired != null);
        assertEquals(64, paired[0].length());
        assumeTrue("server names no public address", paired[1] != null);
        assertTrue(paired[1].startsWith("https://"));

        assertEquals(Routes.OK, Routes.probe(paired[1], paired[0], Routes.PUBLIC_TIMEOUT_MS));
        assertEquals(Routes.DENIED, Routes.probe(paired[1], null, Routes.PUBLIC_TIMEOUT_MS));
        assertEquals(Routes.DENIED, Routes.probe(paired[1], SOME_KEY, Routes.PUBLIC_TIMEOUT_MS));
        // The key is not handed out through the public address.
        assertEquals(null, Routes.pair(paired[1]));
    }

    /** The diagnostics upload, against a throwaway instance only (spoolcore.testServer), so a real log stays clean. */
    @Test
    public void postsDiagnosticsToTheTestInstance() {
        String test = System.getProperty("spoolcore.testServer", "");
        assumeTrue("no test instance configured", !test.isEmpty());
        assumeTrue("test instance not running", Routes.probe(test, null, Routes.LAN_TIMEOUT_MS) == Routes.OK);
        Diag d = new Diag();
        d.add("selftest", "from RoutesTest, quotes \" and umlauts äöü");
        String body = "{\"src\":\"test\",\"v\":\"0\",\"model\":\"pc\",\"sdk\":0,\"session\":\"unit\",\"events\":[" + String.join(",", d.take()) + "]}";
        assertTrue(Routes.post(test + "api/app/log", null, body));
    }

    @Test
    public void onlyHttpsAddressesAreAcceptedForOutside() {
        // pair() reads the address from the server's answer; a plain http address must not be taken over.
        java.util.regex.Matcher ok = Routes.URL_FIELD.matcher("{\"key\":\"x\",\"url\":\"https://spoolcore.example.org/spoolcore/\"}");
        assertTrue(ok.find());
        assertEquals("https://spoolcore.example.org/spoolcore/", ok.group(1));
        assertTrue(!Routes.URL_FIELD.matcher("{\"url\":\"http://spoolcore.example.org/\"}").find());
    }
}

package dev.timeboprint

import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.ServerConnectionResolver
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerConnectionResolverTest {
    @Test
    fun parseStructuredUrl_defaultsBlankToHttpPort5173() {
        val parsed = ServerConnectionResolver.parseStructuredUrl("")
        assertEquals("http", parsed.scheme)
        assertEquals("", parsed.host)
        assertEquals("5173", parsed.port)
    }

    @Test
    fun parseStructuredUrl_handlesExplicitHttpAndPort() {
        val parsed = ServerConnectionResolver.parseStructuredUrl("http://192.168.1.42:5173/")
        assertEquals("http", parsed.scheme)
        assertEquals("192.168.1.42", parsed.host)
        assertEquals("5173", parsed.port)
        assertEquals("http://192.168.1.42:5173", parsed.compose())
    }

    @Test
    fun parseStructuredUrl_handlesHttpsWithoutPortAndSubpath() {
        val parsed = ServerConnectionResolver.parseStructuredUrl("https://planner.example.com/timebo/")
        assertEquals("https", parsed.scheme)
        assertEquals("planner.example.com/timebo", parsed.host)
        assertEquals("", parsed.port)
        assertEquals("https://planner.example.com/timebo", parsed.compose())
    }

    @Test
    fun parseStructuredUrl_handlesIpv6WithPort() {
        val parsed = ServerConnectionResolver.parseStructuredUrl("http://[::1]:5173")
        assertEquals("http", parsed.scheme)
        assertEquals("[::1]", parsed.host)
        assertEquals("5173", parsed.port)
        assertEquals("http://[::1]:5173", parsed.compose())
    }

    @Test
    fun composeStructuredUrl_honorsFullUrlPastedIntoHostField() {
        val composed = ServerConnectionResolver.composeStructuredUrl(
            scheme = "http",
            host = "https://my-box.ts.net:8443/",
            port = "5173",
        )
        assertEquals("https://my-box.ts.net:8443", composed)
    }

    @Test
    fun composeStructuredUrl_preservesEmbeddedPortWhenPortFieldEmpty() {
        val composed = ServerConnectionResolver.composeStructuredUrl(
            scheme = "http",
            host = "100.64.1.12:5173",
            port = "",
        )
        assertEquals("http://100.64.1.12:5173", composed)
    }

    @Test
    fun normalizeUrl_prependsHttpAndStripsTrailingSlash() {
        assertEquals("http://192.168.1.10:5173", ServerConnectionResolver.normalizeUrl("192.168.1.10:5173/"))
        assertEquals("https://timebo.example.com", ServerConnectionResolver.normalizeUrl("https://timebo.example.com///"))
        assertEquals("", ServerConnectionResolver.normalizeUrl("   "))
    }

    @Test
    fun resolveBestEndpoint_prefersLocalWhenHealthy() = runTest {
        val localServer = MockWebServer()
        val remoteServer = MockWebServer()
        localServer.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"ok":true,"app":"timeboprint","version":"1.8.0"}""")
        )
        remoteServer.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"ok":true,"app":"timeboprint","version":"1.8.0"}""")
        )
        localServer.start()
        remoteServer.start()

        try {
            val result = ServerConnectionResolver.resolveBestEndpoint(
                localUrlRaw = localServer.url("/").toString(),
                remoteUrlRaw = remoteServer.url("/").toString(),
                localTimeoutMs = 1500L,
                remoteTimeoutMs = 2000L,
            )
            assertTrue(result.isSuccess)
            val resolved = result.getOrThrow()
            assertEquals(ConnectionKind.LOCAL, resolved.kind)
            assertEquals("1.8.0", resolved.health.version)
            assertEquals(1, localServer.requestCount)
            assertEquals(0, remoteServer.requestCount)
        } finally {
            localServer.shutdown()
            remoteServer.shutdown()
        }
    }

    @Test
    fun resolveBestEndpoint_failsOverFromUnhealthyLocalToRemote() = runTest {
        val localServer = MockWebServer()
        val remoteServer = MockWebServer()
        localServer.enqueue(MockResponse().setResponseCode(503).setBody("unavailable"))
        remoteServer.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"ok":true,"app":"timeboprint","version":"1.8.0"}""")
        )
        localServer.start()
        remoteServer.start()

        try {
            val result = ServerConnectionResolver.resolveBestEndpoint(
                localUrlRaw = localServer.url("/").toString(),
                remoteUrlRaw = remoteServer.url("/").toString(),
                localTimeoutMs = 1500L,
                remoteTimeoutMs = 2000L,
            )
            assertTrue(result.isSuccess)
            val resolved = result.getOrThrow()
            assertEquals(ConnectionKind.REMOTE, resolved.kind)
            assertEquals(remoteServer.url("/").toString().trimEnd('/'), resolved.activeUrl)
        } finally {
            localServer.shutdown()
            remoteServer.shutdown()
        }
    }

    @Test
    fun probeServer_rejectsUnrelatedServiceHealth() = runTest {
        val otherServer = MockWebServer()
        otherServer.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"ok":true,"app":"some-other-service"}""")
        )
        otherServer.start()

        try {
            val result = ServerConnectionResolver.probeServer(otherServer.url("/").toString())
            assertTrue(result.isFailure)
        } finally {
            otherServer.shutdown()
        }
    }

    @Test
    fun classifyScannedPairingUrl_routesLanToLocalAndTailscaleToRemote() {
        val lan = ServerConnectionResolver.classifyScannedPairingUrl("http://192.168.1.42:5173")
        assertNotNull(lan)
        assertEquals(ConnectionKind.LOCAL, lan!!.target)
        assertEquals("http://192.168.1.42:5173", lan.url.compose())

        val tailscaleIp = ServerConnectionResolver.classifyScannedPairingUrl("http://100.88.12.5:5173/")
        assertNotNull(tailscaleIp)
        assertEquals(ConnectionKind.REMOTE, tailscaleIp!!.target)
        assertEquals("http://100.88.12.5:5173", tailscaleIp.url.compose())

        val tailscaleDns = ServerConnectionResolver.classifyScannedPairingUrl("http://my-pc.tail1234.ts.net:5173")
        assertNotNull(tailscaleDns)
        assertEquals(ConnectionKind.REMOTE, tailscaleDns!!.target)

        val httpsRemote = ServerConnectionResolver.classifyScannedPairingUrl("https://planner.example.com")
        assertNotNull(httpsRemote)
        assertEquals(ConnectionKind.REMOTE, httpsRemote!!.target)

        assertNull(ServerConnectionResolver.classifyScannedPairingUrl("not-a-url"))
        assertNull(ServerConnectionResolver.classifyScannedPairingUrl("http://"))
    }
}

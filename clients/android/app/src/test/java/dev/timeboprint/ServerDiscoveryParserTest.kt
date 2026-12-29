package dev.timeboprint

import dev.timeboprint.data.ServerDiscovery
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class ServerDiscoveryParserTest {
    @Test
    fun parsesValidTimeboPrintDiscoveryPayloadWithLanAndTailscale() {
        val raw = """
            {
              "app": "timeboprint",
              "name": "DESKTOP-STUDIO",
              "port": 5173,
              "version": "1.8.0",
              "lanIps": ["192.168.1.50", "192.168.56.1"],
              "tailscaleIp": "100.88.12.34"
            }
        """.trimIndent()

        val server = ServerDiscovery.parseDiscoveryResponse(raw, senderIp = "192.168.1.50")
        assertNotNull(server)
        assertEquals("DESKTOP-STUDIO", server!!.name)
        assertEquals(5173, server.port)
        assertEquals("1.8.0", server.version)
        assertEquals("http://192.168.1.50:5173", server.primaryLocalUrl)
        assertEquals("http://100.88.12.34:5173", server.remoteTailscaleUrl)
        assertEquals(2, server.lanIps.size)
    }

    @Test
    fun fallsBackToSenderIpAndDefaultPortWhenFieldsMissing() {
        val raw = """{"app":"timeboprint","name":"MyPC"}"""
        val server = ServerDiscovery.parseDiscoveryResponse(raw, senderIp = "10.0.0.15")
        assertNotNull(server)
        assertEquals(5173, server!!.port)
        assertEquals("http://10.0.0.15:5173", server.primaryLocalUrl)
        assertNull(server.remoteTailscaleUrl)
    }

    @Test
    fun rejectsNonTimeboPrintOrMalformedDatagrams() {
        assertNull(ServerDiscovery.parseDiscoveryResponse(""))
        assertNull(ServerDiscovery.parseDiscoveryResponse("not-json"))
        assertNull(
            ServerDiscovery.parseDiscoveryResponse(
                """{"app":"jellyfin","name":"Media","port":8096,"lanIps":["192.168.1.10"]}"""
            )
        )
        // Valid app, but zero reachable IPs and no senderIp
        assertNull(
            ServerDiscovery.parseDiscoveryResponse(
                """{"app":"timeboprint","name":"Ghost","port":5173,"lanIps":[]}""",
                senderIp = null,
            )
        )
    }

    @Test
    fun dedupesDuplicateLanRepliesKeepingFirst() {
        val first = ServerDiscovery.parseDiscoveryResponse(
            """{"app":"timeboprint","name":"PC-1","port":5173,"lanIps":["192.168.1.50"]}"""
        )!!
        val duplicate = ServerDiscovery.parseDiscoveryResponse(
            """{"app":"timeboprint","name":"PC-1","port":5173,"lanIps":["192.168.1.50"]}"""
        )!!
        val second = ServerDiscovery.parseDiscoveryResponse(
            """{"app":"timeboprint","name":"PC-2","port":5173,"lanIps":["192.168.1.60"]}"""
        )!!

        val deduped = ServerDiscovery.dedupe(listOf(first, duplicate, second))
        assertEquals(2, deduped.size)
        assertEquals("PC-1", deduped[0].name)
        assertEquals("PC-2", deduped[1].name)
    }
}

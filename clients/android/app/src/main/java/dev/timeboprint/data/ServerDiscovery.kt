package dev.timeboprint.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException

data class DiscoveredServer(
    val name: String,
    val port: Int,
    val version: String = "",
    val lanIps: List<String> = emptyList(),
    val tailscaleIp: String? = null,
    val senderIp: String? = null,
) {
    val primaryLocalUrl: String
        get() {
            val ip = lanIps.firstOrNull { it.isNotBlank() }
                ?: senderIp?.takeIf { it.isNotBlank() }
                ?: return ""
            return "http://$ip:$port"
        }

    val remoteTailscaleUrl: String?
        get() = tailscaleIp?.takeIf { it.isNotBlank() }?.let { "http://$it:$port" }

    val allLocalUrls: List<String>
        get() {
            val ips = linkedSetOf<String>()
            lanIps.filter { it.isNotBlank() }.forEach { ips.add(it.trim()) }
            senderIp?.trim()?.takeIf { it.isNotEmpty() && !it.startsWith("100.") }?.let { ips.add(it) }
            return ips.map { "http://$it:$port" }
        }
}

@Serializable
private data class TimeboDiscoveryResponseDto(
    @SerialName("app") val app: String? = null,
    @SerialName("name") val name: String? = null,
    @SerialName("port") val port: Int? = null,
    @SerialName("version") val version: String? = null,
    @SerialName("lanIps") val lanIps: List<String> = emptyList(),
    @SerialName("tailscaleIp") val tailscaleIp: String? = null,
)

/**
 * TimeboPrint LAN auto-discovery: UDP broadcast `{"discover":"timeboprint"}` to port 5174.
 * Servers reply with:
 * `{"app":"timeboprint","name":"<hostname>","port":5173,"version":"<ver>","lanIps":[...],"tailscaleIp":...}`
 */
object ServerDiscovery {
    const val DISCOVERY_PORT = 5174
    const val DEFAULT_HTTP_PORT = 5173
    const val DISCOVERY_MESSAGE = """{"discover":"timeboprint"}"""

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    /** Pure parser (unit-tested): returns null for non-TimeboPrint or address-less datagrams. */
    fun parseDiscoveryResponse(raw: String, senderIp: String? = null): DiscoveredServer? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val dto = runCatching {
            json.decodeFromString(TimeboDiscoveryResponseDto.serializer(), trimmed)
        }.getOrNull() ?: return null

        if (!dto.app.equals("timeboprint", ignoreCase = true)) {
            return null
        }

        val port = dto.port?.takeIf { it in 1..65535 } ?: DEFAULT_HTTP_PORT
        val cleanLanIps = dto.lanIps
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
        val cleanSender = senderIp?.trim()?.takeIf { it.isNotEmpty() }
        val cleanTailscale = dto.tailscaleIp?.trim()?.takeIf { it.isNotEmpty() }

        val resolvedLanIps = if (cleanLanIps.isNotEmpty()) {
            cleanLanIps
        } else if (cleanSender != null) {
            listOf(cleanSender)
        } else {
            emptyList()
        }

        if (resolvedLanIps.isEmpty() && cleanTailscale == null) {
            return null
        }

        return DiscoveredServer(
            name = dto.name?.trim().orEmpty().ifBlank { "TimeboPrint" },
            port = port,
            version = dto.version?.trim().orEmpty(),
            lanIps = resolvedLanIps,
            tailscaleIp = cleanTailscale,
            senderIp = cleanSender,
        )
    }

    /** Deduplicates discovered servers by primary endpoint (falling back to name:port). */
    fun dedupe(servers: List<DiscoveredServer>): List<DiscoveredServer> {
        val seen = HashSet<String>()
        return servers.filter { srv ->
            val key = srv.primaryLocalUrl
                .ifBlank { srv.remoteTailscaleUrl.orEmpty() }
                .ifBlank { "${srv.name}:${srv.port}" }
                .lowercase()
            seen.add(key)
        }
    }

    private fun collectBroadcastTargets(): List<InetAddress> {
        val targets = linkedSetOf<InetAddress>()
        runCatching { targets.add(InetAddress.getByName("255.255.255.255")) }
        runCatching {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                for (ifaceAddr in iface.interfaceAddresses) {
                    val bcast = ifaceAddr.broadcast ?: continue
                    targets.add(bcast)
                }
            }
        }
        return targets.toList()
    }

    suspend fun discoverLocalServers(timeoutMs: Long = 1600L): List<DiscoveredServer> =
        withContext(Dispatchers.IO) {
            val found = ArrayList<DiscoveredServer>()
            var socket: DatagramSocket? = null
            try {
                socket = DatagramSocket().apply {
                    broadcast = true
                    soTimeout = 350
                }
                val payload = DISCOVERY_MESSAGE.toByteArray(Charsets.UTF_8)
                for (target in collectBroadcastTargets()) {
                    runCatching {
                        socket.send(DatagramPacket(payload, payload.size, target, DISCOVERY_PORT))
                    }
                }

                val deadline = System.currentTimeMillis() + timeoutMs
                val buffer = ByteArray(4096)
                while (System.currentTimeMillis() < deadline) {
                    val packet = DatagramPacket(buffer, buffer.size)
                    try {
                        socket.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        continue
                    }
                    val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
                    val senderIp = packet.address?.hostAddress
                    parseDiscoveryResponse(text, senderIp)?.let { found.add(it) }
                }
            } catch (_: SecurityException) {
                // Restricted network — treat as nothing discovered.
            } catch (_: java.io.IOException) {
                // No broadcast route (e.g. mobile data / VPN-only) — ignore cleanly.
            } finally {
                runCatching { socket?.close() }
            }
            dedupe(found)
        }
}

package dev.timeboprint.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

data class StructuredServerUrl(
    val scheme: String = "http",
    val host: String = "",
    val port: String = ServerConnectionResolver.DEFAULT_PORT,
) {
    fun compose(): String = ServerConnectionResolver.composeStructuredUrl(scheme, host, port)
}

data class ResolvedEndpoint(
    val activeUrl: String,
    val kind: ConnectionKind,
    val health: HealthResponse,
)

data class ParsedPairingQr(
    val url: StructuredServerUrl,
    val target: ConnectionKind,
)

object ServerConnectionResolver {
    const val DEFAULT_PORT = "5173"
    const val DEFAULT_LOCAL_TIMEOUT_MS = 2500L
    const val DEFAULT_REMOTE_TIMEOUT_MS = 6000L

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    fun defaultPortForScheme(scheme: String): String =
        if (scheme.equals("https", ignoreCase = true)) "" else DEFAULT_PORT

    /**
     * Parses a raw URL (or host[:port][/path]) into a structured scheme / host / port triplet.
     * Blank input defaults to http:// + port 5173.
     */
    fun parseStructuredUrl(raw: String): StructuredServerUrl {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) {
            return StructuredServerUrl(scheme = "http", host = "", port = DEFAULT_PORT)
        }

        val scheme: String
        val remainder: String
        when {
            trimmed.startsWith("https://", ignoreCase = true) -> {
                scheme = "https"
                remainder = trimmed.substring(8)
            }
            trimmed.startsWith("http://", ignoreCase = true) -> {
                scheme = "http"
                remainder = trimmed.substring(7)
            }
            else -> {
                scheme = "http"
                remainder = trimmed
            }
        }

        val slashIdx = remainder.indexOf('/')
        val authority = if (slashIdx >= 0) remainder.substring(0, slashIdx) else remainder
        val pathSuffix = if (slashIdx >= 0) remainder.substring(slashIdx).trimEnd('/') else ""

        // Handle IPv6 literal like [::1]:5173
        if (authority.startsWith("[")) {
            val closeIdx = authority.indexOf(']')
            if (closeIdx > 0) {
                val hostPart = authority.substring(0, closeIdx + 1) + pathSuffix
                val afterBracket = authority.substring(closeIdx + 1)
                val portPart = if (afterBracket.startsWith(":")) {
                    afterBracket.substring(1).filter { it.isDigit() }
                } else {
                    ""
                }
                return StructuredServerUrl(scheme = scheme, host = hostPart, port = portPart)
            }
        }

        val colonIdx = authority.lastIndexOf(':')
        if (colonIdx > 0) {
            val candidatePort = authority.substring(colonIdx + 1)
            if (candidatePort.isNotEmpty() && candidatePort.all { it.isDigit() }) {
                val hostPart = authority.substring(0, colonIdx) + pathSuffix
                return StructuredServerUrl(scheme = scheme, host = hostPart, port = candidatePort)
            }
        }

        // No explicit port in the parsed URL -> leave port empty so https://domain.com stays clean
        // and explicit http://my-proxy doesn't silently force :5173.
        return StructuredServerUrl(
            scheme = scheme,
            host = (authority + pathSuffix).trim(),
            port = "",
        )
    }

    /**
     * Composes a normalized server URL from structured scheme ("http"/"https"), host/IP (optionally with base path),
     * and optional port. Gracefully handles users pasting a full URL into the host field.
     */
    fun composeStructuredUrl(
        scheme: String,
        host: String,
        port: String,
    ): String {
        val rawHost = host.trim()
        if (rawHost.isEmpty()) return ""

        // If user pasted a full http(s):// URL into the host box, honor its scheme & embedded port directly.
        if (rawHost.startsWith("http://", ignoreCase = true) || rawHost.startsWith("https://", ignoreCase = true)) {
            val parsed = parseStructuredUrl(rawHost)
            return composeClean(parsed.scheme, parsed.host, parsed.port)
        }

        val cleanScheme = if (scheme.equals("https", ignoreCase = true)) "https" else "http"
        val cleanPort = port.trim().filter { it.isDigit() }

        // If host itself already includes an explicit :port (and isn't bare IPv6), keep embedded port if port arg is blank
        val slashIdx = rawHost.indexOf('/')
        val authority = if (slashIdx >= 0) rawHost.substring(0, slashIdx) else rawHost
        val pathSuffix = if (slashIdx >= 0) rawHost.substring(slashIdx).trimEnd('/') else ""
        if (!authority.startsWith("[")) {
            val colonIdx = authority.lastIndexOf(':')
            if (colonIdx > 0) {
                val embeddedPort = authority.substring(colonIdx + 1)
                if (embeddedPort.isNotEmpty() && embeddedPort.all { it.isDigit() }) {
                    val hostOnly = authority.substring(0, colonIdx) + pathSuffix
                    val finalPort = cleanPort.ifBlank { embeddedPort }
                    return composeClean(cleanScheme, hostOnly, finalPort)
                }
            }
        }

        return composeClean(cleanScheme, rawHost.trimEnd('/'), cleanPort)
    }

    private fun composeClean(scheme: String, hostWithOptionalPath: String, portDigits: String): String {
        val trimmed = hostWithOptionalPath.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        val slashIdx = trimmed.indexOf('/')
        val hostOnly = if (slashIdx >= 0) trimmed.substring(0, slashIdx) else trimmed
        val pathSuffix = if (slashIdx >= 0) trimmed.substring(slashIdx) else ""
        val portSegment = if (portDigits.isNotEmpty()) ":$portDigits" else ""
        return "$scheme://$hostOnly$portSegment$pathSuffix".trimEnd('/')
    }

    fun normalizeUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        val withScheme = if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "http://$trimmed"
        }
        return withScheme.trimEnd('/')
    }

    /**
     * Parses a QR code payload produced by TimeboPrint desktop Settings (a plain http:// or https:// URL)
     * and classifies it as either LOCAL (LAN) or REMOTE (Tailscale 100.64.0.0/10, *.ts.net, or HTTPS).
     * Returns null if the scanned text is not a valid http(s) URL.
     */
    fun classifyScannedPairingUrl(raw: String): ParsedPairingQr? {
        val trimmed = raw.trim()
        if (!trimmed.startsWith("http://", ignoreCase = true) &&
            !trimmed.startsWith("https://", ignoreCase = true)
        ) {
            return null
        }
        val afterScheme = trimmed.substringAfter("://").trim().trimEnd('/')
        if (afterScheme.isEmpty()) {
            return null
        }
        val parsed = parseStructuredUrl(trimmed)
        val hostOnly = parsed.host.substringBefore('/').trim()
        if (hostOnly.isEmpty() || hostOnly.any { it.isWhitespace() }) {
            return null
        }
        val isRemote = parsed.scheme.equals("https", ignoreCase = true) ||
            hostOnly.endsWith(".ts.net", ignoreCase = true) ||
            isTailscaleIpv4(hostOnly)
        return ParsedPairingQr(
            url = parsed,
            target = if (isRemote) ConnectionKind.REMOTE else ConnectionKind.LOCAL,
        )
    }

    private fun isTailscaleIpv4(host: String): Boolean {
        val parts = host.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false
        return octets[0] == 100 && octets[1] in 64..127
    }

    suspend fun probeServer(
        rawUrl: String,
        timeoutMs: Long = DEFAULT_LOCAL_TIMEOUT_MS,
    ): Result<Pair<String, HealthResponse>> = withContext(Dispatchers.IO) {
        val url = normalizeUrl(rawUrl)
        if (url.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("Empty server URL"))
        }

        val client = OkHttpClient.Builder()
            .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .callTimeout(timeoutMs + 400L, TimeUnit.MILLISECONDS)
            .build()

        runCatching {
            val req = Request.Builder()
                .url("$url/api/health")
                .header("Accept", "application/json")
                .header("Cache-Control", "no-cache")
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    error("HTTP ${res.code}")
                }
                val body = res.body?.string().orEmpty()
                val health = json.decodeFromString(HealthResponse.serializer(), body)
                if (!health.ok) {
                    error("Server reported unhealthy status")
                }
                if (!health.app.isNullOrBlank() && !health.app.equals("timeboprint", ignoreCase = true)) {
                    error("Server at $url is not TimeboPrint (${health.app})")
                }
                url to health
            }
        }
    }

    /**
     * Tries the Local LAN URL first with a crisp 2.5s timeout, then seamlessly fails over to
     * Remote / Tailscale with a 6s timeout.
     */
    suspend fun resolveBestEndpoint(
        localUrlRaw: String,
        remoteUrlRaw: String,
        localTimeoutMs: Long = DEFAULT_LOCAL_TIMEOUT_MS,
        remoteTimeoutMs: Long = DEFAULT_REMOTE_TIMEOUT_MS,
        preferRemoteFirst: Boolean = false,
    ): Result<ResolvedEndpoint> {
        val localUrl = normalizeUrl(localUrlRaw)
        val remoteUrl = normalizeUrl(remoteUrlRaw)

        if (localUrl.isEmpty() && remoteUrl.isEmpty()) {
            return Result.failure(
                IllegalArgumentException("Enter a Local LAN or Remote / Tailscale TimeboPrint server URL.")
            )
        }

        val attempts = if (preferRemoteFirst) {
            listOf(
                Triple(remoteUrl, ConnectionKind.REMOTE, remoteTimeoutMs),
                Triple(localUrl, ConnectionKind.LOCAL, localTimeoutMs),
            )
        } else {
            listOf(
                Triple(localUrl, ConnectionKind.LOCAL, localTimeoutMs),
                Triple(remoteUrl, ConnectionKind.REMOTE, remoteTimeoutMs),
            )
        }

        val errors = mutableListOf<String>()
        for ((url, kind, timeout) in attempts) {
            if (url.isEmpty()) continue
            val res = probeServer(url, timeout)
            if (res.isSuccess) {
                val (resolvedUrl, health) = res.getOrThrow()
                return Result.success(ResolvedEndpoint(resolvedUrl, kind, health))
            }
            val label = if (kind == ConnectionKind.LOCAL) "Local LAN" else "Remote"
            errors.add("$label ($url): ${res.exceptionOrNull()?.message ?: "unreachable"}")
        }

        return Result.failure(
            IllegalStateException(
                errors.joinToString("; ").ifBlank { "Could not reach TimeboPrint server." }
            )
        )
    }
}

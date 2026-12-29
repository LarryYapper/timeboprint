package dev.timeboprint.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.TimeUnit

object TimeboApiClient {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .callTimeout(8, TimeUnit.SECONDS)
        .build()

    fun resolveMediaUrl(baseUrl: String, coverUrl: String?): String? {
        val raw = coverUrl?.trim().orEmpty()
        if (raw.isEmpty()) return null
        if (raw.startsWith("http://", ignoreCase = true) || raw.startsWith("https://", ignoreCase = true)) {
            return raw
        }
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        if (cleanBase.isEmpty()) return null
        return if (raw.startsWith("/")) {
            "$cleanBase$raw"
        } else {
            "$cleanBase/$raw"
        }
    }

    fun buildTvNowUrl(
        baseUrl: String,
        date: String,
        nowMin: Int,
        nowSec: Int,
    ): String {
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        val parsed = "$cleanBase/api/tv/now".toHttpUrlOrNull()
            ?: return "$cleanBase/api/tv/now?date=$date&nowMin=$nowMin&nowSec=$nowSec"
        return parsed.newBuilder()
            .addQueryParameter("date", date)
            .addQueryParameter("nowMin", nowMin.toString())
            .addQueryParameter("nowSec", nowSec.toString())
            .build()
            .toString()
    }

    suspend fun fetchHealth(baseUrl: String): Result<HealthResponse> = withContext(Dispatchers.IO) {
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        if (cleanBase.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("Empty server URL"))
        }
        runCatching {
            val req = Request.Builder()
                .url("$cleanBase/api/health")
                .header("Accept", "application/json")
                .header("Cache-Control", "no-cache, no-store")
                .header("Pragma", "no-cache")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) error("Health check failed (HTTP ${res.code})")
                val body = res.body?.string().orEmpty()
                val health = json.decodeFromString(HealthResponse.serializer(), body)
                if (!health.ok) error("Server reported unhealthy status")
                health
            }
        }
    }

    suspend fun fetchTvNow(
        baseUrl: String,
        date: String = LocalDate.now().toString(),
        nowMin: Int? = null,
        nowSec: Int? = null,
    ): Result<TvNowResponse> = withContext(Dispatchers.IO) {
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        if (cleanBase.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("Empty server URL"))
        }
        val localNow = LocalTime.now()
        val resolvedNowMin = nowMin ?: (localNow.hour * 60 + localNow.minute)
        val resolvedNowSec = nowSec ?: localNow.second
        val targetUrl = buildTvNowUrl(cleanBase, date, resolvedNowMin, resolvedNowSec)

        runCatching {
            val req = Request.Builder()
                .url(targetUrl)
                .header("Accept", "application/json")
                .header("Cache-Control", "no-cache, no-store")
                .header("Pragma", "no-cache")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) error("TV state request failed (HTTP ${res.code})")
                val body = res.body?.string().orEmpty()
                json.decodeFromString(TvNowResponse.serializer(), body)
            }
        }
    }
}

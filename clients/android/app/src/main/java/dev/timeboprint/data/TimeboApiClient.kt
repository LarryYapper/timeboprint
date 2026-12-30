package dev.timeboprint.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.TimeUnit

object TimeboApiClient {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    fun encodeTvSnapshot(snapshot: TvNowResponse): String =
        json.encodeToString(TvNowResponse.serializer(), snapshot)

    fun decodeTvSnapshot(raw: String): TvNowResponse? =
        runCatching { json.decodeFromString(TvNowResponse.serializer(), raw) }.getOrNull()

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .callTimeout(8, TimeUnit.SECONDS)
        .build()

    private val sseClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .retryOnConnectionFailure(true)
        .build()

    /**
     * Subscribes to `/api/tv/events` Server-Sent Events so edits on PC or Phone push
     * instant `schedule-changed` and `app-update` notifications to Android TV.
     */
    fun streamTvEvents(baseUrl: String): Flow<String> = flow {
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        if (cleanBase.isEmpty()) return@flow

        var backoffMs = 2_000L
        while (currentCoroutineContext().isActive) {
            try {
                val req = Request.Builder()
                    .url("$cleanBase/api/tv/events")
                    .header("Accept", "text/event-stream")
                    .header("Cache-Control", "no-cache")
                    .get()
                    .build()

                val call = sseClient.newCall(req)
                call.execute().use { res ->
                    if (!res.isSuccessful) {
                        error("SSE HTTP ${res.code}")
                    }
                    backoffMs = 2_000L
                    val bodyStream = res.body?.byteStream() ?: return@use
                    BufferedReader(InputStreamReader(bodyStream, StandardCharsets.UTF_8)).use { reader ->
                        var currentEvent = "message"
                        while (currentCoroutineContext().isActive) {
                            val line = reader.readLine() ?: break
                            when {
                                line.startsWith("event:") -> {
                                    currentEvent = line.removePrefix("event:").trim()
                                }
                                line.isEmpty() -> {
                                    if (currentEvent == "schedule-changed" || currentEvent == "app-update") {
                                        emit(currentEvent)
                                    }
                                    currentEvent = "message"
                                }
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                // Reconnect silently with bounded backoff; periodic polling remains active as fallback
            }
            delay(backoffMs)
            backoffMs = (backoffMs * 2).coerceAtMost(30_000L)
        }
    }.flowOn(Dispatchers.IO)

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

    @Serializable
    private data class TvActionRequest(
        @SerialName("action") val action: String,
        @SerialName("date") val date: String,
        @SerialName("blockId") val blockId: String,
        @SerialName("nowMin") val nowMin: Int,
        @SerialName("nowSec") val nowSec: Int,
        @SerialName("delayMin") val delayMin: Int = 15,
    )

    suspend fun postTvAction(
        baseUrl: String,
        action: String,
        date: String,
        blockId: String,
        delayMin: Int = 15,
    ): Result<TvNowResponse> = withContext(Dispatchers.IO) {
        val cleanBase = ServerConnectionResolver.normalizeUrl(baseUrl)
        if (cleanBase.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("Empty server URL"))
        }
        val localNow = LocalTime.now()
        val payload = TvActionRequest(
            action = action,
            date = date,
            blockId = blockId,
            nowMin = localNow.hour * 60 + localNow.minute,
            nowSec = localNow.second,
            delayMin = delayMin,
        )
        runCatching {
            val bodyJson = json.encodeToString(TvActionRequest.serializer(), payload)
            val mediaType = "application/json; charset=utf-8".toMediaType()
            val req = Request.Builder()
                .url("$cleanBase/api/tv/action")
                .header("Accept", "application/json")
                .post(bodyJson.toRequestBody(mediaType))
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) error("TV action failed (HTTP ${res.code})")
                val body = res.body?.string().orEmpty()
                json.decodeFromString(TvNowResponse.serializer(), body)
            }
        }
    }
}

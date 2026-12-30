package dev.timeboprint.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDate

private val Context.timeboDataStore by preferencesDataStore(name = "timeboprint_prefs")

enum class ConnectionKind {
    LOCAL,
    REMOTE,
}

enum class SecondsDisplayMode {
    OFF,
    FINAL_MINUTE,
    ALWAYS;

    fun next(): SecondsDisplayMode = when (this) {
        FINAL_MINUTE -> OFF
        OFF -> ALWAYS
        ALWAYS -> FINAL_MINUTE
    }
}

enum class DimMode {
    AUTO,
    ON,
    OFF;

    fun next(): DimMode = when (this) {
        AUTO -> ON
        ON -> OFF
        OFF -> AUTO
    }

    /**
     * Auto evening dim is active from 20:00 through 06:59 (before 07:00).
     */
    fun isDimmedAt(hourOfDay: Int): Boolean = when (this) {
        ON -> true
        OFF -> false
        AUTO -> hourOfDay >= 20 || hourOfDay < 7
    }
}

enum class ChimeMode {
    OFF,
    TRANSITIONS,
    TRANSITIONS_AND_WARNING;

    fun next(): ChimeMode = when (this) {
        TRANSITIONS_AND_WARNING -> TRANSITIONS
        TRANSITIONS -> OFF
        OFF -> TRANSITIONS_AND_WARNING
    }
}

enum class TvViewMode {
    STANDARD,
    MINIMAL;

    fun toggle(): TvViewMode = if (this == STANDARD) MINIMAL else STANDARD
}

data class SessionConfig(
    val localUrl: String = "",
    val remoteUrl: String = "",
    val lastKnownUrl: String = "",
    val connectionKind: ConnectionKind = ConnectionKind.LOCAL,
    val serverName: String = "",
    val keepScreenOn: Boolean = true,
    val oledShiftEnabled: Boolean = true,
    val ambientDimMode: Boolean = false,
    val dimMode: DimMode = DimMode.AUTO,
    val secondsDisplayMode: SecondsDisplayMode = SecondsDisplayMode.FINAL_MINUTE,
    val chimeMode: ChimeMode = ChimeMode.TRANSITIONS_AND_WARNING,
    val tvViewMode: TvViewMode = TvViewMode.STANDARD,
) {
    val hasConfiguredServer: Boolean
        get() = localUrl.isNotBlank() || remoteUrl.isNotBlank() || lastKnownUrl.isNotBlank()
}

class SessionStore(private val context: Context) {
    private object Keys {
        val LOCAL_URL = stringPreferencesKey("local_url")
        val REMOTE_URL = stringPreferencesKey("remote_url")
        val LAST_KNOWN_URL = stringPreferencesKey("last_known_url")
        val CONNECTION_KIND = stringPreferencesKey("connection_kind")
        val SERVER_NAME = stringPreferencesKey("server_name")
        val KEEP_SCREEN_ON = booleanPreferencesKey("keep_screen_on")
        val OLED_SHIFT_ENABLED = booleanPreferencesKey("oled_shift_enabled")
        val AMBIENT_DIM_MODE = booleanPreferencesKey("ambient_dim_mode")
        val DIM_MODE = stringPreferencesKey("dim_mode")
        val SECONDS_DISPLAY_MODE = stringPreferencesKey("seconds_display_mode")
        val CHIME_MODE = stringPreferencesKey("chime_mode")
        val TV_VIEW_MODE = stringPreferencesKey("tv_view_mode")
    }

    val stateFlow: Flow<SessionConfig> = context.timeboDataStore.data.map { prefs ->
        val kind = runCatching {
            ConnectionKind.valueOf(prefs[Keys.CONNECTION_KIND] ?: ConnectionKind.LOCAL.name)
        }.getOrDefault(ConnectionKind.LOCAL)

        val legacyAmbientDim = prefs[Keys.AMBIENT_DIM_MODE] ?: false
        val dimMode = prefs[Keys.DIM_MODE]?.let { raw ->
            runCatching { DimMode.valueOf(raw) }.getOrNull()
        } ?: if (legacyAmbientDim) DimMode.ON else DimMode.AUTO

        val secondsMode = prefs[Keys.SECONDS_DISPLAY_MODE]?.let { raw ->
            runCatching { SecondsDisplayMode.valueOf(raw) }.getOrNull()
        } ?: SecondsDisplayMode.FINAL_MINUTE

        val chimeMode = prefs[Keys.CHIME_MODE]?.let { raw ->
            runCatching { ChimeMode.valueOf(raw) }.getOrNull()
        } ?: ChimeMode.TRANSITIONS_AND_WARNING

        val tvViewMode = prefs[Keys.TV_VIEW_MODE]?.let { raw ->
            runCatching { TvViewMode.valueOf(raw) }.getOrNull()
        } ?: TvViewMode.STANDARD

        SessionConfig(
            localUrl = prefs[Keys.LOCAL_URL].orEmpty(),
            remoteUrl = prefs[Keys.REMOTE_URL].orEmpty(),
            lastKnownUrl = prefs[Keys.LAST_KNOWN_URL].orEmpty(),
            connectionKind = kind,
            serverName = prefs[Keys.SERVER_NAME].orEmpty(),
            keepScreenOn = prefs[Keys.KEEP_SCREEN_ON] ?: true,
            oledShiftEnabled = prefs[Keys.OLED_SHIFT_ENABLED] ?: true,
            ambientDimMode = dimMode == DimMode.ON,
            dimMode = dimMode,
            secondsDisplayMode = secondsMode,
            chimeMode = chimeMode,
            tvViewMode = tvViewMode,
        )
    }

    suspend fun load(): SessionConfig = stateFlow.first()

    suspend fun save(config: SessionConfig) {
        context.timeboDataStore.edit { prefs ->
            prefs[Keys.LOCAL_URL] = config.localUrl
            prefs[Keys.REMOTE_URL] = config.remoteUrl
            prefs[Keys.LAST_KNOWN_URL] = config.lastKnownUrl
            prefs[Keys.CONNECTION_KIND] = config.connectionKind.name
            prefs[Keys.SERVER_NAME] = config.serverName
            prefs[Keys.KEEP_SCREEN_ON] = config.keepScreenOn
            prefs[Keys.OLED_SHIFT_ENABLED] = config.oledShiftEnabled
            prefs[Keys.AMBIENT_DIM_MODE] = config.dimMode == DimMode.ON
            prefs[Keys.DIM_MODE] = config.dimMode.name
            prefs[Keys.SECONDS_DISPLAY_MODE] = config.secondsDisplayMode.name
            prefs[Keys.CHIME_MODE] = config.chimeMode.name
            prefs[Keys.TV_VIEW_MODE] = config.tvViewMode.name
        }
    }

    suspend fun saveServerUrls(
        localUrl: String,
        remoteUrl: String,
        lastKnownUrl: String,
        connectionKind: ConnectionKind,
        serverName: String = "",
    ) {
        context.timeboDataStore.edit { prefs ->
            prefs[Keys.LOCAL_URL] = localUrl
            prefs[Keys.REMOTE_URL] = remoteUrl
            prefs[Keys.LAST_KNOWN_URL] = lastKnownUrl
            prefs[Keys.CONNECTION_KIND] = connectionKind.name
            if (serverName.isNotBlank()) {
                prefs[Keys.SERVER_NAME] = serverName
            }
        }
    }

    suspend fun setKeepScreenOn(enabled: Boolean) {
        context.timeboDataStore.edit { it[Keys.KEEP_SCREEN_ON] = enabled }
    }

    suspend fun setOledShiftEnabled(enabled: Boolean) {
        context.timeboDataStore.edit { it[Keys.OLED_SHIFT_ENABLED] = enabled }
    }

    suspend fun setAmbientDimMode(enabled: Boolean) {
        val mode = if (enabled) DimMode.ON else DimMode.OFF
        context.timeboDataStore.edit {
            it[Keys.AMBIENT_DIM_MODE] = enabled
            it[Keys.DIM_MODE] = mode.name
        }
    }

    suspend fun setDimMode(mode: DimMode) {
        context.timeboDataStore.edit {
            it[Keys.DIM_MODE] = mode.name
            it[Keys.AMBIENT_DIM_MODE] = mode == DimMode.ON
        }
    }

    suspend fun setSecondsDisplayMode(mode: SecondsDisplayMode) {
        context.timeboDataStore.edit { it[Keys.SECONDS_DISPLAY_MODE] = mode.name }
    }

    suspend fun setChimeMode(mode: ChimeMode) {
        context.timeboDataStore.edit { it[Keys.CHIME_MODE] = mode.name }
    }

    suspend fun setTvViewMode(mode: TvViewMode) {
        context.timeboDataStore.edit { it[Keys.TV_VIEW_MODE] = mode.name }
    }

    private val tvCacheFile: File
        get() = File(context.filesDir, "tv_snapshot_cache.json")

    suspend fun saveCachedTvSnapshot(snapshot: TvNowResponse) = withContext(Dispatchers.IO) {
        runCatching {
            val encoded = TimeboApiClient.encodeTvSnapshot(snapshot)
            val tmp = File(context.filesDir, "tv_snapshot_cache.json.tmp")
            tmp.writeText(encoded, Charsets.UTF_8)
            tmp.renameTo(tvCacheFile)
        }
    }

    suspend fun loadCachedTvSnapshotForToday(todayIso: String = LocalDate.now().toString()): TvNowResponse? =
        withContext(Dispatchers.IO) {
            runCatching {
                val file = tvCacheFile
                if (!file.isFile) return@runCatching null
                val parsed = TimeboApiClient.decodeTvSnapshot(file.readText(Charsets.UTF_8))
                if (parsed != null && parsed.date == todayIso) parsed else null
            }.getOrNull()
        }
}

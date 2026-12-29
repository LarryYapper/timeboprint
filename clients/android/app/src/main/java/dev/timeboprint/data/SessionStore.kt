package dev.timeboprint.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.timeboDataStore by preferencesDataStore(name = "timeboprint_prefs")

enum class ConnectionKind {
    LOCAL,
    REMOTE,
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
    }

    val stateFlow: Flow<SessionConfig> = context.timeboDataStore.data.map { prefs ->
        val kind = runCatching {
            ConnectionKind.valueOf(prefs[Keys.CONNECTION_KIND] ?: ConnectionKind.LOCAL.name)
        }.getOrDefault(ConnectionKind.LOCAL)

        SessionConfig(
            localUrl = prefs[Keys.LOCAL_URL].orEmpty(),
            remoteUrl = prefs[Keys.REMOTE_URL].orEmpty(),
            lastKnownUrl = prefs[Keys.LAST_KNOWN_URL].orEmpty(),
            connectionKind = kind,
            serverName = prefs[Keys.SERVER_NAME].orEmpty(),
            keepScreenOn = prefs[Keys.KEEP_SCREEN_ON] ?: true,
            oledShiftEnabled = prefs[Keys.OLED_SHIFT_ENABLED] ?: true,
            ambientDimMode = prefs[Keys.AMBIENT_DIM_MODE] ?: false,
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
            prefs[Keys.AMBIENT_DIM_MODE] = config.ambientDimMode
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
        context.timeboDataStore.edit { it[Keys.AMBIENT_DIM_MODE] = enabled }
    }
}

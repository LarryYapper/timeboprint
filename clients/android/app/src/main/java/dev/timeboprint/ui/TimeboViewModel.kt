package dev.timeboprint.ui

import android.app.Application
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.timeboprint.BuildConfig
import dev.timeboprint.data.AppUpdateInfo
import dev.timeboprint.data.ChimeMode
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.DimMode
import dev.timeboprint.data.DiscoveredServer
import dev.timeboprint.data.SecondsDisplayMode
import dev.timeboprint.data.ServerConnectionResolver
import dev.timeboprint.data.ServerDiscovery
import dev.timeboprint.data.SessionConfig
import dev.timeboprint.data.SessionStore
import dev.timeboprint.data.TimeboApiClient
import dev.timeboprint.data.TvNowResponse
import dev.timeboprint.data.TvViewMode
import dev.timeboprint.data.UpdateChecker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

data class TimeboUiState(
    val isBooting: Boolean = true,
    val config: SessionConfig = SessionConfig(),
    val activeUrl: String = "",
    val activeConnectionKind: ConnectionKind = ConnectionKind.LOCAL,
    val showConnectionSetup: Boolean = false,
    val isConnecting: Boolean = false,
    val isOffline: Boolean = false,
    val isReconnecting: Boolean = false,
    val connectionError: String? = null,
    val discoveredServers: List<DiscoveredServer> = emptyList(),
    val isDiscovering: Boolean = false,
    val tvSnapshot: TvNowResponse? = null,
    val tvFetchedAtMonotonicMs: Long = 0L,
    val lastSuccessfulSyncMs: Long = 0L,
    val isTvRefreshing: Boolean = false,
    val availableUpdate: AppUpdateInfo? = null,
    val updateDownloadProgress: Int? = null,
    val statusBanner: String? = null,
)

class TimeboViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SessionStore(application.applicationContext)
    private val failoverInProgress = AtomicBoolean(false)
    private val tvRefreshInProgress = AtomicBoolean(false)

    private val _uiState = MutableStateFlow(TimeboUiState())
    val uiState: StateFlow<TimeboUiState> = _uiState.asStateFlow()

    init {
        boot()
    }

    private fun boot() {
        viewModelScope.launch {
            val saved = store.load()
            val cachedSnapshot = store.loadCachedTvSnapshotForToday()
            _uiState.update {
                it.copy(
                    config = saved,
                    tvSnapshot = cachedSnapshot ?: it.tvSnapshot,
                )
            }

            if (!saved.hasConfiguredServer) {
                _uiState.update {
                    it.copy(
                        isBooting = false,
                        showConnectionSetup = true,
                    )
                }
                discoverServers()
                checkForUpdates(silent = true)
                return@launch
            }

            val resolved = ServerConnectionResolver.resolveBestEndpoint(
                localUrlRaw = saved.localUrl,
                remoteUrlRaw = saved.remoteUrl,
            )

            if (resolved.isSuccess) {
                val ep = resolved.getOrThrow()
                val updatedConfig = saved.copy(
                    lastKnownUrl = ep.activeUrl,
                    connectionKind = ep.kind,
                )
                store.save(updatedConfig)
                _uiState.update {
                    it.copy(
                        isBooting = false,
                        config = updatedConfig,
                        activeUrl = ep.activeUrl,
                        activeConnectionKind = ep.kind,
                        showConnectionSetup = false,
                        isOffline = false,
                        connectionError = null,
                    )
                }
                refreshTvNow(allowFailover = false)
            } else {
                val fallbackUrl = saved.lastKnownUrl
                    .ifBlank { saved.localUrl }
                    .ifBlank { saved.remoteUrl }
                _uiState.update {
                    it.copy(
                        isBooting = false,
                        config = saved,
                        activeUrl = ServerConnectionResolver.normalizeUrl(fallbackUrl),
                        activeConnectionKind = saved.connectionKind,
                        showConnectionSetup = fallbackUrl.isBlank(),
                        isOffline = true,
                        connectionError = resolved.exceptionOrNull()?.message,
                    )
                }
                if (fallbackUrl.isBlank()) {
                    discoverServers()
                }
            }

            checkForUpdates(silent = true)
        }
    }

    fun discoverServers() {
        viewModelScope.launch {
            _uiState.update { it.copy(isDiscovering = true) }
            val servers = ServerDiscovery.discoverLocalServers()
            _uiState.update {
                it.copy(
                    discoveredServers = servers,
                    isDiscovering = false,
                )
            }
        }
    }

    fun selectDiscoveredServer(server: DiscoveredServer) {
        testAndConnect(
            localUrlRaw = server.primaryLocalUrl,
            remoteUrlRaw = server.remoteTailscaleUrl.orEmpty(),
            serverName = server.name,
        )
    }

    fun testAndConnect(
        localUrlRaw: String,
        remoteUrlRaw: String,
        serverName: String = "",
    ) {
        val localNormalized = ServerConnectionResolver.normalizeUrl(localUrlRaw)
        val remoteNormalized = ServerConnectionResolver.normalizeUrl(remoteUrlRaw)

        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isConnecting = true,
                    connectionError = null,
                )
            }

            val resolved = ServerConnectionResolver.resolveBestEndpoint(
                localUrlRaw = localNormalized,
                remoteUrlRaw = remoteNormalized,
            )

            resolved.onSuccess { ep ->
                val current = _uiState.value.config
                val updated = current.copy(
                    localUrl = localNormalized,
                    remoteUrl = remoteNormalized,
                    lastKnownUrl = ep.activeUrl,
                    connectionKind = ep.kind,
                    serverName = serverName.ifBlank { current.serverName },
                )
                store.save(updated)
                _uiState.update {
                    it.copy(
                        config = updated,
                        activeUrl = ep.activeUrl,
                        activeConnectionKind = ep.kind,
                        showConnectionSetup = false,
                        isConnecting = false,
                        isOffline = false,
                        isReconnecting = false,
                        connectionError = null,
                        statusBanner = if (ep.kind == ConnectionKind.LOCAL) {
                            "Connected via Local LAN"
                        } else {
                            "Connected via Remote"
                        },
                    )
                }
                refreshTvNow(allowFailover = false)
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isConnecting = false,
                        connectionError = err.message ?: "Could not connect to TimeboPrint server.",
                    )
                }
            }
        }
    }

    fun attemptFailoverReconnect() {
        val state = _uiState.value
        val cfg = state.config
        if (!cfg.hasConfiguredServer) return
        if (!failoverInProgress.compareAndSet(false, true)) return

        viewModelScope.launch {
            try {
                _uiState.update { it.copy(isReconnecting = true, isOffline = true) }
                // Prefer switching to the alternate endpoint first if both are configured
                val preferRemoteFirst = state.activeConnectionKind == ConnectionKind.LOCAL && cfg.remoteUrl.isNotBlank()
                val res = ServerConnectionResolver.resolveBestEndpoint(
                    localUrlRaw = cfg.localUrl,
                    remoteUrlRaw = cfg.remoteUrl,
                    preferRemoteFirst = preferRemoteFirst,
                )
                res.onSuccess { ep ->
                    val updated = cfg.copy(
                        lastKnownUrl = ep.activeUrl,
                        connectionKind = ep.kind,
                    )
                    store.save(updated)
                    _uiState.update {
                        it.copy(
                            config = updated,
                            activeUrl = ep.activeUrl,
                            activeConnectionKind = ep.kind,
                            isOffline = false,
                            isReconnecting = false,
                            connectionError = null,
                            statusBanner = if (ep.kind == ConnectionKind.LOCAL) {
                                "Reconnected on Local LAN"
                            } else {
                                "Switched to Remote / Tailscale"
                            },
                        )
                    }
                    refreshTvNow(allowFailover = false)
                }.onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isOffline = true,
                            isReconnecting = false,
                            connectionError = err.message,
                        )
                    }
                }
            } finally {
                failoverInProgress.set(false)
            }
        }
    }

    fun markOfflineFromWebView(reason: String?) {
        val alreadyReconnecting = _uiState.value.isReconnecting
        _uiState.update {
            it.copy(
                isOffline = true,
                connectionError = reason ?: it.connectionError,
            )
        }
        if (!alreadyReconnecting) {
            attemptFailoverReconnect()
        }
    }

    fun markOnlineFromWebView() {
        if (_uiState.value.isOffline) {
            _uiState.update {
                it.copy(
                    isOffline = false,
                    isReconnecting = false,
                    connectionError = null,
                )
            }
        }
    }

    fun refreshTvNow(allowFailover: Boolean = true) {
        val currentUrl = _uiState.value.activeUrl
        if (currentUrl.isBlank()) return
        if (!tvRefreshInProgress.compareAndSet(false, true)) return

        viewModelScope.launch {
            try {
                _uiState.update { it.copy(isTvRefreshing = true) }
                val res = TimeboApiClient.fetchTvNow(currentUrl)
                res.onSuccess { payload ->
                    val nowMs = SystemClock.elapsedRealtime()
                    store.saveCachedTvSnapshot(payload)
                    _uiState.update {
                        it.copy(
                            tvSnapshot = payload,
                            tvFetchedAtMonotonicMs = nowMs,
                            lastSuccessfulSyncMs = nowMs,
                            isTvRefreshing = false,
                            isOffline = false,
                            isReconnecting = false,
                            connectionError = null,
                        )
                    }
                }.onFailure { err ->
                    _uiState.update {
                        it.copy(
                            isTvRefreshing = false,
                            isOffline = true,
                            connectionError = err.message,
                        )
                    }
                    if (allowFailover) {
                        attemptFailoverReconnect()
                    }
                }
            } finally {
                tvRefreshInProgress.set(false)
            }
        }
    }

    fun performTvAction(
        action: String,
        blockId: String,
        delayMin: Int = 15,
    ) {
        val currentUrl = _uiState.value.activeUrl
        if (currentUrl.isBlank() || blockId.isBlank()) return

        viewModelScope.launch {
            _uiState.update { it.copy(isTvRefreshing = true) }
            val date = _uiState.value.tvSnapshot?.date?.takeIf { it.isNotBlank() }
                ?: java.time.LocalDate.now().toString()
            val res = TimeboApiClient.postTvAction(
                baseUrl = currentUrl,
                action = action,
                date = date,
                blockId = blockId,
                delayMin = delayMin,
            )
            res.onSuccess { payload ->
                val nowMs = SystemClock.elapsedRealtime()
                store.saveCachedTvSnapshot(payload)
                val isCz = payload.isCzech
                val msg = when (action) {
                    "start_early" -> if (isCz) "Blok spuštěn dříve" else "Block started early"
                    "delay" -> if (isCz) "Posunuto o +$delayMin min" else "Delayed by +$delayMin min"
                    "complete_todoist" -> if (isCz) "Úkol dokončen v Todoistu ✓" else "Completed in Todoist ✓"
                    else -> null
                }
                _uiState.update {
                    it.copy(
                        tvSnapshot = payload,
                        tvFetchedAtMonotonicMs = nowMs,
                        lastSuccessfulSyncMs = nowMs,
                        isTvRefreshing = false,
                        isOffline = false,
                        statusBanner = msg,
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isTvRefreshing = false,
                        statusBanner = err.message ?: "Action failed",
                    )
                }
            }
        }
    }

    fun setKeepScreenOn(enabled: Boolean) {
        viewModelScope.launch {
            store.setKeepScreenOn(enabled)
            _uiState.update { it.copy(config = it.config.copy(keepScreenOn = enabled)) }
        }
    }

    fun setOledShiftEnabled(enabled: Boolean) {
        viewModelScope.launch {
            store.setOledShiftEnabled(enabled)
            _uiState.update { it.copy(config = it.config.copy(oledShiftEnabled = enabled)) }
        }
    }

    fun setAmbientDimMode(enabled: Boolean) {
        setDimMode(if (enabled) DimMode.ON else DimMode.OFF)
    }

    fun setDimMode(mode: DimMode) {
        viewModelScope.launch {
            store.setDimMode(mode)
            _uiState.update {
                it.copy(
                    config = it.config.copy(
                        dimMode = mode,
                        ambientDimMode = mode == DimMode.ON,
                    ),
                )
            }
        }
    }

    fun setSecondsDisplayMode(mode: SecondsDisplayMode) {
        viewModelScope.launch {
            store.setSecondsDisplayMode(mode)
            _uiState.update { it.copy(config = it.config.copy(secondsDisplayMode = mode)) }
        }
    }

    fun setChimeMode(mode: ChimeMode) {
        viewModelScope.launch {
            store.setChimeMode(mode)
            _uiState.update { it.copy(config = it.config.copy(chimeMode = mode)) }
        }
    }

    fun setTvViewMode(mode: TvViewMode) {
        viewModelScope.launch {
            store.setTvViewMode(mode)
            _uiState.update { it.copy(config = it.config.copy(tvViewMode = mode)) }
        }
    }

    fun openConnectionSetup() {
        _uiState.update { it.copy(showConnectionSetup = true, connectionError = null) }
        discoverServers()
    }

    fun closeConnectionSetup() {
        if (_uiState.value.activeUrl.isNotBlank()) {
            _uiState.update { it.copy(showConnectionSetup = false, connectionError = null) }
        }
    }

    fun checkForUpdates(silent: Boolean = false) {
        viewModelScope.launch {
            val res = UpdateChecker.checkForUpdate(BuildConfig.VERSION_NAME)
            res.onSuccess { info ->
                _uiState.update {
                    it.copy(
                        availableUpdate = info,
                        statusBanner = if (!silent && info == null) {
                            "TimeboPrint v${BuildConfig.VERSION_NAME} is up to date"
                        } else {
                            it.statusBanner
                        },
                    )
                }
            }.onFailure { err ->
                if (!silent) {
                    _uiState.update { it.copy(statusBanner = err.message ?: "Update check failed") }
                }
            }
        }
    }

    fun downloadUpdateApk(onDownloaded: (File) -> Unit) {
        val update = _uiState.value.availableUpdate ?: return
        if (_uiState.value.updateDownloadProgress != null) return

        viewModelScope.launch {
            _uiState.update { it.copy(updateDownloadProgress = 0) }
            val res = UpdateChecker.downloadApk(
                context = getApplication(),
                downloadUrl = update.apkDownloadUrl,
                onProgress = { pct ->
                    _uiState.update { it.copy(updateDownloadProgress = pct) }
                },
            )
            _uiState.update { it.copy(updateDownloadProgress = null) }
            res.onSuccess { apkFile ->
                onDownloaded(apkFile)
            }.onFailure { err ->
                _uiState.update {
                    it.copy(statusBanner = err.message ?: "Failed to download APK update")
                }
            }
        }
    }

    fun dismissUpdateBanner() {
        _uiState.update { it.copy(availableUpdate = null) }
    }

    fun clearBanner() {
        _uiState.update { it.copy(statusBanner = null) }
    }
}

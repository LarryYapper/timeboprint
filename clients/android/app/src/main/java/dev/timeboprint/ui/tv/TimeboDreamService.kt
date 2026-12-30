package dev.timeboprint.ui.tv

import android.os.SystemClock
import android.service.dreams.DreamService
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import dev.timeboprint.data.ChimeMode
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.DimMode
import dev.timeboprint.data.SecondsDisplayMode
import dev.timeboprint.data.ServerConnectionResolver
import dev.timeboprint.data.SessionStore
import dev.timeboprint.data.TimeboApiClient
import dev.timeboprint.data.TvNowResponse
import dev.timeboprint.data.TvViewMode
import dev.timeboprint.ui.theme.TimeboTheme
import kotlinx.coroutines.delay
import java.time.LocalTime

/**
 * Optional Android TV Daydream / Screensaver rendering TimeboPrint's Pomodoro display.
 * Users can select "TimeboPrint Pomodoro" under Android TV Settings → Screen saver.
 */
class TimeboDreamService :
    DreamService(),
    LifecycleOwner,
    ViewModelStoreOwner,
    SavedStateRegistryOwner {

    private val lifecycleRegistry = LifecycleRegistry(this)
    private val savedStateRegistryController = SavedStateRegistryController.create(this)
    private val store = ViewModelStore()

    override val lifecycle: Lifecycle
        get() = lifecycleRegistry

    override val savedStateRegistry: SavedStateRegistry
        get() = savedStateRegistryController.savedStateRegistry

    override val viewModelStore: ViewModelStore
        get() = store

    override fun onCreate() {
        super.onCreate()
        savedStateRegistryController.performRestore(null)
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_CREATE)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = true

        window?.decorView?.let { decor ->
            decor.setViewTreeLifecycleOwner(this)
            decor.setViewTreeViewModelStoreOwner(this)
            decor.setViewTreeSavedStateRegistryOwner(this)
        }

        val sessionStore = SessionStore(applicationContext)

        val composeView = ComposeView(this).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindow)
            setContent {
                TimeboTheme {
                    var activeUrl by remember { mutableStateOf("") }
                    var connectionKind by remember { mutableStateOf(ConnectionKind.LOCAL) }
                    var dimMode by remember { mutableStateOf(DimMode.AUTO) }
                    var secondsDisplayMode by remember { mutableStateOf(SecondsDisplayMode.FINAL_MINUTE) }
                    var tvViewMode by remember { mutableStateOf(TvViewMode.STANDARD) }
                    var snapshot by remember { mutableStateOf<TvNowResponse?>(null) }
                    var fetchedAtMs by remember { mutableLongStateOf(0L) }
                    var lastSyncMs by remember { mutableLongStateOf(0L) }
                    var isOffline by remember { mutableStateOf(false) }
                    var refreshSignal by remember { mutableLongStateOf(0L) }

                    LaunchedEffect(refreshSignal) {
                        val cfg = sessionStore.load()
                        dimMode = cfg.dimMode
                        secondsDisplayMode = cfg.secondsDisplayMode
                        tvViewMode = cfg.tvViewMode
                        isScreenBright = !cfg.dimMode.isDimmedAt(LocalTime.now().hour)

                        if (snapshot == null) {
                            sessionStore.loadCachedTvSnapshotForToday()?.let { cached ->
                                snapshot = cached
                            }
                        }

                        if (!cfg.hasConfiguredServer) {
                            isOffline = true
                            return@LaunchedEffect
                        }

                        var currentUrl = activeUrl.ifBlank { cfg.lastKnownUrl }
                        if (currentUrl.isNotBlank()) {
                            activeUrl = currentUrl
                            connectionKind = cfg.connectionKind
                        } else {
                            val ep = ServerConnectionResolver.resolveBestEndpoint(
                                localUrlRaw = cfg.localUrl,
                                remoteUrlRaw = cfg.remoteUrl,
                            ).getOrNull()
                            if (ep != null) {
                                currentUrl = ep.activeUrl
                                activeUrl = ep.activeUrl
                                connectionKind = ep.kind
                            }
                        }

                        while (true) {
                            val urlToUse = currentUrl.ifBlank { cfg.localUrl.ifBlank { cfg.remoteUrl } }
                            if (urlToUse.isNotBlank()) {
                                val res = TimeboApiClient.fetchTvNow(urlToUse)
                                if (res.isSuccess) {
                                    val nowMs = SystemClock.elapsedRealtime()
                                    val fresh = res.getOrThrow()
                                    snapshot = fresh
                                    fetchedAtMs = nowMs
                                    lastSyncMs = nowMs
                                    isOffline = false
                                    sessionStore.saveCachedTvSnapshot(fresh)
                                } else {
                                    isOffline = true
                                    // Attempt Local <-> Remote failover
                                    val failover = ServerConnectionResolver.resolveBestEndpoint(
                                        localUrlRaw = cfg.localUrl,
                                        remoteUrlRaw = cfg.remoteUrl,
                                    ).getOrNull()
                                    if (failover != null) {
                                        currentUrl = failover.activeUrl
                                        activeUrl = failover.activeUrl
                                        connectionKind = failover.kind
                                        val retry = TimeboApiClient.fetchTvNow(failover.activeUrl)
                                        if (retry.isSuccess) {
                                            val nowMs = SystemClock.elapsedRealtime()
                                            snapshot = retry.getOrThrow()
                                            fetchedAtMs = nowMs
                                            lastSyncMs = nowMs
                                            isOffline = false
                                        }
                                    }
                                }
                            }
                            delay(15_000L)
                        }
                    }

                    TvPomodoroDisplayContent(
                        baseUrl = activeUrl,
                        snapshot = snapshot,
                        fetchedAtMonotonicMs = fetchedAtMs,
                        lastSuccessfulSyncMs = lastSyncMs,
                        connectionKind = connectionKind,
                        isOffline = isOffline,
                        oledShiftEnabled = true, // Always protect OLED panels during screensaver mode
                        dimMode = dimMode,
                        secondsDisplayMode = secondsDisplayMode,
                        chimeMode = ChimeMode.OFF,
                        viewMode = tvViewMode,
                        enableAudioCues = false,
                        onRequestImmediateRefresh = { refreshSignal++ },
                    )
                }
            }
        }

        setContentView(composeView)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_START)
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_RESUME)
    }

    override fun onDreamingStopped() {
        super.onDreamingStopped()
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE)
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_STOP)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_DESTROY)
        store.clear()
    }
}

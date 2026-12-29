package dev.timeboprint

import android.app.UiModeManager
import android.content.res.Configuration
import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.timeboprint.data.UpdateChecker
import dev.timeboprint.ui.TimeboViewModel
import dev.timeboprint.ui.phone.PhoneConnectScreen
import dev.timeboprint.ui.phone.PhoneWebScreen
import dev.timeboprint.ui.theme.TimeboColors
import dev.timeboprint.ui.theme.TimeboTheme
import dev.timeboprint.ui.theme.TimeboWordmark
import dev.timeboprint.ui.tv.TvPomodoroScreen
import java.io.File

class MainActivity : ComponentActivity() {
    private val viewModel: TimeboViewModel by viewModels()
    private var isTvDevice: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)

        isTvDevice = (getSystemService(UI_MODE_SERVICE) as? UiModeManager)?.currentModeType ==
            Configuration.UI_MODE_TYPE_TELEVISION

        setContent {
            TimeboTheme {
                val state by viewModel.uiState.collectAsState()

                // Apply WindowManager FLAG_KEEP_SCREEN_ON on Android TV when keepScreenOn is ON (default true)
                // to completely block Ambient Mode & Daydream screensavers (including Jellyfin/Wholphin).
                LaunchedEffect(isTvDevice, state.config.keepScreenOn, state.showConnectionSetup) {
                    val shouldBlockScreensaver = isTvDevice && state.config.keepScreenOn
                    if (shouldBlockScreensaver) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }

                LaunchedEffect(state.statusBanner) {
                    val banner = state.statusBanner
                    if (!banner.isNullOrBlank()) {
                        Toast.makeText(this@MainActivity, banner, Toast.LENGTH_SHORT).show()
                        viewModel.clearBanner()
                    }
                }

                when {
                    state.isBooting -> {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(TimeboColors.Obsidian),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(16.dp),
                            ) {
                                TimeboWordmark(iconSize = 36.dp, fontSize = 28.sp)
                                CircularProgressIndicator(color = TimeboColors.Terracotta)
                                Text(
                                    text = "Connecting (Local LAN → Remote)…",
                                    color = TimeboColors.Secondary,
                                    fontSize = 13.sp,
                                )
                            }
                        }
                    }

                    state.showConnectionSetup || state.activeUrl.isBlank() -> {
                        PhoneConnectScreen(
                            state = state,
                            isTv = isTvDevice,
                            onDiscoverServers = viewModel::discoverServers,
                            onSelectDiscoveredServer = viewModel::selectDiscoveredServer,
                            onTestAndConnect = { local, remote -> viewModel.testAndConnect(local, remote) },
                            onCancel = if (state.activeUrl.isNotBlank()) viewModel::closeConnectionSetup else null,
                            onCheckUpdates = { viewModel.checkForUpdates(silent = false) },
                            onDownloadUpdate = { viewModel.downloadUpdateApk(::installDownloadedApk) },
                            onDismissUpdate = viewModel::dismissUpdateBanner,
                        )
                    }

                    isTvDevice -> {
                        TvPomodoroScreen(
                            state = state,
                            onRefreshNow = { viewModel.refreshTvNow(allowFailover = true) },
                            onToggleKeepScreenOn = viewModel::setKeepScreenOn,
                            onToggleAmbientDim = viewModel::setAmbientDimMode,
                            onToggleOledShift = viewModel::setOledShiftEnabled,
                            onOpenServerConnection = viewModel::openConnectionSetup,
                            onCheckUpdates = { viewModel.checkForUpdates(silent = false) },
                            onDownloadUpdate = { viewModel.downloadUpdateApk(::installDownloadedApk) },
                        )
                    }

                    else -> {
                        PhoneWebScreen(
                            state = state,
                            onOpenConnectionSettings = viewModel::openConnectionSetup,
                            onAttemptFailover = viewModel::attemptFailoverReconnect,
                            onWebViewOffline = viewModel::markOfflineFromWebView,
                            onWebViewOnline = viewModel::markOnlineFromWebView,
                            onDownloadUpdate = { viewModel.downloadUpdateApk(::installDownloadedApk) },
                            onDismissUpdate = viewModel::dismissUpdateBanner,
                        )
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (isTvDevice && viewModel.uiState.value.activeUrl.isNotBlank()) {
            viewModel.refreshTvNow(allowFailover = true)
        }
    }

    private fun installDownloadedApk(apkFile: File) {
        if (!UpdateChecker.canRequestPackageInstalls(this)) {
            Toast.makeText(
                this,
                "Allow 'Install unknown apps' for TimeboPrint, then tap Download & Install again.",
                Toast.LENGTH_LONG,
            ).show()
            runCatching { startActivity(UpdateChecker.buildUnknownSourcesSettingsIntent(this)) }
            return
        }
        runCatching {
            startActivity(UpdateChecker.buildInstallApkIntent(this, apkFile))
        }.onFailure { err ->
            Toast.makeText(
                this,
                err.message ?: "Could not open Android package installer.",
                Toast.LENGTH_LONG,
            ).show()
        }
    }
}

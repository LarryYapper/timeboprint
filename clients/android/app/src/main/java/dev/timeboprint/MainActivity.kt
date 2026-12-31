package dev.timeboprint

import android.app.UiModeManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.res.Configuration
import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.lifecycle.lifecycleScope
import dev.timeboprint.data.UpdateChecker
import dev.timeboprint.ui.TimeboViewModel
import dev.timeboprint.ui.phone.PhoneConnectScreen
import dev.timeboprint.ui.phone.PhoneWebScreen
import dev.timeboprint.ui.theme.TimeboColors
import dev.timeboprint.ui.theme.TimeboTheme
import dev.timeboprint.ui.theme.TimeboWordmark
import dev.timeboprint.ui.tv.TvPomodoroScreen
import kotlinx.coroutines.launch
import java.io.File

class MainActivity : ComponentActivity() {
    private val viewModel: TimeboViewModel by viewModels()
    private var isTvDevice: Boolean = false
    private var pendingInstallApkFile: File? = null

    private val unknownSourcesLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) {
        val apk = pendingInstallApkFile ?: return@registerForActivityResult
        if (UpdateChecker.canRequestPackageInstalls(this)) {
            pendingInstallApkFile = null
            launchPackageInstaller(apk)
        } else {
            Toast.makeText(
                this,
                "Enable 'Allow from this source' to install updates directly in-app.",
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    private val installStatusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val status = intent.getIntExtra(
                PackageInstaller.EXTRA_STATUS,
                PackageInstaller.STATUS_FAILURE,
            )
            when (status) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    val confirmIntent = IntentCompat.getParcelableExtra(
                        intent,
                        Intent.EXTRA_INTENT,
                        Intent::class.java,
                    )
                    if (confirmIntent != null) {
                        runCatching { startActivity(confirmIntent) }.onFailure {
                            fallbackFileProviderInstall()
                        }
                    } else {
                        fallbackFileProviderInstall()
                    }
                }
                PackageInstaller.STATUS_SUCCESS -> {
                    pendingInstallApkFile?.delete()
                    pendingInstallApkFile = null
                    Toast.makeText(
                        this@MainActivity,
                        "TimeboPrint updated!",
                        Toast.LENGTH_SHORT,
                    ).show()
                }
                PackageInstaller.STATUS_FAILURE_ABORTED -> {
                    // User tapped Cancel on the system update prompt.
                }
                else -> {
                    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
                    Toast.makeText(
                        this@MainActivity,
                        message?.takeIf { it.isNotBlank() } ?: "In-app install failed (code $status).",
                        Toast.LENGTH_LONG,
                    ).show()
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)

        ContextCompat.registerReceiver(
            this,
            installStatusReceiver,
            IntentFilter(UpdateChecker.installStatusAction(this)),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )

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
                            onPerformTvAction = { action, blockId -> viewModel.performTvAction(action, blockId) },
                            onPlayMedia = { blockId, playUrl, itemId ->
                                viewModel.performTvAction("start_early", blockId)
                                launchMediaClient(playUrl, itemId)
                            },
                            onToggleKeepScreenOn = viewModel::setKeepScreenOn,
                            onChangeDimMode = viewModel::setDimMode,
                            onChangeSecondsDisplayMode = viewModel::setSecondsDisplayMode,
                            onChangeChimeMode = viewModel::setChimeMode,
                            onChangeTvViewMode = viewModel::setTvViewMode,
                            onToggleOledShift = viewModel::setOledShiftEnabled,
                            onOpenServerConnection = viewModel::openConnectionSetup,
                            onCheckUpdates = { viewModel.checkForUpdates(silent = false) },
                            onCheckUpdatesSilent = { viewModel.checkForUpdates(silent = true) },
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
                            onCheckUpdates = { viewModel.checkForUpdates(silent = false) },
                            onDownloadUpdate = { viewModel.downloadUpdateApk(::installDownloadedApk) },
                            onDismissUpdate = viewModel::dismissUpdateBanner,
                        )
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(installStatusReceiver) }
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        if (isTvDevice && viewModel.uiState.value.activeUrl.isNotBlank()) {
            viewModel.refreshTvNow(allowFailover = true)
        }
    }

    private fun launchMediaClient(playUrl: String?, jellyfinItemId: String?) {
        val pm = packageManager
        // Prefer installed TV Jellyfin clients (Wholphin / Jellyfin Android TV / Findroid / Jellyfin Mobile)
        val candidatePackages = listOf(
            "com.github.damontecres.wholphin",
            "org.jellyfin.androidtv",
            "dev.jdtech.jellyfin",
            "org.jellyfin.mobile",
        )
        for (pkg in candidatePackages) {
            val launchIntent = pm.getLeanbackLaunchIntentForPackage(pkg)
                ?: pm.getLaunchIntentForPackage(pkg)
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (!jellyfinItemId.isNullOrBlank()) {
                    launchIntent.putExtra("itemId", jellyfinItemId)
                }
                if (runCatching { startActivity(launchIntent) }.isSuccess) {
                    return
                }
            }
        }
        // Fallback: open Jellyfin web details URL
        if (!playUrl.isNullOrBlank()) {
            val viewIntent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse(playUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (runCatching { startActivity(viewIntent) }.isSuccess) {
                return
            }
        }
        Toast.makeText(
            this,
            "No Jellyfin / Wholphin app found to play this item.",
            Toast.LENGTH_SHORT,
        ).show()
    }

    private fun installDownloadedApk(apkFile: File) {
        pendingInstallApkFile = apkFile
        if (!UpdateChecker.canRequestPackageInstalls(this)) {
            Toast.makeText(
                this,
                "Allow 'Install unknown apps' for TimeboPrint — the update will resume automatically.",
                Toast.LENGTH_LONG,
            ).show()
            runCatching {
                unknownSourcesLauncher.launch(UpdateChecker.buildUnknownSourcesSettingsIntent(this))
            }.onFailure {
                // Some Android TV ROMs omit the per-app unknown-sources screen; fall back to system installer intent
                fallbackFileProviderInstall(apkFile)
            }
            return
        }
        launchPackageInstaller(apkFile)
    }

    private fun launchPackageInstaller(apkFile: File) {
        lifecycleScope.launch {
            val result = UpdateChecker.installApkViaPackageInstaller(this@MainActivity, apkFile)
            result.onFailure {
                fallbackFileProviderInstall(apkFile)
            }
        }
    }

    private fun fallbackFileProviderInstall(apkFile: File? = pendingInstallApkFile) {
        val file = apkFile ?: return
        runCatching {
            startActivity(UpdateChecker.buildInstallApkIntent(this, file))
        }.onFailure { err ->
            Toast.makeText(
                this,
                err.message ?: "Could not open Android package installer.",
                Toast.LENGTH_LONG,
            ).show()
        }
    }
}

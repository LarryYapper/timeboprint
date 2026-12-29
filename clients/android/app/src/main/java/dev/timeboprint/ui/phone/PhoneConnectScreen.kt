package dev.timeboprint.ui.phone

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Lan
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import dev.timeboprint.BuildConfig
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.DiscoveredServer
import dev.timeboprint.data.ServerConnectionResolver
import dev.timeboprint.ui.StructuredUrlInput
import dev.timeboprint.ui.TimeboFocusableButton
import dev.timeboprint.ui.TimeboUiState
import dev.timeboprint.ui.UpdateAvailableBanner
import dev.timeboprint.ui.theme.TimeboColors
import dev.timeboprint.ui.theme.TimeboWordmark

@Composable
fun PhoneConnectScreen(
    state: TimeboUiState,
    isTv: Boolean,
    onDiscoverServers: () -> Unit,
    onSelectDiscoveredServer: (DiscoveredServer) -> Unit,
    onTestAndConnect: (localUrl: String, remoteUrl: String) -> Unit,
    onCancel: (() -> Unit)?,
    onCheckUpdates: () -> Unit,
    onDownloadUpdate: () -> Unit,
    onDismissUpdate: () -> Unit,
) {
    var localUrl by remember(state.config.localUrl) {
        mutableStateOf(ServerConnectionResolver.parseStructuredUrl(state.config.localUrl))
    }
    var remoteUrl by remember(state.config.remoteUrl) {
        mutableStateOf(
            if (state.config.remoteUrl.isNotBlank()) {
                ServerConnectionResolver.parseStructuredUrl(state.config.remoteUrl)
            } else {
                ServerConnectionResolver.parseStructuredUrl("")
            }
        )
    }
    var scanError by remember { mutableStateOf<String?>(null) }

    val qrScanLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents ?: return@rememberLauncherForActivityResult
        val parsed = ServerConnectionResolver.classifyScannedPairingUrl(raw)
        if (parsed == null) {
            scanError = "Scanned QR code is not a valid TimeboPrint URL."
            return@rememberLauncherForActivityResult
        }
        scanError = null
        if (parsed.target == ConnectionKind.REMOTE) {
            remoteUrl = parsed.url
            onTestAndConnect(localUrl.compose(), parsed.url.compose())
        } else {
            localUrl = parsed.url
            onTestAndConnect(parsed.url.compose(), remoteUrl.compose())
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(TimeboColors.Obsidian)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = if (isTv) 760.dp else 560.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(
                    horizontal = if (isTv) 48.dp else 20.dp,
                    vertical = if (isTv) 28.dp else 20.dp,
                ),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Header row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    TimeboWordmark(
                        iconSize = if (isTv) 32.dp else 28.dp,
                        fontSize = if (isTv) 26.sp else 22.sp,
                    )
                    Text(
                        text = if (isTv) {
                            "Android TV Pomodoro Display · Connect to desktop server"
                        } else {
                            "Connect to your TimeboPrint server (LAN + Tailscale failover)"
                        },
                        color = TimeboColors.Secondary,
                        fontSize = if (isTv) 14.sp else 13.sp,
                    )
                }

                if (onCancel != null) {
                    TimeboFocusableButton(
                        label = "Back",
                        icon = Icons.AutoMirrored.Filled.ArrowBack,
                        isTv = isTv,
                        onClick = onCancel,
                    )
                }
            }

            if (state.availableUpdate != null) {
                UpdateAvailableBanner(
                    update = state.availableUpdate,
                    downloadProgress = state.updateDownloadProgress,
                    isTv = isTv,
                    onDownloadAndInstall = onDownloadUpdate,
                    onDismiss = onDismissUpdate,
                )
            }

            if (!isTv) {
                // Quick QR code pairing card for phones
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(TimeboColors.Card, RoundedCornerShape(14.dp))
                        .border(1.dp, TimeboColors.Border, RoundedCornerShape(14.dp))
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Default.QrCodeScanner,
                            contentDescription = null,
                            tint = TimeboColors.Terracotta,
                            modifier = Modifier.size(20.dp),
                        )
                        Column {
                            Text(
                                text = "Pair with QR Code",
                                color = TimeboColors.Ivory,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "Scan the QR code in Windows Settings → Integrace",
                                color = TimeboColors.Muted,
                                fontSize = 12.sp,
                            )
                        }
                    }

                    if (!scanError.isNullOrBlank()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(TimeboColors.Terracotta.copy(alpha = 0.14f), RoundedCornerShape(10.dp))
                                .border(1.dp, TimeboColors.Terracotta.copy(alpha = 0.55f), RoundedCornerShape(10.dp))
                                .padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.ErrorOutline,
                                contentDescription = null,
                                tint = TimeboColors.Terracotta,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = scanError.orEmpty(),
                                color = TimeboColors.Ivory,
                                fontSize = 12.sp,
                            )
                        }
                    }

                    TimeboFocusableButton(
                        label = if (state.isConnecting) "Connecting…" else "Scan QR Code",
                        icon = Icons.Default.QrCodeScanner,
                        primary = true,
                        enabled = !state.isConnecting,
                        isTv = false,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            scanError = null
                            val options = ScanOptions().apply {
                                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                                setPrompt("Scan the QR code in TimeboPrint Settings")
                                setBeepEnabled(false)
                                setOrientationLocked(true)
                            }
                            qrScanLauncher.launch(options)
                        },
                    )
                }
            }

            // Auto-discovered LAN servers card
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TimeboColors.Card, RoundedCornerShape(14.dp))
                    .border(1.dp, TimeboColors.Border, RoundedCornerShape(14.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Default.Lan,
                            contentDescription = null,
                            tint = TimeboColors.Terracotta,
                            modifier = Modifier.size(18.dp),
                        )
                        Column {
                            Text(
                                text = "Local Network Discovery",
                                color = TimeboColors.Ivory,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "Auto-detects TimeboPrint on UDP port 5174",
                                color = TimeboColors.Muted,
                                fontSize = 12.sp,
                            )
                        }
                    }

                    TimeboFocusableButton(
                        label = if (state.isDiscovering) "Scanning…" else "Scan LAN",
                        icon = Icons.Default.Refresh,
                        enabled = !state.isDiscovering,
                        isTv = isTv,
                        onClick = onDiscoverServers,
                    )
                }

                when {
                    state.isDiscovering && state.discoveredServers.isEmpty() -> {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            CircularProgressIndicator(
                                color = TimeboColors.Terracotta,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp),
                            )
                            Text(
                                text = "Looking for TimeboPrint on your Wi-Fi / LAN…",
                                color = TimeboColors.Secondary,
                                fontSize = 13.sp,
                            )
                        }
                    }

                    state.discoveredServers.isEmpty() -> {
                        Text(
                            text = "No servers discovered automatically. Enter your PC's IP address below (find it in TimeboPrint Settings → Integrace).",
                            color = TimeboColors.Muted,
                            fontSize = 12.sp,
                            lineHeight = 18.sp,
                        )
                    }

                    else -> {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            state.discoveredServers.forEach { server ->
                                DiscoveredServerTile(
                                    server = server,
                                    isTv = isTv,
                                    enabled = !state.isConnecting,
                                    onClick = {
                                        localUrl = ServerConnectionResolver.parseStructuredUrl(server.primaryLocalUrl)
                                        if (!server.remoteTailscaleUrl.isNullOrBlank()) {
                                            remoteUrl = ServerConnectionResolver.parseStructuredUrl(server.remoteTailscaleUrl!!)
                                        }
                                        onSelectDiscoveredServer(server)
                                    },
                                )
                            }
                        }
                    }
                }
            }

            // Manual Local LAN & Remote / Tailscale card
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TimeboColors.Card, RoundedCornerShape(14.dp))
                    .border(1.dp, TimeboColors.Border, RoundedCornerShape(14.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text(
                    text = "Server Addresses",
                    color = TimeboColors.Ivory,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                )

                StructuredUrlInput(
                    title = "Local LAN",
                    subtitle = "Tried first with 2.5s timeout on home Wi-Fi",
                    value = localUrl,
                    onValueChange = { localUrl = it },
                    hostPlaceholder = "192.168.1.50",
                    isTv = isTv,
                )

                StructuredUrlInput(
                    title = "Remote / Tailscale (Optional)",
                    subtitle = "Automatic failover (6s timeout) when away from home",
                    value = remoteUrl,
                    onValueChange = { remoteUrl = it },
                    hostPlaceholder = "100.x.y.z",
                    isTv = isTv,
                )

                if (!state.connectionError.isNullOrBlank()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(TimeboColors.Terracotta.copy(alpha = 0.14f), RoundedCornerShape(10.dp))
                            .border(1.dp, TimeboColors.Terracotta.copy(alpha = 0.55f), RoundedCornerShape(10.dp))
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Default.ErrorOutline,
                            contentDescription = null,
                            tint = TimeboColors.Terracotta,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            text = state.connectionError,
                            color = TimeboColors.Ivory,
                            fontSize = 12.sp,
                            lineHeight = 17.sp,
                        )
                    }
                }

                val canConnect = localUrl.host.isNotBlank() || remoteUrl.host.isNotBlank()
                TimeboFocusableButton(
                    label = if (state.isConnecting) "Testing connection…" else "Test & Connect",
                    icon = Icons.Default.CheckCircle,
                    primary = true,
                    enabled = canConnect && !state.isConnecting,
                    isTv = isTv,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        onTestAndConnect(localUrl.compose(), remoteUrl.compose())
                    },
                )
            }

            // Version & update check footer
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = "TimeboPrint Android v${BuildConfig.VERSION_NAME}",
                    color = TimeboColors.Muted,
                    fontSize = 12.sp,
                )
                TimeboFocusableButton(
                    label = "Check Updates",
                    icon = Icons.Default.SystemUpdate,
                    isTv = isTv,
                    onClick = onCheckUpdates,
                )
            }

            Spacer(modifier = Modifier.height(12.dp))
        }
    }
}

@Composable
private fun DiscoveredServerTile(
    server: DiscoveredServer,
    isTv: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (focused) TimeboColors.FocusFill else TimeboColors.Obsidian.copy(alpha = 0.72f))
            .border(
                width = if (focused) 2.dp else 1.dp,
                color = if (focused) TimeboColors.Terracotta else TimeboColors.Border,
                shape = RoundedCornerShape(10.dp),
            )
            .onFocusChanged { focused = it.isFocused }
            .focusable(enabled = enabled)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .background(TimeboColors.StatusOk, CircleShape),
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = server.name,
                    color = TimeboColors.Ivory,
                    fontSize = if (isTv) 15.sp else 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (server.version.isNotBlank()) {
                    Text(
                        text = "v${server.version}",
                        color = TimeboColors.Muted,
                        fontSize = 11.sp,
                    )
                }
            }
            Text(
                text = buildString {
                    append(server.primaryLocalUrl)
                    if (!server.remoteTailscaleUrl.isNullOrBlank()) {
                        append("  ·  Tailscale ready")
                    }
                },
                color = TimeboColors.Secondary,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(
            text = if (focused && isTv) "▸ Connect" else "Connect",
            color = TimeboColors.Terracotta,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

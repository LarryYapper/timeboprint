package dev.timeboprint.ui.tv

import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BrightnessLow
import androidx.compose.material.icons.filled.Lan
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.ScreenLockPortrait
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import dev.timeboprint.BuildConfig
import dev.timeboprint.data.AppUpdateInfo
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.InterpolatedTvState
import dev.timeboprint.data.TimeboApiClient
import dev.timeboprint.data.TvCountdownInterpolator
import dev.timeboprint.data.TvNextBlock
import dev.timeboprint.data.TvNowBlock
import dev.timeboprint.data.TvNowResponse
import dev.timeboprint.ui.TimeboUiState
import dev.timeboprint.ui.theme.TimeboBrandMark
import dev.timeboprint.ui.theme.TimeboColors
import dev.timeboprint.ui.theme.parseBlockColor
import dev.timeboprint.ui.theme.readableAccentOnDark
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

private val OLED_ORBIT_DP = listOf(
    0 to 0,
    4 to 0,
    4 to 4,
    0 to 4,
    -4 to 4,
    -4 to 0,
    -4 to -4,
    0 to -4,
)

private const val POLL_INTERVAL_MS = 15_000L
private const val OLED_SHIFT_INTERVAL_MS = 120_000L
private const val STALE_THRESHOLD_MS = 45_000L

/**
 * Full-screen Android TV Pure Pomodoro Display (zero editing/planning controls).
 * Blocks Android TV Ambient Mode & Daydream screensavers (including Jellyfin/Wholphin) when
 * [TimeboUiState.config.keepScreenOn] is enabled (default ON).
 */
@Composable
fun TvPomodoroScreen(
    state: TimeboUiState,
    onRefreshNow: () -> Unit,
    onToggleKeepScreenOn: (Boolean) -> Unit,
    onToggleAmbientDim: (Boolean) -> Unit,
    onToggleOledShift: (Boolean) -> Unit,
    onOpenServerConnection: () -> Unit,
    onCheckUpdates: () -> Unit,
    onDownloadUpdate: () -> Unit,
) {
    val rootView = LocalView.current
    val keepScreenOn = state.config.keepScreenOn

    // Belt-and-suspenders alongside WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON in MainActivity:
    // keeps root Compose view awake so Android TV Ambient Mode & Jellyfin/Wholphin screensavers never trigger.
    DisposableEffect(rootView, keepScreenOn) {
        rootView.keepScreenOn = keepScreenOn
        onDispose {
            rootView.keepScreenOn = false
        }
    }

    var drawerOpen by remember { mutableStateOf(false) }
    var showLaunchWhisper by remember { mutableStateOf(true) }
    val rootFocusRequester = remember { FocusRequester() }
    val drawerFirstItemFocusRequester = remember { FocusRequester() }

    // Brief 6-second launch whisper ("OK / Menu") bottom-right then fade to 0f
    LaunchedEffect(Unit) {
        delay(6_000L)
        showLaunchWhisper = false
    }

    // Periodic 15-second /api/tv/now polling
    LaunchedEffect(state.activeUrl) {
        if (state.activeUrl.isBlank()) return@LaunchedEffect
        while (true) {
            onRefreshNow()
            delay(POLL_INTERVAL_MS)
        }
    }

    // Manage focus handoff cleanly between full-screen display and hidden D-pad drawer
    LaunchedEffect(drawerOpen) {
        delay(60L)
        if (drawerOpen) {
            runCatching { drawerFirstItemFocusRequester.requestFocus() }
        } else {
            runCatching { rootFocusRequester.requestFocus() }
        }
    }

    BackHandler(enabled = drawerOpen) {
        drawerOpen = false
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .focusRequester(rootFocusRequester)
            .focusable()
            .onPreviewKeyEvent { keyEvent ->
                if (keyEvent.type == KeyEventType.KeyDown && keyEvent.nativeKeyEvent.repeatCount == 0) {
                    val code = keyEvent.nativeKeyEvent.keyCode
                    if (!drawerOpen && (
                            code == KeyEvent.KEYCODE_DPAD_CENTER ||
                                code == KeyEvent.KEYCODE_ENTER ||
                                code == KeyEvent.KEYCODE_NUMPAD_ENTER ||
                                code == KeyEvent.KEYCODE_MENU
                            )
                    ) {
                        drawerOpen = true
                        return@onPreviewKeyEvent true
                    }
                    if (drawerOpen && code == KeyEvent.KEYCODE_MENU) {
                        drawerOpen = false
                        return@onPreviewKeyEvent true
                    }
                }
                false
            }
            .clickable(
                enabled = !drawerOpen,
                onClick = { drawerOpen = true },
            ),
    ) {
        TvPomodoroDisplayContent(
            baseUrl = state.activeUrl,
            snapshot = state.tvSnapshot,
            fetchedAtMonotonicMs = state.tvFetchedAtMonotonicMs,
            lastSuccessfulSyncMs = state.lastSuccessfulSyncMs,
            connectionKind = state.activeConnectionKind,
            isOffline = state.isOffline,
            oledShiftEnabled = state.config.oledShiftEnabled,
            ambientDimMode = state.config.ambientDimMode,
            onRequestImmediateRefresh = onRefreshNow,
        )

        // Brief 6-second launch whisper bottom-right ("OK / Menu")
        AnimatedVisibility(
            visible = showLaunchWhisper && !drawerOpen,
            enter = fadeIn(tween(300)),
            exit = fadeOut(tween(700)),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 48.dp, bottom = 14.dp),
        ) {
            Row(
                modifier = Modifier
                    .background(TimeboColors.Card.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                    .border(1.dp, TimeboColors.Border, RoundedCornerShape(999.dp))
                    .padding(horizontal = 12.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.Tune,
                    contentDescription = null,
                    tint = TimeboColors.Secondary,
                    modifier = Modifier.size(13.dp),
                )
                Text(
                    text = "OK / Menu",
                    color = TimeboColors.Secondary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        // Hidden-until-needed D-Pad Remote Drawer (right sheet 340dp wide, 55% black scrim)
        AnimatedVisibility(
            visible = drawerOpen,
            enter = fadeIn(tween(180)),
            exit = fadeOut(tween(180)),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.55f))
                    .clickable { drawerOpen = false },
            )
        }

        AnimatedVisibility(
            visible = drawerOpen,
            enter = slideInHorizontally(tween(220)) { it } + fadeIn(tween(180)),
            exit = slideOutHorizontally(tween(180)) { it } + fadeOut(tween(150)),
            modifier = Modifier.align(Alignment.CenterEnd),
        ) {
            TvRemoteDrawer(
                keepScreenOn = state.config.keepScreenOn,
                ambientDimMode = state.config.ambientDimMode,
                oledShiftEnabled = state.config.oledShiftEnabled,
                activeUrl = state.activeUrl,
                connectionKind = state.activeConnectionKind,
                isRefreshing = state.isTvRefreshing,
                availableUpdate = state.availableUpdate,
                updateDownloadProgress = state.updateDownloadProgress,
                firstItemFocusRequester = drawerFirstItemFocusRequester,
                onToggleKeepScreenOn = { onToggleKeepScreenOn(!state.config.keepScreenOn) },
                onToggleAmbientDim = { onToggleAmbientDim(!state.config.ambientDimMode) },
                onToggleOledShift = { onToggleOledShift(!state.config.oledShiftEnabled) },
                onRefreshNow = {
                    onRefreshNow()
                    drawerOpen = false
                },
                onOpenServerConnection = {
                    drawerOpen = false
                    onOpenServerConnection()
                },
                onCheckOrDownloadUpdate = {
                    if (state.availableUpdate != null) {
                        onDownloadUpdate()
                    } else {
                        onCheckUpdates()
                    }
                },
            )
        }
    }
}

/**
 * Reusable pure 16:9 Android TV Pomodoro Display shared by [TvPomodoroScreen] and [TimeboDreamService].
 */
@Composable
fun TvPomodoroDisplayContent(
    baseUrl: String,
    snapshot: TvNowResponse?,
    fetchedAtMonotonicMs: Long,
    lastSuccessfulSyncMs: Long,
    connectionKind: ConnectionKind,
    isOffline: Boolean,
    oledShiftEnabled: Boolean,
    ambientDimMode: Boolean,
    onRequestImmediateRefresh: () -> Unit,
) {
    // 1-second local wall-clock & countdown interpolation ticker
    var nowMonotonicMs by remember { mutableLongStateOf(SystemClock.elapsedRealtime()) }
    var wallTime by remember { mutableStateOf(LocalTime.now()) }
    var wallDate by remember { mutableStateOf(LocalDate.now()) }

    LaunchedEffect(Unit) {
        while (true) {
            nowMonotonicMs = SystemClock.elapsedRealtime()
            wallTime = LocalTime.now()
            wallDate = LocalDate.now()
            delay(1_000L)
        }
    }

    // OLED burn-in protection: smooth 2000ms orbit ±4dp every 2 minutes
    var orbitIndex by remember { mutableIntStateOf(0) }
    LaunchedEffect(oledShiftEnabled) {
        if (!oledShiftEnabled) {
            orbitIndex = 0
            return@LaunchedEffect
        }
        while (true) {
            delay(OLED_SHIFT_INTERVAL_MS)
            orbitIndex = (orbitIndex + 1) % OLED_ORBIT_DP.size
        }
    }
    val targetOffset = if (oledShiftEnabled) OLED_ORBIT_DP[orbitIndex] else (0 to 0)
    val shiftX by animateDpAsState(
        targetValue = targetOffset.first.dp,
        animationSpec = tween(durationMillis = 2000),
        label = "oledShiftX",
    )
    val shiftY by animateDpAsState(
        targetValue = targetOffset.second.dp,
        animationSpec = tween(durationMillis = 2000),
        label = "oledShiftY",
    )

    val interpolated = remember(snapshot, fetchedAtMonotonicMs, nowMonotonicMs) {
        snapshot?.let {
            TvCountdownInterpolator.interpolate(
                snapshot = it,
                fetchedAtMonotonicMs = fetchedAtMonotonicMs,
                nowMonotonicMs = nowMonotonicMs,
            )
        }
    }

    // When a block completes locally or a next block starts locally, immediately refresh from server
    var lastTriggeredSnapshotTime by remember { mutableLongStateOf(-1L) }
    LaunchedEffect(interpolated?.shouldTriggerImmediateRefresh, fetchedAtMonotonicMs) {
        if (interpolated?.shouldTriggerImmediateRefresh == true && lastTriggeredSnapshotTime != fetchedAtMonotonicMs) {
            lastTriggeredSnapshotTime = fetchedAtMonotonicMs
            onRequestImmediateRefresh()
        }
    }

    val canvasColor by animateColorAsState(
        targetValue = if (ambientDimMode) TimeboColors.AmbientDimCanvas else TimeboColors.Obsidian,
        animationSpec = tween(500),
        label = "tvCanvasColor",
    )
    val contentAlpha by animateFloatAsState(
        targetValue = if (ambientDimMode) 0.62f else 1.0f,
        animationSpec = tween(500),
        label = "tvContentAlpha",
    )

    val activeRawColor = parseBlockColor(interpolated?.currentBlock?.color, TimeboColors.Terracotta)
    val ambientWashAlpha = if (ambientDimMode) 0.04f else 0.12f

    val isStale = lastSuccessfulSyncMs > 0L && (nowMonotonicMs - lastSuccessfulSyncMs) > STALE_THRESHOLD_MS
    val statusDotColor = when {
        isOffline -> TimeboColors.StatusOffline
        isStale -> TimeboColors.StatusStale
        else -> TimeboColors.StatusOk
    }
    val isCzech = snapshot?.isCzech ?: true

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(canvasColor),
    ) {
        // Subtle radial ambient wash behind top-left hero when a block is active
        if (interpolated?.currentBlock != null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.radialGradient(
                            colors = listOf(
                                activeRawColor.copy(alpha = ambientWashAlpha),
                                Color.Transparent,
                            ),
                            center = Offset(240f, 160f),
                            radius = 780f,
                        )
                    ),
            )
        }

        // 3-Zone 16:9 Editorial Layout inside 5% overscan safe margins (48dp H, 27dp V)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .offset(x = shiftX, y = shiftY)
                .alpha(contentAlpha)
                .padding(horizontal = 48.dp, vertical = 27.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            // Zone 1: Top Utility Strip (36dp)
            TvTopUtilityStrip(
                statusDotColor = statusDotColor,
                connectionKind = connectionKind,
                isOffline = isOffline,
                wallDate = wallDate,
                wallTime = wallTime,
                isCzech = isCzech,
            )

            // Zone 2: Center Hero Stage (weight 1f)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                when {
                    interpolated == null -> {
                        TvLoadingOrOfflineHero(
                            isOffline = isOffline,
                            baseUrl = baseUrl,
                            isCzech = isCzech,
                        )
                    }

                    interpolated.currentBlock != null -> {
                        TvActiveBlockHero(
                            baseUrl = baseUrl,
                            block = interpolated.currentBlock,
                            interpolated = interpolated,
                            isCzech = isCzech,
                        )
                    }

                    else -> {
                        TvFreeTimeHero(
                            wallTime = wallTime,
                            nextBlock = interpolated.nextBlock,
                            nextStartsInSec = interpolated.nextStartsInSec,
                            isCzech = isCzech,
                        )
                    }
                }
            }

            // Zone 3: Bottom Horizon Dock (~104dp)
            TvBottomHorizonDock(
                nextBlock = interpolated?.nextBlock,
                nextStartsInSec = interpolated?.nextStartsInSec,
                upcomingAfterNext = interpolated?.upcomingAfterNext.orEmpty(),
                quote = snapshot?.quote.orEmpty(),
                isCzech = isCzech,
            )
        }
    }
}

@Composable
private fun TvTopUtilityStrip(
    statusDotColor: Color,
    connectionKind: ConnectionKind,
    isOffline: Boolean,
    wallDate: LocalDate,
    wallTime: LocalTime,
    isCzech: Boolean,
) {
    val dateLabel = remember(wallDate, isCzech) {
        val locale = if (isCzech) Locale("cs", "CZ") else Locale.ENGLISH
        val pattern = if (isCzech) "EEE d. MMMM" else "EEE, MMM d"
        val formatted = wallDate.format(DateTimeFormatter.ofPattern(pattern, locale))
        formatted.replaceFirstChar { if (it.isLowerCase()) it.titlecase(locale) else it.toString() }
    }
    val timeLabel = remember(wallTime) {
        "%02d:%02d".format(wallTime.hour, wallTime.minute)
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(36.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            TimeboBrandMark(size = 20.dp)
            Text(
                text = "TIMEBOPRINT",
                color = TimeboColors.Muted,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.7.sp,
            )
            Box(
                modifier = Modifier
                    .size(6.dp)
                    .background(statusDotColor, CircleShape),
            )
            if (isOffline) {
                Text(
                    text = if (isCzech) "OFFLINE" else "OFFLINE",
                    color = TimeboColors.StatusOffline,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.8.sp,
                )
            } else if (connectionKind == ConnectionKind.REMOTE) {
                Text(
                    text = "REMOTE",
                    color = TimeboColors.Muted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    letterSpacing = 0.8.sp,
                )
            }
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                text = dateLabel,
                color = TimeboColors.Secondary,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
            )
            Text(
                text = timeLabel,
                color = TimeboColors.Ivory,
                style = TextStyle(
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFeatureSettings = "tnum",
                ),
            )
        }
    }
}

@Composable
private fun TvActiveBlockHero(
    baseUrl: String,
    block: TvNowBlock,
    interpolated: InterpolatedTvState,
    isCzech: Boolean,
) {
    val rawAccent = parseBlockColor(block.color, TimeboColors.Terracotta)
    val legibleAccent = readableAccentOnDark(rawAccent)
    val coverUrl = remember(baseUrl, block.coverUrl) {
        TimeboApiClient.resolveMediaUrl(baseUrl, block.coverUrl)
    }

    val countdownText = TvCountdownInterpolator.formatCountdown(interpolated.remainingSec)
    val hasHours = interpolated.remainingSec >= 3600
    val isFinalThreeMinutes = interpolated.remainingSec in 1..180

    val timerColor by animateColorAsState(
        targetValue = if (isFinalThreeMinutes) TimeboColors.Terracotta else TimeboColors.Ivory,
        animationSpec = tween(600),
        label = "timerUrgencyColor",
    )

    // Smooth linear progress interpolation per Screenrove interior-progress-bar guidance
    val animatedProgress by animateFloatAsState(
        targetValue = interpolated.progress.coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 900, easing = LinearEasing),
        label = "heroProgressFill",
    )

    val pct = (interpolated.progress * 100f).toInt().coerceIn(0, 100)
    val durationLabel = TvCountdownInterpolator.formatDurationMin(block.durationMin)
    val eyebrowPrefix = if (isCzech) "PRÁVĚ TEĎ" else "NOW"
    val contextTag = block.projectName?.takeIf { it.isNotBlank() }
        ?: block.calendarName?.takeIf { it.isNotBlank() }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(if (coverUrl != null) 32.dp else 22.dp),
    ) {
        if (coverUrl != null) {
            Box(
                modifier = Modifier
                    .size(width = 132.dp, height = 198.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(TimeboColors.Card)
                    .border(1.5.dp, rawAccent.copy(alpha = 0.85f), RoundedCornerShape(8.dp)),
            ) {
                AsyncImage(
                    model = coverUrl,
                    contentDescription = block.label,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        } else {
            // Crisp 6dp Bauhaus vertical accent stripe in pure block pigment
            Box(
                modifier = Modifier
                    .width(6.dp)
                    .fillMaxHeight()
                    .padding(vertical = 8.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(rawAccent),
            )
        }

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // Eyebrow: dot + PRÁVĚ TEĎ · 10:00 – 11:30 (+ optional project/calendar tag)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(rawAccent, CircleShape),
                )
                Text(
                    text = "$eyebrowPrefix · ${block.startTime} – ${block.endTime}",
                    color = legibleAccent,
                    style = TextStyle(
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.6.sp,
                        fontFeatureSettings = "tnum",
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!contextTag.isNullOrBlank()) {
                    Text(
                        text = contextTag,
                        color = TimeboColors.Secondary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .background(TimeboColors.Card, RoundedCornerShape(6.dp))
                            .border(1.dp, TimeboColors.Border, RoundedCornerShape(6.dp))
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                    )
                }
            }

            // Block title (40sp Bold, max 2 lines)
            Text(
                text = block.label,
                color = TimeboColors.Ivory,
                fontSize = 40.sp,
                lineHeight = 46.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = (-0.8).sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )

            // Massive tabular countdown timer + quiet percentage/duration sub-label
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                Text(
                    text = countdownText,
                    color = timerColor,
                    style = TextStyle(
                        fontSize = if (hasHours) 96.sp else 120.sp,
                        lineHeight = if (hasHours) 100.sp else 122.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-3.0).sp,
                        fontFeatureSettings = "tnum",
                    ),
                    maxLines = 1,
                    softWrap = false,
                )

                Text(
                    text = "$pct% · $durationLabel",
                    color = TimeboColors.Secondary,
                    style = TextStyle(
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Medium,
                        fontFeatureSettings = "tnum",
                    ),
                    modifier = Modifier.padding(bottom = 18.dp),
                )
            }

            Spacer(modifier = Modifier.height(4.dp))

            // Precision Bauhaus horizontal progress bar (10dp height, 5dp radius, 3dp ivory leading cap)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(10.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(TimeboColors.Ivory.copy(alpha = 0.12f)),
                ) {
                    val fillFraction = animatedProgress.coerceAtLeast(0.008f)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth(fillFraction)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(5.dp))
                            .background(rawAccent),
                        horizontalArrangement = Arrangement.End,
                    ) {
                        Box(
                            modifier = Modifier
                                .width(3.dp)
                                .fillMaxHeight()
                                .background(TimeboColors.Ivory),
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = block.startTime,
                        color = TimeboColors.Muted,
                        style = TextStyle(
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium,
                            fontFeatureSettings = "tnum",
                        ),
                    )
                    Text(
                        text = block.endTime,
                        color = TimeboColors.Muted,
                        style = TextStyle(
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium,
                            fontFeatureSettings = "tnum",
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun TvFreeTimeHero(
    wallTime: LocalTime,
    nextBlock: TvNextBlock?,
    nextStartsInSec: Int?,
    isCzech: Boolean,
) {
    val hhmm = remember(wallTime) { "%02d:%02d".format(wallTime.hour, wallTime.minute) }
    val ss = remember(wallTime) { ":%02d".format(wallTime.second) }

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text = if (isCzech) "VOLNÝ ČAS" else "FREE TIME",
            color = TimeboColors.Secondary,
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 2.2.sp,
        )

        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                text = hhmm,
                color = TimeboColors.Ivory,
                style = TextStyle(
                    fontSize = 124.sp,
                    lineHeight = 128.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-3.5).sp,
                    fontFeatureSettings = "tnum",
                ),
            )
            Text(
                text = ss,
                color = TimeboColors.Muted,
                style = TextStyle(
                    fontSize = 42.sp,
                    fontWeight = FontWeight.Medium,
                    fontFeatureSettings = "tnum",
                ),
                modifier = Modifier.padding(bottom = 18.dp),
            )
        }

        if (nextBlock != null) {
            val nextColor = parseBlockColor(nextBlock.color, TimeboColors.Ochre)
            val startsLabel = nextStartsInSec?.let {
                TvCountdownInterpolator.formatStartsIn(it, isCzech)
            }.orEmpty()
            val prefix = if (isCzech) "Další" else "Up next"

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .background(nextColor, CircleShape),
                )
                Text(
                    text = buildString {
                        append(prefix)
                        if (startsLabel.isNotBlank()) {
                            append(" ")
                            append(startsLabel)
                        }
                        append(" · ")
                        append(nextBlock.startTime)
                        append(" ")
                        append(nextBlock.label)
                    },
                    color = TimeboColors.Ivory.copy(alpha = 0.92f),
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        } else {
            Text(
                text = if (isCzech) "Dnešní plán hotov" else "All done for today",
                color = TimeboColors.Secondary,
                fontSize = 22.sp,
                fontWeight = FontWeight.Medium,
            )
        }
    }
}

@Composable
private fun TvLoadingOrOfflineHero(
    isOffline: Boolean,
    baseUrl: String,
    isCzech: Boolean,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (!isOffline) {
            CircularProgressIndicator(
                color = TimeboColors.Terracotta,
                strokeWidth = 3.dp,
                modifier = Modifier.size(36.dp),
            )
        }
        Text(
            text = when {
                isOffline && isCzech -> "Připojování k serveru TimeboPrint…"
                isOffline -> "Reconnecting to TimeboPrint server…"
                isCzech -> "Načítání dnešního plánu…"
                else -> "Loading today's schedule…"
            },
            color = TimeboColors.Ivory,
            fontSize = 22.sp,
            fontWeight = FontWeight.SemiBold,
        )
        if (baseUrl.isNotBlank()) {
            Text(
                text = baseUrl,
                color = TimeboColors.Muted,
                fontSize = 14.sp,
            )
        }
    }
}

@Composable
private fun TvBottomHorizonDock(
    nextBlock: TvNextBlock?,
    nextStartsInSec: Int?,
    upcomingAfterNext: List<TvNextBlock>,
    quote: String,
    isCzech: Boolean,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(104.dp),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // Left (weight 1.15f): Quiet Up-Next Card (#1C1A17 + 1dp hairline + 4dp left color stripe)
        Box(
            modifier = Modifier
                .weight(1.15f)
                .fillMaxHeight()
                .clip(RoundedCornerShape(12.dp))
                .background(TimeboColors.Card)
                .border(1.dp, TimeboColors.Border, RoundedCornerShape(12.dp)),
        ) {
            if (nextBlock != null) {
                val stripeColor = parseBlockColor(nextBlock.color, TimeboColors.Ochre)
                val nextEyebrow = if (isCzech) "DALŠÍ · ${nextBlock.startTime}" else "UP NEXT · ${nextBlock.startTime}"
                val startsLabel = nextStartsInSec?.let {
                    TvCountdownInterpolator.formatStartsIn(it, isCzech)
                }.orEmpty()
                val durationLabel = TvCountdownInterpolator.formatDurationMin(nextBlock.durationMin)

                Row(modifier = Modifier.fillMaxSize()) {
                    Box(
                        modifier = Modifier
                            .width(4.dp)
                            .fillMaxHeight()
                            .background(stripeColor),
                    )
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 18.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = nextEyebrow,
                                color = TimeboColors.Secondary,
                                style = TextStyle(
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.2.sp,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                            if (startsLabel.isNotBlank()) {
                                Text(
                                    text = startsLabel,
                                    color = TimeboColors.Terracotta,
                                    style = TextStyle(
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFeatureSettings = "tnum",
                                    ),
                                )
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            Text(
                                text = nextBlock.label,
                                color = TimeboColors.Ivory,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Spacer(modifier = Modifier.width(12.dp))
                            Text(
                                text = durationLabel,
                                color = TimeboColors.Secondary,
                                style = TextStyle(
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Medium,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                        }
                    }
                }
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    Text(
                        text = if (isCzech) "Žádné další dnešní bloky" else "No more blocks scheduled today",
                        color = TimeboColors.Muted,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        // Right (weight 1f): Subtle upcoming timeline strip (stepped opacity 0.85 -> 0.65 -> 0.45)
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .padding(vertical = 4.dp),
            verticalArrangement = Arrangement.Center,
        ) {
            val upcoming = upcomingAfterNext.take(4)
            if (upcoming.isNotEmpty()) {
                val alphas = listOf(0.85f, 0.65f, 0.45f, 0.35f)
                Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    upcoming.forEachIndexed { idx, item ->
                        val rowAlpha = alphas.getOrElse(idx) { 0.35f }
                        val dotColor = parseBlockColor(item.color, TimeboColors.Secondary)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .alpha(rowAlpha),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                text = item.startTime,
                                color = TimeboColors.Secondary,
                                style = TextStyle(
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .background(dotColor, CircleShape),
                            )
                            Text(
                                text = item.label,
                                color = TimeboColors.Ivory,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            } else if (quote.isNotBlank()) {
                Text(
                    text = "“$quote”",
                    color = TimeboColors.Muted,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun TvRemoteDrawer(
    keepScreenOn: Boolean,
    ambientDimMode: Boolean,
    oledShiftEnabled: Boolean,
    activeUrl: String,
    connectionKind: ConnectionKind,
    isRefreshing: Boolean,
    availableUpdate: AppUpdateInfo?,
    updateDownloadProgress: Int?,
    firstItemFocusRequester: FocusRequester,
    onToggleKeepScreenOn: () -> Unit,
    onToggleAmbientDim: () -> Unit,
    onToggleOledShift: () -> Unit,
    onRefreshNow: () -> Unit,
    onOpenServerConnection: () -> Unit,
    onCheckOrDownloadUpdate: () -> Unit,
) {
    Column(
        modifier = Modifier
            .width(340.dp)
            .fillMaxHeight()
            .background(TimeboColors.Card)
            .border(1.dp, TimeboColors.Border)
            .padding(horizontal = 20.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                TimeboBrandMark(size = 20.dp)
                Text(
                    text = "Display Controls",
                    color = TimeboColors.Ivory,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            Text(
                text = "${if (connectionKind == ConnectionKind.LOCAL) "Local LAN" else "Remote"} · $activeUrl",
                color = TimeboColors.Muted,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Spacer(modifier = Modifier.height(4.dp))

        TvDrawerActionRow(
            icon = Icons.Default.ScreenLockPortrait,
            title = "Keep Screen On",
            subtitle = "Blocks Ambient Mode & screensavers",
            badge = if (keepScreenOn) "ON" else "OFF",
            badgeActive = keepScreenOn,
            modifier = Modifier.focusRequester(firstItemFocusRequester),
            onClick = onToggleKeepScreenOn,
        )

        TvDrawerActionRow(
            icon = Icons.Default.BrightnessLow,
            title = "Ambient Dim",
            subtitle = "Low-glare studio mode for evening",
            badge = if (ambientDimMode) "ON" else "OFF",
            badgeActive = ambientDimMode,
            onClick = onToggleAmbientDim,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Tune,
            title = "OLED Pixel Shift",
            subtitle = "Gentle ±4dp drift every 2 min",
            badge = if (oledShiftEnabled) "ON" else "OFF",
            badgeActive = oledShiftEnabled,
            onClick = onToggleOledShift,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Refresh,
            title = if (isRefreshing) "Refreshing…" else "Refresh Now",
            subtitle = "Fetch latest schedule immediately",
            onClick = onRefreshNow,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Lan,
            title = "Server Connection",
            subtitle = "LAN discovery & Tailscale URLs",
            onClick = onOpenServerConnection,
        )

        TvDrawerActionRow(
            icon = Icons.Default.SystemUpdate,
            title = when {
                updateDownloadProgress != null -> "Downloading $updateDownloadProgress%"
                availableUpdate != null -> "Install Update v${availableUpdate.versionName}"
                else -> "Check for Updates"
            },
            subtitle = "Current version v${BuildConfig.VERSION_NAME}",
            badge = if (availableUpdate != null) "NEW" else null,
            badgeActive = availableUpdate != null,
            onClick = onCheckOrDownloadUpdate,
        )
    }
}

@Composable
private fun TvDrawerActionRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    badge: String? = null,
    badgeActive: Boolean = false,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = if (focused) 1.02f else 1f,
        label = "tvDrawerRowScale",
    )

    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .scale(scale)
            .clip(RoundedCornerShape(10.dp))
            .background(if (focused) TimeboColors.SurfaceElevated else TimeboColors.Obsidian.copy(alpha = 0.55f))
            .border(
                width = if (focused) 2.dp else 1.dp,
                color = if (focused) TimeboColors.Terracotta else TimeboColors.Border,
                shape = RoundedCornerShape(10.dp),
            )
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (focused) TimeboColors.Terracotta else TimeboColors.Secondary,
            modifier = Modifier.size(20.dp),
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(
                text = title,
                color = TimeboColors.Ivory,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                color = TimeboColors.Muted,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (badge != null) {
            Text(
                text = badge,
                color = if (badgeActive) Color.White else TimeboColors.Muted,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .background(
                        if (badgeActive) TimeboColors.Terracotta else TimeboColors.SurfaceElevated,
                        RoundedCornerShape(999.dp),
                    )
                    .padding(horizontal = 9.dp, vertical = 3.dp),
            )
        }
    }
}

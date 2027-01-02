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
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BrightnessLow
import androidx.compose.material.icons.filled.Cake
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Lan
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.ScreenLockPortrait
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.ViewAgenda
import androidx.compose.material.icons.filled.Visibility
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
import androidx.compose.runtime.rememberCoroutineScope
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import dev.timeboprint.BuildConfig
import dev.timeboprint.data.AppUpdateInfo
import dev.timeboprint.data.ChimeMode
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.data.DimMode
import dev.timeboprint.data.InterpolatedTvState
import dev.timeboprint.data.SecondsDisplayMode
import dev.timeboprint.data.TimeboApiClient
import dev.timeboprint.data.TvBirthdays
import dev.timeboprint.data.TvCountdownInterpolator
import dev.timeboprint.data.TvMediaItem
import dev.timeboprint.data.TvNextBlock
import dev.timeboprint.data.TvNowBlock
import dev.timeboprint.data.TvNowResponse
import dev.timeboprint.data.TvTimelineBlock
import dev.timeboprint.data.TvViewMode
import dev.timeboprint.ui.TimeboUiState
import dev.timeboprint.ui.theme.TimeboBrandMark
import dev.timeboprint.ui.theme.TimeboColors
import dev.timeboprint.ui.theme.parseBlockColor
import dev.timeboprint.ui.theme.readableAccentOnDark
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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

private const val POLL_INTERVAL_MS = 30_000L
private const val UPDATE_POLL_INTERVAL_MS = 3_600_000L
private const val OLED_SHIFT_INTERVAL_MS = 120_000L
private const val STALE_THRESHOLD_MS = 65_000L

private data class TransitionCueBanner(
    val eyebrow: String,
    val headline: String,
    val accent: Color,
    val durationMs: Long = 8_000L,
)

/**
 * Full-screen Android TV Pomodoro Display (zero planning/editing controls).
 *
 * Remote D-pad shortcuts:
 * - OK / Menu: Scrollable TV Settings Drawer (seconds mode, view mode, chimes, evening dim, updates)
 * - Left / Right: Full Day Timeline overlay (Up/Down scrolls, Back/Left/Right closes)
 * - Up / Down: Toggle Standard <-> Calm Minimal view mode
 */
@Composable
fun TvPomodoroScreen(
    state: TimeboUiState,
    onRefreshNow: () -> Unit,
    onPerformTvAction: (action: String, blockId: String) -> Unit = { _, _ -> },
    onPlayMedia: (TvPlaybackTarget) -> Unit = {},
    onToggleKeepScreenOn: (Boolean) -> Unit,
    onChangeDimMode: (DimMode) -> Unit,
    onChangeSecondsDisplayMode: (SecondsDisplayMode) -> Unit,
    onChangeChimeMode: (ChimeMode) -> Unit,
    onChangeTvViewMode: (TvViewMode) -> Unit,
    onToggleOledShift: (Boolean) -> Unit,
    onOpenServerConnection: () -> Unit,
    onCheckUpdates: () -> Unit,
    onCheckUpdatesSilent: () -> Unit = {},
    onDownloadUpdate: () -> Unit,
) {
    val rootView = LocalView.current
    val keepScreenOn = state.config.keepScreenOn
    val isCzech = state.tvSnapshot?.isCzech ?: true

    // Belt-and-suspenders alongside WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON in MainActivity:
    // keeps root Compose view awake so Android TV Ambient Mode & Jellyfin/Wholphin screensavers never trigger.
    DisposableEffect(rootView, keepScreenOn) {
        rootView.keepScreenOn = keepScreenOn
        onDispose {
            rootView.keepScreenOn = false
        }
    }

    var drawerOpen by remember { mutableStateOf(false) }
    var timelineOpen by remember { mutableStateOf(false) }
    var showLaunchWhisper by remember { mutableStateOf(true) }
    var modeToastText by remember { mutableStateOf<String?>(null) }
    var okHoldHintText by remember { mutableStateOf<String?>(null) }
    val coroutineScope = rememberCoroutineScope()
    var okHoldJob by remember { mutableStateOf<Job?>(null) }
    var okLongPressFired by remember { mutableStateOf(false) }

    val rootFocusRequester = remember { FocusRequester() }
    val drawerFirstItemFocusRequester = remember { FocusRequester() }
    val timelineFocusRequester = remember { FocusRequester() }

    // Brief 6-second launch whisper bottom-right then fade to 0f
    LaunchedEffect(Unit) {
        delay(6_500L)
        showLaunchWhisper = false
    }

    // Auto-clear brief view-mode switch toast
    LaunchedEffect(modeToastText) {
        if (modeToastText != null) {
            delay(2_200L)
            modeToastText = null
        }
    }

    // Real-time SSE push stream from PC server: instant TV refresh on schedule edits & app update pushes
    LaunchedEffect(state.activeUrl) {
        if (state.activeUrl.isBlank()) return@LaunchedEffect
        TimeboApiClient.streamTvEvents(state.activeUrl).collect { event ->
            when (event) {
                "schedule-changed" -> onRefreshNow()
                "app-update" -> onCheckUpdatesSilent()
            }
        }
    }

    // Periodic fallback /api/tv/now polling (30s) alongside instant SSE push
    LaunchedEffect(state.activeUrl) {
        if (state.activeUrl.isBlank()) return@LaunchedEffect
        while (true) {
            onRefreshNow()
            delay(POLL_INTERVAL_MS)
        }
    }

    // Periodic silent check for new Android TV releases (every 60 minutes)
    LaunchedEffect(Unit) {
        while (true) {
            delay(UPDATE_POLL_INTERVAL_MS)
            onCheckUpdatesSilent()
        }
    }

    // Manage focus handoff cleanly between main display, Day Timeline overlay, and Settings drawer
    LaunchedEffect(drawerOpen, timelineOpen) {
        delay(60L)
        when {
            drawerOpen -> runCatching { drawerFirstItemFocusRequester.requestFocus() }
            timelineOpen -> runCatching { timelineFocusRequester.requestFocus() }
            else -> runCatching { rootFocusRequester.requestFocus() }
        }
    }

    BackHandler(enabled = drawerOpen || timelineOpen) {
        drawerOpen = false
        timelineOpen = false
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .focusRequester(rootFocusRequester)
            .focusable()
            .onPreviewKeyEvent { keyEvent ->
                val code = keyEvent.nativeKeyEvent.keyCode
                val isOkKey =
                    code == KeyEvent.KEYCODE_DPAD_CENTER ||
                    code == KeyEvent.KEYCODE_ENTER ||
                    code == KeyEvent.KEYCODE_NUMPAD_ENTER

                // Main screen: distinguish short tap OK (Settings Drawer) vs hold OK (>= 600ms: Play media or Complete & Next)
                if (!drawerOpen && !timelineOpen && isOkKey) {
                    if (keyEvent.type == KeyEventType.KeyDown) {
                        if (keyEvent.nativeKeyEvent.repeatCount == 0) {
                            okLongPressFired = false
                            okHoldJob?.cancel()
                            val cur = state.tvSnapshot?.currentBlock
                            val nxt = state.tvSnapshot?.nextBlock
                            val isCurMedia = cur != null && (
                                !cur.jellyfinItemId.isNullOrBlank() ||
                                cur.isExternal ||
                                !cur.playUrl.isNullOrBlank()
                            )
                            val isNxtMedia = cur == null && nxt != null && (
                                !nxt.jellyfinItemId.isNullOrBlank() ||
                                nxt.isExternal ||
                                !nxt.playUrl.isNullOrBlank()
                            )
                            okHoldHintText = when {
                                isCurMedia || isNxtMedia ->
                                    if (isCzech) "Držte OK · Přehrát" else "Hold OK · Play"
                                cur != null && !cur.completed ->
                                    if (isCzech) "Držte OK · Dokončit & další" else "Hold OK · Complete & Next"
                                nxt != null ->
                                    if (isCzech) "Držte OK · Spustit další" else "Hold OK · Start Next"
                                else -> null
                            }
                            okHoldJob = coroutineScope.launch {
                                delay(600L)
                                okLongPressFired = true
                                okHoldHintText = null
                                when {
                                    isCurMedia && cur != null -> {
                                        onPlayMedia(
                                            TvPlaybackTarget(
                                                blockId = cur.id,
                                                label = cur.label,
                                                itemId = cur.jellyfinItemId,
                                                serverId = cur.jellyfinServerId,
                                                userId = cur.jellyfinUserId,
                                                positionMs = cur.playbackPositionMs,
                                                isExternal = cur.isExternal,
                                                externalUrl = cur.externalUrl,
                                                playUrl = cur.playUrl,
                                            ),
                                        )
                                        modeToastText = "▶ ${cur.label}"
                                    }
                                    isNxtMedia && nxt != null -> {
                                        onPlayMedia(
                                            TvPlaybackTarget(
                                                blockId = nxt.id,
                                                label = nxt.label,
                                                itemId = nxt.jellyfinItemId,
                                                serverId = nxt.jellyfinServerId,
                                                userId = nxt.jellyfinUserId,
                                                positionMs = nxt.playbackPositionMs,
                                                isExternal = nxt.isExternal,
                                                externalUrl = nxt.externalUrl,
                                                playUrl = nxt.playUrl,
                                            ),
                                        )
                                        modeToastText = "▶ ${nxt.label}"
                                    }
                                    cur != null && !cur.completed -> {
                                        onPerformTvAction("complete_and_next", cur.id)
                                        modeToastText = if (isCzech) "✓ Dokončeno · Další blok" else "✓ Done · Next block"
                                    }
                                    nxt != null -> {
                                        onPerformTvAction("start_early", nxt.id)
                                        modeToastText = "▶ ${nxt.label}"
                                    }
                                }
                            }
                        }
                        return@onPreviewKeyEvent true
                    }
                    if (keyEvent.type == KeyEventType.KeyUp) {
                        okHoldJob?.cancel()
                        okHoldJob = null
                        okHoldHintText = null
                        if (!okLongPressFired) {
                            drawerOpen = true
                        }
                        okLongPressFired = false
                        return@onPreviewKeyEvent true
                    }
                }

                if (keyEvent.type == KeyEventType.KeyDown && keyEvent.nativeKeyEvent.repeatCount == 0) {
                    if (timelineOpen) {
                        if (
                            code == KeyEvent.KEYCODE_DPAD_LEFT ||
                            code == KeyEvent.KEYCODE_DPAD_RIGHT ||
                            code == KeyEvent.KEYCODE_BACK
                        ) {
                            timelineOpen = false
                            return@onPreviewKeyEvent true
                        }
                        if (code == KeyEvent.KEYCODE_MENU) {
                            timelineOpen = false
                            drawerOpen = true
                            return@onPreviewKeyEvent true
                        }
                        return@onPreviewKeyEvent false
                    }

                    if (drawerOpen) {
                        if (code == KeyEvent.KEYCODE_MENU) {
                            drawerOpen = false
                            return@onPreviewKeyEvent true
                        }
                        return@onPreviewKeyEvent false
                    }

                    // Main full-screen display shortcuts
                    when (code) {
                        KeyEvent.KEYCODE_MENU -> {
                            drawerOpen = true
                            return@onPreviewKeyEvent true
                        }

                        KeyEvent.KEYCODE_DPAD_LEFT,
                        KeyEvent.KEYCODE_DPAD_RIGHT,
                        -> {
                            timelineOpen = true
                            return@onPreviewKeyEvent true
                        }

                        KeyEvent.KEYCODE_DPAD_UP,
                        KeyEvent.KEYCODE_DPAD_DOWN,
                        -> {
                            val nextMode = state.config.tvViewMode.toggle()
                            onChangeTvViewMode(nextMode)
                            modeToastText = when {
                                nextMode == TvViewMode.MINIMAL && isCzech -> "Klidný minimální režim"
                                nextMode == TvViewMode.MINIMAL -> "Calm Minimal view"
                                isCzech -> "Standardní zobrazení"
                                else -> "Standard view"
                            }
                            return@onPreviewKeyEvent true
                        }
                    }
                }
                false
            }
            .clickable(
                enabled = !drawerOpen && !timelineOpen,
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
            dimMode = state.config.dimMode,
            secondsDisplayMode = state.config.secondsDisplayMode,
            chimeMode = state.config.chimeMode,
            viewMode = state.config.tvViewMode,
            availableUpdate = state.availableUpdate,
            enableAudioCues = true,
            onRequestImmediateRefresh = onRefreshNow,
        )

        // Brief view-mode / OK-hold action pill at bottom-center
        val bottomPillText = okHoldHintText ?: modeToastText
        AnimatedVisibility(
            visible = bottomPillText != null && !drawerOpen && !timelineOpen,
            enter = fadeIn(tween(150)) + slideInVertically(tween(150)) { it / 2 },
            exit = fadeOut(tween(300)),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 22.dp),
        ) {
            bottomPillText?.let { label ->
                Row(
                    modifier = Modifier
                        .background(TimeboColors.Card.copy(alpha = 0.94f), RoundedCornerShape(999.dp))
                        .border(
                            1.dp,
                            if (okHoldHintText != null) TimeboColors.Terracotta else TimeboColors.Border,
                            RoundedCornerShape(999.dp),
                        )
                        .padding(horizontal = 16.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = if (okHoldHintText != null) Icons.Default.PlayArrow else Icons.Default.Visibility,
                        contentDescription = null,
                        tint = TimeboColors.Terracotta,
                        modifier = Modifier.size(14.dp),
                    )
                    Text(
                        text = label,
                        color = TimeboColors.Ivory,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        // Brief 6-second launch whisper bottom-right showing D-pad remote shortcuts
        AnimatedVisibility(
            visible = showLaunchWhisper && !drawerOpen && !timelineOpen,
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
                    text = if (isCzech) {
                        "OK Nastavení · Držet OK Akce · ◀▶ Plán dne · ▲▼ Minimal"
                    } else {
                        "OK Settings · Hold OK Action · ◀▶ Day Plan · ▲▼ Minimal"
                    },
                    color = TimeboColors.Secondary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        // Scrim for Day Timeline overlay or Settings Drawer
        AnimatedVisibility(
            visible = drawerOpen || timelineOpen,
            enter = fadeIn(tween(180)),
            exit = fadeOut(tween(180)),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.62f))
                    .clickable {
                        drawerOpen = false
                        timelineOpen = false
                    },
            )
        }

        // Full Day Timeline Overlay (Left/Right remote shortcut)
        AnimatedVisibility(
            visible = timelineOpen,
            enter = slideInHorizontally(tween(220)) { -it } + fadeIn(tween(180)),
            exit = slideOutHorizontally(tween(180)) { -it } + fadeOut(tween(150)),
            modifier = Modifier.align(Alignment.CenterStart),
        ) {
            TvDayTimelineOverlay(
                baseUrl = state.activeUrl,
                snapshot = state.tvSnapshot,
                isCzech = isCzech,
                focusRequester = timelineFocusRequester,
                onClose = { timelineOpen = false },
            )
        }

        // Scrollable Hidden-until-needed D-Pad Remote Settings Drawer (right sheet 360dp wide)
        AnimatedVisibility(
            visible = drawerOpen,
            enter = slideInHorizontally(tween(220)) { it } + fadeIn(tween(180)),
            exit = slideOutHorizontally(tween(180)) { it } + fadeOut(tween(150)),
            modifier = Modifier.align(Alignment.CenterEnd),
        ) {
            TvRemoteDrawer(
                isCzech = isCzech,
                currentBlock = state.tvSnapshot?.currentBlock,
                nextBlock = state.tvSnapshot?.nextBlock,
                secondsDisplayMode = state.config.secondsDisplayMode,
                tvViewMode = state.config.tvViewMode,
                chimeMode = state.config.chimeMode,
                dimMode = state.config.dimMode,
                keepScreenOn = state.config.keepScreenOn,
                oledShiftEnabled = state.config.oledShiftEnabled,
                activeUrl = state.activeUrl,
                connectionKind = state.activeConnectionKind,
                isRefreshing = state.isTvRefreshing,
                availableUpdate = state.availableUpdate,
                updateDownloadProgress = state.updateDownloadProgress,
                firstItemFocusRequester = drawerFirstItemFocusRequester,
                onCompleteTodoist = { blockId ->
                    onPerformTvAction("complete_todoist", blockId)
                    drawerOpen = false
                },
                onPlayMedia = { target ->
                    onPlayMedia(target)
                    drawerOpen = false
                },
                onStartNextEarly = { blockId ->
                    onPerformTvAction("start_early", blockId)
                    drawerOpen = false
                },
                onDelayBlock = { blockId ->
                    onPerformTvAction("delay", blockId)
                    drawerOpen = false
                },
                onCycleSecondsMode = { onChangeSecondsDisplayMode(state.config.secondsDisplayMode.next()) },
                onToggleViewMode = { onChangeTvViewMode(state.config.tvViewMode.toggle()) },
                onOpenDayTimeline = {
                    drawerOpen = false
                    timelineOpen = true
                },
                onCycleChimeMode = { onChangeChimeMode(state.config.chimeMode.next()) },
                onCycleDimMode = { onChangeDimMode(state.config.dimMode.next()) },
                onToggleKeepScreenOn = { onToggleKeepScreenOn(!state.config.keepScreenOn) },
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
    dimMode: DimMode = DimMode.AUTO,
    secondsDisplayMode: SecondsDisplayMode = SecondsDisplayMode.FINAL_MINUTE,
    chimeMode: ChimeMode = ChimeMode.TRANSITIONS_AND_WARNING,
    viewMode: TvViewMode = TvViewMode.STANDARD,
    availableUpdate: AppUpdateInfo? = null,
    enableAudioCues: Boolean = false,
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

    val interpolated = remember(snapshot, fetchedAtMonotonicMs, nowMonotonicMs, isOffline, wallTime) {
        snapshot?.let {
            val wallOverride = if (isOffline || fetchedAtMonotonicMs == 0L) wallTime.toSecondOfDay() else null
            TvCountdownInterpolator.interpolate(
                snapshot = it,
                fetchedAtMonotonicMs = fetchedAtMonotonicMs,
                nowMonotonicMs = nowMonotonicMs,
                wallSecOfDayOverride = wallOverride,
            )
        }
    }

    // Effective dim state (Auto evening dim 20:00-07:00, manual On, or Off)
    val isEffectivelyDimmed = dimMode.isDimmedAt(wallTime.hour)
    val isCzech = snapshot?.isCzech ?: true

    // When a block completes locally or a next block starts locally, immediately refresh from server
    var lastTriggeredSnapshotTime by remember { mutableLongStateOf(-1L) }
    LaunchedEffect(interpolated?.shouldTriggerImmediateRefresh, fetchedAtMonotonicMs) {
        if (interpolated?.shouldTriggerImmediateRefresh == true && lastTriggeredSnapshotTime != fetchedAtMonotonicMs) {
            lastTriggeredSnapshotTime = fetchedAtMonotonicMs
            onRequestImmediateRefresh()
        }
    }

    // Visual & optional harmonic audio transition cues on block changes & 3-min warning
    var hasInitializedBlockTracking by remember { mutableStateOf(false) }
    var lastObservedBlockId by remember { mutableStateOf<String?>(null) }
    var warnedBlockId by remember { mutableStateOf<String?>(null) }
    var activeTransitionBanner by remember { mutableStateOf<TransitionCueBanner?>(null) }

    LaunchedEffect(interpolated?.currentBlock?.id, snapshot != null) {
        if (snapshot == null) return@LaunchedEffect
        val current = interpolated?.currentBlock
        val currentId = current?.id

        if (!hasInitializedBlockTracking) {
            hasInitializedBlockTracking = true
            lastObservedBlockId = currentId
            return@LaunchedEffect
        }

        if (currentId != lastObservedBlockId) {
            val previousId = lastObservedBlockId
            lastObservedBlockId = currentId

            if (current != null) {
                val accent = parseBlockColor(current.color, TimeboColors.Terracotta)
                val eyebrow = when {
                    current.isBreakOrMeal && isCzech -> "ČAS NA PAUZU / JÍDLO"
                    current.isBreakOrMeal -> "BREAK / MEAL TIME"
                    isCzech -> "ZAČÍNÁ NOVÝ BLOK"
                    else -> "STARTING NOW"
                }
                activeTransitionBanner = TransitionCueBanner(
                    eyebrow = eyebrow,
                    headline = "${current.label} · ${current.startTime}–${current.endTime}",
                    accent = accent,
                    durationMs = 8_500L,
                )
                if (enableAudioCues && chimeMode != ChimeMode.OFF) {
                    val scale = if (isEffectivelyDimmed) 0.72 else 1.0
                    TvChimePlayer.playBlockStart(current.isBreakOrMeal, volumeScale = scale)
                }
            } else if (previousId != null) {
                activeTransitionBanner = TransitionCueBanner(
                    eyebrow = if (isCzech) "BLOK DOKONČEN" else "BLOCK COMPLETE",
                    headline = if (isCzech) "Volný čas — odpočiň si" else "Free time — take a breather",
                    accent = TimeboColors.Teal,
                    durationMs = 8_000L,
                )
                if (enableAudioCues && chimeMode != ChimeMode.OFF) {
                    val scale = if (isEffectivelyDimmed) 0.72 else 1.0
                    TvChimePlayer.playBlockEnd(volumeScale = scale)
                }
            }
        }
    }

    // 3-minute heads-up chime + quiet visual cue
    LaunchedEffect(interpolated?.currentBlock?.id, interpolated?.remainingSec) {
        val current = interpolated?.currentBlock ?: return@LaunchedEffect
        val rem = interpolated.remainingSec
        if (rem in 175..180 && interpolated.totalSec > 240 && warnedBlockId != current.id) {
            warnedBlockId = current.id
            if (enableAudioCues && chimeMode == ChimeMode.TRANSITIONS_AND_WARNING) {
                val scale = if (isEffectivelyDimmed) 0.72 else 1.0
                TvChimePlayer.playThreeMinuteWarning(volumeScale = scale)
            }
            if (activeTransitionBanner == null) {
                activeTransitionBanner = TransitionCueBanner(
                    eyebrow = if (isCzech) "BLÍŽÍ SE KONEC" else "WRAPPING UP",
                    headline = if (isCzech) "Zbývají 3 minuty · ${current.label}" else "3 minutes left · ${current.label}",
                    accent = TimeboColors.Terracotta,
                    durationMs = 6_000L,
                )
            }
        }
    }

    // Auto-dismiss transition cue banner after its duration
    LaunchedEffect(activeTransitionBanner) {
        val cue = activeTransitionBanner ?: return@LaunchedEffect
        delay(cue.durationMs)
        if (activeTransitionBanner == cue) {
            activeTransitionBanner = null
        }
    }

    val canvasColor by animateColorAsState(
        targetValue = if (isEffectivelyDimmed) TimeboColors.AmbientDimCanvas else TimeboColors.Obsidian,
        animationSpec = tween(600),
        label = "tvCanvasColor",
    )
    val contentAlpha by animateFloatAsState(
        targetValue = if (isEffectivelyDimmed) 0.62f else 1.0f,
        animationSpec = tween(600),
        label = "tvContentAlpha",
    )

    val activeRawColor = parseBlockColor(interpolated?.currentBlock?.color, TimeboColors.Terracotta)
    val ambientWashAlpha = when {
        viewMode == TvViewMode.MINIMAL && isEffectivelyDimmed -> 0.03f
        viewMode == TvViewMode.MINIMAL -> 0.07f
        isEffectivelyDimmed -> 0.04f
        else -> 0.12f
    }

    val isStale = lastSuccessfulSyncMs > 0L && (nowMonotonicMs - lastSuccessfulSyncMs) > STALE_THRESHOLD_MS
    val statusDotColor = when {
        isOffline -> TimeboColors.StatusOffline
        isStale -> TimeboColors.StatusStale
        else -> TimeboColors.StatusOk
    }

    val isMinimal = viewMode == TvViewMode.MINIMAL

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(canvasColor),
    ) {
        // Subtle radial ambient wash behind hero when a block is active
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
                        ),
                    ),
            )
        }

        // Calm full-frame subtle glow border during visual block transition cues
        AnimatedVisibility(
            visible = activeTransitionBanner != null,
            enter = fadeIn(tween(450)),
            exit = fadeOut(tween(900)),
            modifier = Modifier.fillMaxSize(),
        ) {
            val cueColor = activeTransitionBanner?.accent ?: TimeboColors.Terracotta
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .border(3.dp, cueColor.copy(alpha = if (isEffectivelyDimmed) 0.35f else 0.65f))
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                cueColor.copy(alpha = if (isEffectivelyDimmed) 0.08f else 0.16f),
                                Color.Transparent,
                                Color.Transparent,
                            ),
                        ),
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
                isMinimal = isMinimal,
                todayBirthdays = snapshot?.birthdays?.today.orEmpty(),
                availableUpdate = availableUpdate,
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
                            concurrentBlocks = snapshot?.concurrentBlocks.orEmpty(),
                            interpolated = interpolated,
                            secondsDisplayMode = secondsDisplayMode,
                            isMinimal = isMinimal,
                            isCzech = isCzech,
                        )
                    }

                    else -> {
                        TvFreeTimeHero(
                            baseUrl = baseUrl,
                            wallTime = wallTime,
                            nextBlock = interpolated.nextBlock,
                            nextStartsInSec = interpolated.nextStartsInSec,
                            todayMedia = snapshot?.todayMedia.orEmpty(),
                            birthdays = snapshot?.birthdays ?: TvBirthdays(),
                            secondsDisplayMode = secondsDisplayMode,
                            isMinimal = isMinimal,
                            isCzech = isCzech,
                        )
                    }
                }
            }

            // Zone 3: Bottom Horizon Dock (~104dp) — hidden in Calm Minimal mode
            if (!isMinimal) {
                TvBottomHorizonDock(
                    nextBlock = interpolated?.nextBlock,
                    nextConcurrent = snapshot?.nextConcurrent.orEmpty(),
                    upcomingAfterNext = interpolated?.upcomingAfterNext.orEmpty(),
                    quote = snapshot?.quote.orEmpty(),
                    isCzech = isCzech,
                )
            }
        }

        // Calm top-center transition banner (works even when TV is muted)
        AnimatedVisibility(
            visible = activeTransitionBanner != null,
            enter = fadeIn(tween(320)) + slideInVertically(tween(320)) { -it },
            exit = fadeOut(tween(550)) + slideOutVertically(tween(450)) { -it },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 24.dp),
        ) {
            activeTransitionBanner?.let { cue ->
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(TimeboColors.Card.copy(alpha = 0.96f))
                        .border(1.5.dp, cue.accent.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 22.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(9.dp)
                            .background(cue.accent, CircleShape),
                    )
                    Text(
                        text = cue.eyebrow,
                        color = readableAccentOnDark(cue.accent),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.4.sp,
                    )
                    Text(
                        text = cue.headline,
                        color = TimeboColors.Ivory,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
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
    isMinimal: Boolean,
    todayBirthdays: List<String>,
    availableUpdate: AppUpdateInfo?,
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
            if (!isMinimal) {
                Text(
                    text = "TIMEBOPRINT",
                    color = TimeboColors.Muted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.7.sp,
                )
            }
            if (statusDotColor != TimeboColors.StatusOk) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .background(statusDotColor, CircleShape),
                )
            }
            if (isOffline) {
                Text(
                    text = "OFFLINE",
                    color = TimeboColors.StatusOffline,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.8.sp,
                )
            } else if (!isMinimal && connectionKind == ConnectionKind.REMOTE) {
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
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Subtle today's birthday pill in top strip
            if (!isMinimal && todayBirthdays.isNotEmpty()) {
                val names = todayBirthdays.take(2).joinToString(", ")
                val suffix = if (todayBirthdays.size > 2) " +${todayBirthdays.size - 2}" else ""
                Row(
                    modifier = Modifier
                        .background(TimeboColors.Card, RoundedCornerShape(999.dp))
                        .border(1.dp, TimeboColors.Ochre.copy(alpha = 0.55f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.Cake,
                        contentDescription = null,
                        tint = TimeboColors.Ochre,
                        modifier = Modifier.size(13.dp),
                    )
                    Text(
                        text = "$names$suffix",
                        color = TimeboColors.Ivory.copy(alpha = 0.9f),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            // Quiet update badge when a newer APK is published on GitHub Releases
            if (availableUpdate != null) {
                Row(
                    modifier = Modifier
                        .background(TimeboColors.Terracotta.copy(alpha = 0.16f), RoundedCornerShape(999.dp))
                        .border(1.dp, TimeboColors.Terracotta.copy(alpha = 0.65f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.SystemUpdate,
                        contentDescription = null,
                        tint = TimeboColors.Terracotta,
                        modifier = Modifier.size(13.dp),
                    )
                    Text(
                        text = if (isCzech) {
                            "Aktualizace v${availableUpdate.versionName} · OK"
                        } else {
                            "Update v${availableUpdate.versionName} · OK"
                        },
                        color = TimeboColors.Ivory,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
            }

            if (!isMinimal) {
                Text(
                    text = dateLabel,
                    color = TimeboColors.Secondary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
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
    concurrentBlocks: List<TvNowBlock> = emptyList(),
    interpolated: InterpolatedTvState,
    secondsDisplayMode: SecondsDisplayMode,
    isMinimal: Boolean,
    isCzech: Boolean,
) {
    val rawAccent = parseBlockColor(block.color, TimeboColors.Terracotta)
    val legibleAccent = readableAccentOnDark(rawAccent)
    val coverUrl = remember(baseUrl, block.coverUrl) {
        TimeboApiClient.resolveMediaUrl(baseUrl, block.coverUrl)
    }

    val countdownText = TvCountdownInterpolator.formatDisplayCountdown(
        totalSec = interpolated.remainingSec,
        mode = secondsDisplayMode,
    )
    val isCompactNumeric = countdownText.length >= 7
    val isFinalThreeMinutes = interpolated.remainingSec in 1..180

    val timerColor by animateColorAsState(
        targetValue = if (isFinalThreeMinutes) TimeboColors.Terracotta else TimeboColors.Ivory,
        animationSpec = tween(600),
        label = "timerUrgencyColor",
    )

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

    if (isMinimal) {
        // Ultra-serene centered layout: current block, calm minutes left, precision progress bar
        Column(
            modifier = Modifier
                .fillMaxWidth(0.78f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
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
                    text = "${block.startTime} – ${block.endTime}",
                    color = legibleAccent,
                    style = TextStyle(
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = 1.4.sp,
                        fontFeatureSettings = "tnum",
                    ),
                )
            }

            Text(
                text = block.label,
                color = TimeboColors.Ivory,
                fontSize = 44.sp,
                lineHeight = 50.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = (-0.8).sp,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )

            Text(
                text = countdownText,
                color = timerColor,
                style = TextStyle(
                    fontSize = if (isCompactNumeric) 104.sp else 128.sp,
                    lineHeight = if (isCompactNumeric) 108.sp else 132.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-3.0).sp,
                    fontFeatureSettings = "tnum",
                ),
                maxLines = 1,
                softWrap = false,
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth(0.82f)
                    .height(8.dp)
                    .clip(RoundedCornerShape(4.dp))
                    .background(TimeboColors.Ivory.copy(alpha = 0.12f)),
            ) {
                val fillFraction = animatedProgress.coerceAtLeast(0.008f)
                Row(
                    modifier = Modifier
                        .fillMaxWidth(fillFraction)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(4.dp))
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
        }
        return
    }

    // Standard 3-zone editorial hero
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
                if (block.tentative && !block.completed) {
                    Text(
                        text = if (isCzech) "◐ MOŽNÁ NEDOKONČÍM" else "◐ TENTATIVE",
                        color = TimeboColors.Ochre,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .background(TimeboColors.Ochre.copy(alpha = 0.14f), RoundedCornerShape(6.dp))
                            .border(1.dp, TimeboColors.Ochre.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                    )
                }
                if (block.completed) {
                    Text(
                        text = if (isCzech) "✓ HOTOVO" else "✓ DONE",
                        color = TimeboColors.StatusOk,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .background(TimeboColors.StatusOk.copy(alpha = 0.14f), RoundedCornerShape(6.dp))
                            .border(1.dp, TimeboColors.StatusOk.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                    )
                }
            }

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

            if (concurrentBlocks.isNotEmpty()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    concurrentBlocks.take(2).forEach { other ->
                        val otherColor = parseBlockColor(other.color, TimeboColors.Ochre)
                        Row(
                            modifier = Modifier
                                .background(TimeboColors.Card, RoundedCornerShape(999.dp))
                                .border(1.dp, TimeboColors.Border, RoundedCornerShape(999.dp))
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .background(otherColor, CircleShape),
                            )
                            Text(
                                text = (if (isCzech) "Zároveň: " else "Also now: ") +
                                    "${other.label} (${other.startTime}–${other.endTime})",
                                color = TimeboColors.Ivory.copy(alpha = 0.88f),
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }

            Text(
                text = countdownText,
                color = timerColor,
                style = TextStyle(
                    fontSize = if (isCompactNumeric) 94.sp else 118.sp,
                    lineHeight = if (isCompactNumeric) 98.sp else 120.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-3.0).sp,
                    fontFeatureSettings = "tnum",
                ),
                maxLines = 1,
                softWrap = false,
            )

            Spacer(modifier = Modifier.height(4.dp))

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
                    verticalAlignment = Alignment.CenterVertically,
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
                        text = "$pct% · $durationLabel",
                        color = TimeboColors.Secondary,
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
    baseUrl: String,
    wallTime: LocalTime,
    nextBlock: TvNextBlock?,
    nextStartsInSec: Int?,
    todayMedia: List<TvMediaItem>,
    birthdays: TvBirthdays,
    secondsDisplayMode: SecondsDisplayMode,
    isMinimal: Boolean,
    isCzech: Boolean,
) {
    val hhmm = remember(wallTime) { "%02d:%02d".format(wallTime.hour, wallTime.minute) }
    val showClockSeconds = secondsDisplayMode == SecondsDisplayMode.ALWAYS
    val ss = remember(wallTime) { ":%02d".format(wallTime.second) }
    val hasCountdownToNext = nextBlock != null && nextStartsInSec != null
    val countdownToNextText = if (hasCountdownToNext) {
        TvCountdownInterpolator.formatDisplayCountdown(
            totalSec = nextStartsInSec!!,
            mode = secondsDisplayMode,
        )
    } else {
        ""
    }
    val isCompactCountdown = countdownToNextText.length >= 7

    val resolvedMedia = remember(baseUrl, todayMedia) {
        todayMedia.take(5).mapNotNull { item ->
            val url = TimeboApiClient.resolveMediaUrl(baseUrl, item.coverUrl) ?: return@mapNotNull null
            item to url
        }
    }

    val hasBirthdays = birthdays.today.isNotEmpty() || birthdays.tomorrow.isNotEmpty()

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

        if (hasCountdownToNext) {
            Text(
                text = countdownToNextText,
                color = TimeboColors.Ivory,
                style = TextStyle(
                    fontSize = when {
                        isMinimal && isCompactCountdown -> 110.sp
                        isMinimal -> 132.sp
                        isCompactCountdown -> 96.sp
                        else -> 118.sp
                    },
                    lineHeight = when {
                        isMinimal && isCompactCountdown -> 114.sp
                        isMinimal -> 136.sp
                        isCompactCountdown -> 100.sp
                        else -> 122.sp
                    },
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-3.2).sp,
                    fontFeatureSettings = "tnum",
                ),
                maxLines = 1,
                softWrap = false,
            )
        } else {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = hhmm,
                    color = TimeboColors.Ivory,
                    style = TextStyle(
                        fontSize = if (isMinimal) 136.sp else 118.sp,
                        lineHeight = if (isMinimal) 140.sp else 122.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-3.5).sp,
                        fontFeatureSettings = "tnum",
                    ),
                )
                if (showClockSeconds) {
                    Text(
                        text = ss,
                        color = TimeboColors.Muted,
                        style = TextStyle(
                            fontSize = 40.sp,
                            fontWeight = FontWeight.Medium,
                            fontFeatureSettings = "tnum",
                        ),
                        modifier = Modifier.padding(bottom = 18.dp),
                    )
                }
            }
        }

        // In Minimal mode (where the bottom dock is hidden), keep a quiet next-block line;
        // in Standard mode, the bottom-left DALŠÍ card already displays it without duplication.
        if (nextBlock != null && isMinimal) {
            val nextColor = parseBlockColor(nextBlock.color, TimeboColors.Ochre)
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
                    text = "$prefix · ${nextBlock.startTime} ${nextBlock.label}",
                    color = TimeboColors.Ivory.copy(alpha = 0.92f),
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        } else if (nextBlock == null) {
            Text(
                text = if (isCzech) "Dnešní plán hotov" else "All done for today",
                color = TimeboColors.Secondary,
                fontSize = 20.sp,
                fontWeight = FontWeight.Medium,
            )
        }

        // Quiet Free-Time glance: Today's planned book/TV/movie posters + Today/Tomorrow birthdays
        if (!isMinimal && (resolvedMedia.isNotEmpty() || hasBirthdays)) {
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                if (resolvedMedia.isNotEmpty()) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        resolvedMedia.forEach { (item, url) ->
                            Box(
                                modifier = Modifier
                                    .size(width = 48.dp, height = 72.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(TimeboColors.Card)
                                    .border(1.dp, TimeboColors.Border, RoundedCornerShape(6.dp)),
                            ) {
                                AsyncImage(
                                    model = url,
                                    contentDescription = item.title,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize(),
                                )
                            }
                        }
                    }
                }

                if (hasBirthdays) {
                    Column(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(TimeboColors.Card.copy(alpha = 0.85f))
                            .border(1.dp, TimeboColors.Border, RoundedCornerShape(10.dp))
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (birthdays.today.isNotEmpty()) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Cake,
                                    contentDescription = null,
                                    tint = TimeboColors.Ochre,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text(
                                    text = (if (isCzech) "Dnes: " else "Today: ") +
                                        birthdays.today.joinToString(", "),
                                    color = TimeboColors.Ivory,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (birthdays.tomorrow.isNotEmpty()) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Cake,
                                    contentDescription = null,
                                    tint = TimeboColors.Terracotta,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text(
                                    text = (if (isCzech) "Zítra: " else "Tomorrow: ") +
                                        birthdays.tomorrow.joinToString(", "),
                                    color = TimeboColors.Secondary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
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
    nextConcurrent: List<TvNextBlock> = emptyList(),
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
        // Left (weight 1.15f): Quiet Up-Next Card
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
                val nextEyebrow = when {
                    nextConcurrent.isNotEmpty() && isCzech -> "DALŠÍ · ZÁROVEŇ"
                    nextConcurrent.isNotEmpty() -> "UP NEXT · TOGETHER"
                    isCzech -> "DALŠÍ"
                    else -> "UP NEXT"
                }
                val combinedTitle = if (nextConcurrent.isNotEmpty()) {
                    "${nextBlock.label} + ${nextConcurrent.joinToString(" + ") { it.label }}"
                } else {
                    nextBlock.label
                }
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
                        Text(
                            text = nextEyebrow,
                            color = if (nextConcurrent.isNotEmpty()) TimeboColors.Ochre else TimeboColors.Secondary,
                            style = TextStyle(
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 1.2.sp,
                            ),
                        )

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            Text(
                                text = combinedTitle,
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

        // Right (weight 1f): Subtle upcoming timeline strip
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

/**
 * Full-day read-only D-pad scrollable timeline overlay (opened via Left/Right on the TV remote).
 */
@Composable
private fun TvDayTimelineOverlay(
    baseUrl: String,
    snapshot: TvNowResponse?,
    isCzech: Boolean,
    focusRequester: FocusRequester,
    onClose: () -> Unit,
) {
    // Build full list from server's `allBlocks`, or fall back cleanly if connected to an older server
    val timelineBlocks = remember(snapshot) {
        val raw = snapshot?.allBlocks.orEmpty()
        if (raw.isNotEmpty()) {
            raw
        } else {
            buildList {
                snapshot?.currentBlock?.let { cur ->
                    add(
                        TvTimelineBlock(
                            id = cur.id,
                            label = cur.label,
                            startMin = cur.startMin,
                            endMin = cur.endMin,
                            startTime = cur.startTime,
                            endTime = cur.endTime,
                            durationMin = cur.durationMin,
                            color = cur.color,
                            source = cur.source,
                            coverUrl = cur.coverUrl,
                            completed = cur.completed,
                            isBreakOrMeal = cur.isBreakOrMeal,
                            status = "current",
                        ),
                    )
                }
                snapshot?.upcomingBlocks.orEmpty().forEach { up ->
                    add(
                        TvTimelineBlock(
                            id = up.id,
                            label = up.label,
                            startMin = up.startMin,
                            endMin = up.endMin,
                            startTime = up.startTime,
                            endTime = up.endTime,
                            durationMin = up.durationMin,
                            color = up.color,
                            source = up.source,
                            coverUrl = up.coverUrl,
                            completed = up.completed,
                            isBreakOrMeal = up.isBreakOrMeal,
                            status = "upcoming",
                        ),
                    )
                }
            }
        }
    }

    val currentIndex = remember(timelineBlocks) {
        timelineBlocks.indexOfFirst { it.status == "current" }
            .takeIf { it >= 0 }
            ?: timelineBlocks.indexOfFirst { it.status == "upcoming" }.coerceAtLeast(0)
    }

    val listState = rememberLazyListState()
    LaunchedEffect(timelineBlocks.size, currentIndex) {
        if (timelineBlocks.isNotEmpty()) {
            listState.scrollToItem((currentIndex - 1).coerceAtLeast(0))
        }
    }

    Column(
        modifier = Modifier
            .width(460.dp)
            .fillMaxHeight()
            .background(TimeboColors.Card)
            .border(1.dp, TimeboColors.Border)
            .padding(horizontal = 24.dp, vertical = 26.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.ViewAgenda,
                    contentDescription = null,
                    tint = TimeboColors.Terracotta,
                    modifier = Modifier.size(20.dp),
                )
                Text(
                    text = if (isCzech) "Dnešní plán" else "Today's Schedule",
                    color = TimeboColors.Ivory,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            Text(
                text = if (isCzech) "◀▶ / Zpět" else "◀▶ / Back",
                color = TimeboColors.Muted,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
            )
        }

        if (timelineBlocks.isEmpty()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .focusRequester(focusRequester)
                    .focusable(),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (isCzech) "Na dnešek nejsou žádné bloky" else "No blocks scheduled today",
                    color = TimeboColors.Muted,
                    fontSize = 15.sp,
                )
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 12.dp),
            ) {
                itemsIndexed(timelineBlocks, key = { idx, item -> "${item.id}-$idx" }) { idx, block ->
                    val isCurrent = block.status == "current"
                    val isPast = block.status == "past" || block.completed
                    val blockColor = parseBlockColor(block.color, TimeboColors.Terracotta)
                    val coverUrl = remember(baseUrl, block.coverUrl) {
                        TimeboApiClient.resolveMediaUrl(baseUrl, block.coverUrl)
                    }
                    var rowFocused by remember { mutableStateOf(false) }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .then(if (idx == currentIndex) Modifier.focusRequester(focusRequester) else Modifier)
                            .clip(RoundedCornerShape(10.dp))
                            .background(
                                when {
                                    rowFocused -> TimeboColors.SurfaceElevated
                                    isCurrent -> blockColor.copy(alpha = 0.16f)
                                    else -> TimeboColors.Obsidian.copy(alpha = 0.55f)
                                },
                            )
                            .border(
                                width = if (rowFocused || isCurrent) 1.5.dp else 1.dp,
                                color = when {
                                    rowFocused -> TimeboColors.Terracotta
                                    isCurrent -> blockColor.copy(alpha = 0.85f)
                                    else -> TimeboColors.Border
                                },
                                shape = RoundedCornerShape(10.dp),
                            )
                            .onFocusChanged { rowFocused = it.isFocused }
                            .focusable()
                            .clickable(onClick = onClose)
                            .alpha(if (isPast && !isCurrent) 0.55f else 1f)
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .width(4.dp)
                                .height(34.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(blockColor),
                        )

                        Column(
                            modifier = Modifier.width(52.dp),
                            verticalArrangement = Arrangement.spacedBy(1.dp),
                        ) {
                            Text(
                                text = block.startTime,
                                color = if (isCurrent) TimeboColors.Ivory else TimeboColors.Secondary,
                                style = TextStyle(
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                            Text(
                                text = block.endTime,
                                color = TimeboColors.Muted,
                                style = TextStyle(
                                    fontSize = 11.sp,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                        }

                        if (coverUrl != null) {
                            AsyncImage(
                                model = coverUrl,
                                contentDescription = block.label,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .size(width = 24.dp, height = 36.dp)
                                    .clip(RoundedCornerShape(4.dp)),
                            )
                        }

                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = block.label,
                                color = TimeboColors.Ivory,
                                fontSize = 14.sp,
                                fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Medium,
                                textDecoration = if (block.completed) TextDecoration.LineThrough else TextDecoration.None,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = TvCountdownInterpolator.formatDurationMin(block.durationMin),
                                color = TimeboColors.Muted,
                                style = TextStyle(
                                    fontSize = 11.sp,
                                    fontFeatureSettings = "tnum",
                                ),
                            )
                        }

                        when {
                            isCurrent -> {
                                Text(
                                    text = if (isCzech) "TEĎ" else "NOW",
                                    color = Color.White,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier
                                        .background(blockColor, RoundedCornerShape(999.dp))
                                        .padding(horizontal = 8.dp, vertical = 3.dp),
                                )
                            }

                            isPast -> {
                                Icon(
                                    imageVector = Icons.Default.Check,
                                    contentDescription = null,
                                    tint = TimeboColors.StatusOk,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvRemoteDrawer(
    isCzech: Boolean,
    currentBlock: TvNowBlock?,
    nextBlock: TvNextBlock?,
    secondsDisplayMode: SecondsDisplayMode,
    tvViewMode: TvViewMode,
    chimeMode: ChimeMode,
    dimMode: DimMode,
    keepScreenOn: Boolean,
    oledShiftEnabled: Boolean,
    activeUrl: String,
    connectionKind: ConnectionKind,
    isRefreshing: Boolean,
    availableUpdate: AppUpdateInfo?,
    updateDownloadProgress: Int?,
    firstItemFocusRequester: FocusRequester,
    onCompleteTodoist: (String) -> Unit,
    onPlayMedia: (TvPlaybackTarget) -> Unit,
    onStartNextEarly: (String) -> Unit,
    onDelayBlock: (String) -> Unit,
    onCycleSecondsMode: () -> Unit,
    onToggleViewMode: () -> Unit,
    onOpenDayTimeline: () -> Unit,
    onCycleChimeMode: () -> Unit,
    onCycleDimMode: () -> Unit,
    onToggleKeepScreenOn: () -> Unit,
    onToggleOledShift: () -> Unit,
    onRefreshNow: () -> Unit,
    onOpenServerConnection: () -> Unit,
    onCheckOrDownloadUpdate: () -> Unit,
) {
    val scrollState = rememberScrollState()
    val hasPendingUpdate = availableUpdate != null || updateDownloadProgress != null

    val secondsBadge = when (secondsDisplayMode) {
        SecondsDisplayMode.OFF -> if (isCzech) "VYP" else "OFF"
        SecondsDisplayMode.FINAL_MINUTE -> if (isCzech) "POSL. MIN" else "LAST MIN"
        SecondsDisplayMode.ALWAYS -> if (isCzech) "VŽDY" else "ALWAYS"
    }
    val secondsSubtitle = when (secondsDisplayMode) {
        SecondsDisplayMode.OFF -> if (isCzech) "Jen klidné minuty, žádné tikání" else "Calm minutes only, no ticking"
        SecondsDisplayMode.FINAL_MINUTE -> if (isCzech) "Sekundy jen v poslední minutě" else "Seconds only in the final 60s"
        SecondsDisplayMode.ALWAYS -> if (isCzech) "Přesné MM:SS a hodiny s :SS" else "Exact MM:SS & clock with :SS"
    }

    val viewBadge = when (tvViewMode) {
        TvViewMode.STANDARD -> if (isCzech) "STAND." else "STD"
        TvViewMode.MINIMAL -> if (isCzech) "MINIMAL" else "MINIMAL"
    }

    val chimeBadge = when (chimeMode) {
        ChimeMode.OFF -> if (isCzech) "Vypnuto" else "Off"
        ChimeMode.TRANSITIONS -> if (isCzech) "Přechody" else "Changes"
        ChimeMode.TRANSITIONS_AND_WARNING -> if (isCzech) "Přechody + 3m" else "Changes + 3m"
    }
    val chimeSubtitle = when (chimeMode) {
        ChimeMode.OFF -> if (isCzech) "Bez zvuku — jen vizuální upozornění" else "Silent — visual cues only"
        ChimeMode.TRANSITIONS -> if (isCzech) "Jemný zvon při začátku a konci bloku" else "Soft bell on block start & end"
        ChimeMode.TRANSITIONS_AND_WARNING -> if (isCzech) "Zvon při změně bloku + 3 min před koncem" else "Bell on block change + 3-min warning"
    }

    val dimBadge = when (dimMode) {
        DimMode.AUTO -> "20–07"
        DimMode.ON -> if (isCzech) "ZAP" else "ON"
        DimMode.OFF -> if (isCzech) "VYP" else "OFF"
    }
    val dimSubtitle = when (dimMode) {
        DimMode.AUTO -> if (isCzech) "Automaticky ztlumí večer (20:00–07:00)" else "Auto-dims in the evening (20:00–07:00)"
        DimMode.ON -> if (isCzech) "Trvale ztlumený noční režim" else "Always dimmed low-glare studio mode"
        DimMode.OFF -> if (isCzech) "Plný jas po celý den" else "Full brightness all day"
    }

    val updateTitle = when {
        updateDownloadProgress != null -> if (isCzech) "Stahování $updateDownloadProgress%" else "Downloading $updateDownloadProgress%"
        availableUpdate != null -> if (isCzech) "Aktualizovat na v${availableUpdate.versionName}" else "Install Update v${availableUpdate.versionName}"
        else -> if (isCzech) "Zkontrolovat aktualizace" else "Check for Updates"
    }
    val updateSubtitle = if (isCzech) {
        "Aktuální verze v${BuildConfig.VERSION_NAME}"
    } else {
        "Current version v${BuildConfig.VERSION_NAME}"
    }

    Column(
        modifier = Modifier
            .width(360.dp)
            .fillMaxHeight()
            .background(TimeboColors.Card)
            .border(1.dp, TimeboColors.Border)
            .verticalScroll(scrollState)
            .padding(horizontal = 20.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                TimeboBrandMark(size = 20.dp)
                Text(
                    text = if (isCzech) "Nastavení TV" else "TV Display Settings",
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

        Spacer(modifier = Modifier.height(2.dp))

        // Always keep Updates pinned at the very top so checking -> installing happens in-place without focus jumping
        TvDrawerActionRow(
            icon = Icons.Default.SystemUpdate,
            title = updateTitle,
            subtitle = updateSubtitle,
            badge = if (hasPendingUpdate) (if (isCzech) "NOVÁ" else "NEW") else null,
            badgeActive = hasPendingUpdate,
            modifier = Modifier.focusRequester(firstItemFocusRequester),
            onClick = onCheckOrDownloadUpdate,
        )

        // Contextual Quick Actions for active / upcoming blocks (syncs live to PC, Phone & Todoist)
        val playableCurrent = currentBlock?.takeIf {
            !it.jellyfinItemId.isNullOrBlank() || !it.externalUrl.isNullOrBlank() || !it.playUrl.isNullOrBlank()
        }
        val playableNext = nextBlock?.takeIf {
            !it.jellyfinItemId.isNullOrBlank() || !it.externalUrl.isNullOrBlank() || !it.playUrl.isNullOrBlank()
        }
        if (playableCurrent != null) {
            TvDrawerActionRow(
                icon = Icons.Default.PlayArrow,
                title = if (isCzech) "Přehrát: ${playableCurrent.label}" else "Play: ${playableCurrent.label}",
                subtitle = if (isCzech) "Spustí ve Wholphin / On Air a zarovná blok na teď" else "Plays in Wholphin / On Air & aligns block to now",
                badge = "▶",
                badgeActive = true,
                onClick = {
                    onPlayMedia(
                        TvPlaybackTarget(
                            blockId = playableCurrent.id,
                            label = playableCurrent.label,
                            itemId = playableCurrent.jellyfinItemId,
                            serverId = playableCurrent.jellyfinServerId,
                            userId = playableCurrent.jellyfinUserId,
                            positionMs = playableCurrent.playbackPositionMs,
                            isExternal = playableCurrent.isExternal,
                            externalUrl = playableCurrent.externalUrl,
                            playUrl = playableCurrent.playUrl,
                        ),
                    )
                },
            )
        } else if (playableNext != null) {
            TvDrawerActionRow(
                icon = Icons.Default.PlayArrow,
                title = if (isCzech) "Přehrát: ${playableNext.label}" else "Play: ${playableNext.label}",
                subtitle = if (isCzech) "Spustí ve Wholphin / On Air a posune blok na teď" else "Plays in Wholphin / On Air & starts block now",
                badge = "▶",
                badgeActive = true,
                onClick = {
                    onPlayMedia(
                        TvPlaybackTarget(
                            blockId = playableNext.id,
                            label = playableNext.label,
                            itemId = playableNext.jellyfinItemId,
                            serverId = playableNext.jellyfinServerId,
                            userId = playableNext.jellyfinUserId,
                            positionMs = playableNext.playbackPositionMs,
                            isExternal = playableNext.isExternal,
                            externalUrl = playableNext.externalUrl,
                            playUrl = playableNext.playUrl,
                        ),
                    )
                },
            )
        }

        if (currentBlock != null && currentBlock.source == "todoist" && !currentBlock.completed) {
            TvDrawerActionRow(
                icon = Icons.Default.CheckCircle,
                title = if (isCzech) "Dokončit úkol v Todoistu" else "Complete in Todoist",
                subtitle = currentBlock.label,
                badge = "✓",
                badgeActive = true,
                onClick = { onCompleteTodoist(currentBlock.id) },
            )
        }

        if (nextBlock != null) {
            TvDrawerActionRow(
                icon = Icons.Default.PlayArrow,
                title = if (isCzech) "Začít další blok teď" else "Start next block now",
                subtitle = "${nextBlock.label} (${nextBlock.startTime})",
                badge = if (isCzech) "TEĎ" else "NOW",
                badgeActive = false,
                onClick = { onStartNextEarly(nextBlock.id) },
            )
        }

        val delayTargetId = currentBlock?.id ?: nextBlock?.id
        val delayTargetLabel = currentBlock?.label ?: nextBlock?.label
        if (delayTargetId != null && delayTargetLabel != null) {
            TvDrawerActionRow(
                icon = Icons.Default.Schedule,
                title = if (isCzech) "Posunout blok o +15 min" else "Delay block by +15 min",
                subtitle = delayTargetLabel,
                badge = "+15m",
                badgeActive = false,
                onClick = { onDelayBlock(delayTargetId) },
            )
        }

        TvDrawerActionRow(
            icon = Icons.Default.Timer,
            title = if (isCzech) "Zobrazení sekund" else "Countdown Seconds",
            subtitle = secondsSubtitle,
            badge = secondsBadge,
            badgeActive = secondsDisplayMode != SecondsDisplayMode.OFF,
            onClick = onCycleSecondsMode,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Visibility,
            title = if (isCzech) "Režim zobrazení" else "View Mode",
            subtitle = if (isCzech) "Standardní nebo klidný minimální (▲▼)" else "Standard or Calm Minimal (▲▼)",
            badge = viewBadge,
            badgeActive = tvViewMode == TvViewMode.MINIMAL,
            onClick = onToggleViewMode,
        )

        TvDrawerActionRow(
            icon = Icons.Default.ViewAgenda,
            title = if (isCzech) "Dnešní plán" else "Day Timeline",
            subtitle = if (isCzech) "Zobrazit všechny dnešní bloky (◀▶)" else "Peek at all blocks for today (◀▶)",
            onClick = onOpenDayTimeline,
        )

        TvDrawerActionRow(
            icon = if (chimeMode == ChimeMode.OFF) Icons.Default.NotificationsOff else Icons.Default.Notifications,
            title = if (isCzech) "Zvukové signály" else "Audio Chimes",
            subtitle = chimeSubtitle,
            badge = chimeBadge,
            badgeActive = chimeMode != ChimeMode.OFF,
            onClick = {
                val next = chimeMode.next()
                onCycleChimeMode()
                when (next) {
                    ChimeMode.TRANSITIONS -> TvChimePlayer.playBlockStart(false)
                    ChimeMode.TRANSITIONS_AND_WARNING -> TvChimePlayer.playThreeMinuteWarning()
                    ChimeMode.OFF -> Unit
                }
            },
        )

        TvDrawerActionRow(
            icon = Icons.Default.BrightnessLow,
            title = if (isCzech) "Večerní ztlumení" else "Evening Dim",
            subtitle = dimSubtitle,
            badge = dimBadge,
            badgeActive = dimMode != DimMode.OFF,
            onClick = onCycleDimMode,
        )

        TvDrawerActionRow(
            icon = Icons.Default.ScreenLockPortrait,
            title = if (isCzech) "Nevypínat obrazovku" else "Keep Screen On",
            subtitle = if (isCzech) "Blokuje spořič a Ambient Mode" else "Blocks Ambient Mode & screensavers",
            badge = if (keepScreenOn) (if (isCzech) "ZAP" else "ON") else (if (isCzech) "VYP" else "OFF"),
            badgeActive = keepScreenOn,
            onClick = onToggleKeepScreenOn,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Tune,
            title = if (isCzech) "Posun OLED pixelů" else "OLED Pixel Shift",
            subtitle = if (isCzech) "Jemný posun ±4dp každé 2 min" else "Gentle ±4dp drift every 2 min",
            badge = if (oledShiftEnabled) (if (isCzech) "ZAP" else "ON") else (if (isCzech) "VYP" else "OFF"),
            badgeActive = oledShiftEnabled,
            onClick = onToggleOledShift,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Refresh,
            title = when {
                isRefreshing && isCzech -> "Obnovuji…"
                isRefreshing -> "Refreshing…"
                isCzech -> "Obnovit plán"
                else -> "Refresh Now"
            },
            subtitle = if (isCzech) "Načíst aktuální rozvrh ze serveru" else "Fetch latest schedule immediately",
            onClick = onRefreshNow,
        )

        TvDrawerActionRow(
            icon = Icons.Default.Lan,
            title = if (isCzech) "Připojení k serveru" else "Server Connection",
            subtitle = if (isCzech) "LAN vyhledávání a Tailscale URL" else "LAN discovery & Tailscale URLs",
            onClick = onOpenServerConnection,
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
            .heightIn(min = 50.dp)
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
            .padding(horizontal = 13.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (focused) TimeboColors.Terracotta else TimeboColors.Secondary,
            modifier = Modifier.size(19.dp),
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
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .background(
                        if (badgeActive) TimeboColors.Terracotta else TimeboColors.SurfaceElevated,
                        RoundedCornerShape(999.dp),
                    )
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            )
        }
    }
}

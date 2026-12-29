package dev.timeboprint.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

@Serializable
data class HealthResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("app") val app: String? = null,
    @SerialName("version") val version: String? = null,
)

@Serializable
data class TvNowBlock(
    @SerialName("id") val id: String = "",
    @SerialName("label") val label: String = "",
    @SerialName("startMin") val startMin: Double = 0.0,
    @SerialName("endMin") val endMin: Double = 0.0,
    @SerialName("startTime") val startTime: String = "",
    @SerialName("endTime") val endTime: String = "",
    @SerialName("durationMin") val durationMin: Double = 0.0,
    @SerialName("color") val color: String = "#e05a47",
    @SerialName("source") val source: String = "manual",
    @SerialName("sourceId") val sourceId: String? = null,
    @SerialName("projectName") val projectName: String? = null,
    @SerialName("calendarName") val calendarName: String? = null,
    @SerialName("coverUrl") val coverUrl: String? = null,
    @SerialName("priority") val priority: Int? = null,
    @SerialName("completed") val completed: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("elapsedSec") val elapsedSec: Int = 0,
    @SerialName("remainingSec") val remainingSec: Int = 0,
    @SerialName("totalSec") val totalSec: Int = 0,
    @SerialName("progress") val progress: Double = 0.0,
)

@Serializable
data class TvNextBlock(
    @SerialName("id") val id: String = "",
    @SerialName("label") val label: String = "",
    @SerialName("startMin") val startMin: Double = 0.0,
    @SerialName("endMin") val endMin: Double = 0.0,
    @SerialName("startTime") val startTime: String = "",
    @SerialName("endTime") val endTime: String = "",
    @SerialName("durationMin") val durationMin: Double = 0.0,
    @SerialName("color") val color: String = "#e5a037",
    @SerialName("source") val source: String = "manual",
    @SerialName("sourceId") val sourceId: String? = null,
    @SerialName("projectName") val projectName: String? = null,
    @SerialName("calendarName") val calendarName: String? = null,
    @SerialName("coverUrl") val coverUrl: String? = null,
    @SerialName("priority") val priority: Int? = null,
    @SerialName("completed") val completed: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("startsInSec") val startsInSec: Int = 0,
)

@Serializable
data class TvTimelineBlock(
    @SerialName("id") val id: String = "",
    @SerialName("label") val label: String = "",
    @SerialName("startMin") val startMin: Double = 0.0,
    @SerialName("endMin") val endMin: Double = 0.0,
    @SerialName("startTime") val startTime: String = "",
    @SerialName("endTime") val endTime: String = "",
    @SerialName("durationMin") val durationMin: Double = 0.0,
    @SerialName("color") val color: String = "#e05a47",
    @SerialName("source") val source: String = "manual",
    @SerialName("sourceId") val sourceId: String? = null,
    @SerialName("projectName") val projectName: String? = null,
    @SerialName("calendarName") val calendarName: String? = null,
    @SerialName("coverUrl") val coverUrl: String? = null,
    @SerialName("priority") val priority: Int? = null,
    @SerialName("completed") val completed: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("status") val status: String = "upcoming",
)

@Serializable
data class TvMediaItem(
    @SerialName("id") val id: String = "",
    @SerialName("kind") val kind: String = "tv",
    @SerialName("title") val title: String = "",
    @SerialName("coverUrl") val coverUrl: String = "",
)

@Serializable
data class TvBirthdays(
    @SerialName("today") val today: List<String> = emptyList(),
    @SerialName("tomorrow") val tomorrow: List<String> = emptyList(),
)

@Serializable
data class TvNowResponse(
    @SerialName("date") val date: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("quote") val quote: String = "",
    @SerialName("language") val language: String = "cs",
    @SerialName("serverTimeIso") val serverTimeIso: String = "",
    @SerialName("nowSecOfDay") val nowSecOfDay: Int = 0,
    @SerialName("nowMin") val nowMin: Int = 0,
    @SerialName("currentBlock") val currentBlock: TvNowBlock? = null,
    @SerialName("nextBlock") val nextBlock: TvNextBlock? = null,
    @SerialName("upcomingBlocks") val upcomingBlocks: List<TvNextBlock> = emptyList(),
    @SerialName("allBlocks") val allBlocks: List<TvTimelineBlock> = emptyList(),
    @SerialName("todayMedia") val todayMedia: List<TvMediaItem> = emptyList(),
    @SerialName("birthdays") val birthdays: TvBirthdays = TvBirthdays(),
    @SerialName("elapsedSec") val elapsedSec: Int = 0,
    @SerialName("remainingSec") val remainingSec: Int = 0,
    @SerialName("totalSec") val totalSec: Int = 0,
    @SerialName("progress") val progress: Double = 0.0,
    @SerialName("startsInSec") val startsInSec: Int? = null,
) {
    val isCzech: Boolean
        get() = !language.equals("en", ignoreCase = true)
}

@Serializable
data class NetworkInfoResponse(
    @SerialName("port") val port: Int = 5173,
    @SerialName("hostname") val hostname: String = "",
    @SerialName("lanAccessEnabled") val lanAccessEnabled: Boolean = true,
    @SerialName("lanIps") val lanIps: List<String> = emptyList(),
    @SerialName("lanUrls") val lanUrls: List<String> = emptyList(),
    @SerialName("tailscaleIp") val tailscaleIp: String? = null,
    @SerialName("tailscaleUrl") val tailscaleUrl: String? = null,
    @SerialName("discoveryPort") val discoveryPort: Int = ServerDiscovery.DISCOVERY_PORT,
)

data class InterpolatedTvState(
    val snapshot: TvNowResponse,
    val currentBlock: TvNowBlock?,
    val nextBlock: TvNextBlock?,
    val upcomingAfterNext: List<TvNextBlock>,
    val elapsedSec: Int,
    val remainingSec: Int,
    val totalSec: Int,
    val progress: Float,
    val nextStartsInSec: Int?,
    val shouldTriggerImmediateRefresh: Boolean,
)

/**
 * Pure 1-second local countdown & progress interpolator between 15-second `/api/tv/now` polls.
 */
object TvCountdownInterpolator {
    fun interpolate(
        snapshot: TvNowResponse,
        fetchedAtMonotonicMs: Long,
        nowMonotonicMs: Long,
    ): InterpolatedTvState {
        val deltaSec = ((nowMonotonicMs - fetchedAtMonotonicMs) / 1000L).toInt().coerceAtLeast(0)
        val block = snapshot.currentBlock
        val next = snapshot.nextBlock ?: snapshot.upcomingBlocks.firstOrNull()

        val upcomingAfterNext = if (next != null) {
            snapshot.upcomingBlocks.filterNot { it.id == next.id && it.startMin == next.startMin }
        } else {
            snapshot.upcomingBlocks
        }

        val baseNextStartsIn = snapshot.startsInSec ?: next?.startsInSec
        val nextStartsInSec = baseNextStartsIn?.let { (it - deltaSec).coerceAtLeast(0) }

        if (block != null) {
            val baseTotal = maxOf(
                block.totalSec,
                snapshot.totalSec,
                ((block.endMin - block.startMin) * 60.0).roundToInt(),
                1,
            )
            val baseRemaining = if (block.totalSec > 0) block.remainingSec else snapshot.remainingSec
            val baseElapsed = if (block.totalSec > 0) block.elapsedSec else snapshot.elapsedSec

            val remaining = (baseRemaining - deltaSec).coerceAtLeast(0)
            val elapsed = (baseElapsed + deltaSec).coerceIn(0, baseTotal)
            val progress = (elapsed.toFloat() / baseTotal.toFloat()).coerceIn(0f, 1f)
            val finishedLocally = baseRemaining > 0 && remaining == 0

            return InterpolatedTvState(
                snapshot = snapshot,
                currentBlock = block,
                nextBlock = next,
                upcomingAfterNext = upcomingAfterNext,
                elapsedSec = elapsed,
                remainingSec = remaining,
                totalSec = baseTotal,
                progress = progress,
                nextStartsInSec = nextStartsInSec,
                shouldTriggerImmediateRefresh = finishedLocally,
            )
        }

        val nextStartingLocally = baseNextStartsIn != null && baseNextStartsIn > 0 && nextStartsInSec == 0
        return InterpolatedTvState(
            snapshot = snapshot,
            currentBlock = null,
            nextBlock = next,
            upcomingAfterNext = upcomingAfterNext,
            elapsedSec = 0,
            remainingSec = 0,
            totalSec = 0,
            progress = 0f,
            nextStartsInSec = nextStartsInSec,
            shouldTriggerImmediateRefresh = nextStartingLocally,
        )
    }

    /**
     * Formats countdown seconds as `MM:SS` (< 1 hour) or `H:MM:SS` (>= 1 hour).
     */
    fun formatCountdown(totalSec: Int): String {
        val clamped = totalSec.coerceAtLeast(0)
        val hours = clamped / 3600
        val minutes = (clamped % 3600) / 60
        val seconds = clamped % 60
        return if (hours > 0) {
            "%d:%02d:%02d".format(hours, minutes, seconds)
        } else {
            "%02d:%02d".format(minutes, seconds)
        }
    }

    /**
     * Formats the active block countdown respecting [SecondsDisplayMode]:
     * - [SecondsDisplayMode.ALWAYS]: exact `MM:SS` / `H:MM:SS`
     * - [SecondsDisplayMode.FINAL_MINUTE]: calm rounded-up minutes (`42 min` / `1h 15m`), switching to `00:SS` in final 60s
     * - [SecondsDisplayMode.OFF]: calm minutes only (`42 min` / `1h 15m` / `< 1 min`)
     */
    fun formatDisplayCountdown(
        totalSec: Int,
        mode: SecondsDisplayMode,
    ): String {
        val clamped = totalSec.coerceAtLeast(0)
        return when (mode) {
            SecondsDisplayMode.ALWAYS -> formatCountdown(clamped)
            SecondsDisplayMode.FINAL_MINUTE -> {
                if (clamped <= 60) {
                    formatCountdown(clamped)
                } else {
                    formatCalmMinutes(clamped)
                }
            }
            SecondsDisplayMode.OFF -> {
                when {
                    clamped == 0 -> "0 min"
                    clamped < 60 -> "< 1 min"
                    else -> formatCalmMinutes(clamped)
                }
            }
        }
    }

    private fun formatCalmMinutes(totalSec: Int): String {
        val totalMin = ceil(totalSec / 60.0).toInt().coerceAtLeast(1)
        val hours = totalMin / 60
        val mins = totalMin % 60
        return when {
            hours > 0 && mins > 0 -> "${hours}h ${mins}m"
            hours > 0 -> "${hours}h"
            else -> "$totalMin min"
        }
    }

    /**
     * Formats a block's duration cleanly (supporting 7.5-min half-quarter blocks as `7.5 min`).
     */
    fun formatDurationMin(durationMin: Double): String {
        val safe = durationMin.coerceAtLeast(0.0)
        val rounded = safe.roundToInt()
        val isWhole = kotlin.math.abs(safe - rounded.toDouble()) < 0.05
        return if (isWhole) {
            "$rounded min"
        } else {
            val formatted = "%.1f".format(java.util.Locale.US, safe).trimEnd('0').trimEnd('.')
            "$formatted min"
        }
    }

    /**
     * Formats relative "starts in" copy localized for Czech (`cs`) or English (`en`).
     */
    fun formatStartsIn(startsInSec: Int, isCzech: Boolean): String {
        val clamped = startsInSec.coerceAtLeast(0)
        if (clamped < 60) {
            return if (isCzech) "za < 1 min" else "in < 1 min"
        }
        val totalMin = ceil(clamped / 60.0).toInt()
        val hours = floor(totalMin / 60.0).toInt()
        val mins = totalMin % 60
        return when {
            hours > 0 && mins > 0 ->
                if (isCzech) "za $hours h $mins min" else "in ${hours}h ${mins}m"
            hours > 0 ->
                if (isCzech) "za $hours h" else "in ${hours}h"
            else ->
                if (isCzech) "za $totalMin min" else "in $totalMin min"
        }
    }
}

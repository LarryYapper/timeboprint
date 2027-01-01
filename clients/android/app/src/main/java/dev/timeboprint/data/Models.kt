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
    @SerialName("tentative") val tentative: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("playUrl") val playUrl: String? = null,
    @SerialName("jellyfinItemId") val jellyfinItemId: String? = null,
    @SerialName("jellyfinServerId") val jellyfinServerId: String? = null,
    @SerialName("jellyfinUserId") val jellyfinUserId: String? = null,
    @SerialName("playbackPositionMs") val playbackPositionMs: Long = 0L,
    @SerialName("isExternal") val isExternal: Boolean = false,
    @SerialName("externalUrl") val externalUrl: String? = null,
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
    @SerialName("tentative") val tentative: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("playUrl") val playUrl: String? = null,
    @SerialName("jellyfinItemId") val jellyfinItemId: String? = null,
    @SerialName("jellyfinServerId") val jellyfinServerId: String? = null,
    @SerialName("jellyfinUserId") val jellyfinUserId: String? = null,
    @SerialName("playbackPositionMs") val playbackPositionMs: Long = 0L,
    @SerialName("isExternal") val isExternal: Boolean = false,
    @SerialName("externalUrl") val externalUrl: String? = null,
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
    @SerialName("tentative") val tentative: Boolean = false,
    @SerialName("isBreakOrMeal") val isBreakOrMeal: Boolean = false,
    @SerialName("playUrl") val playUrl: String? = null,
    @SerialName("jellyfinItemId") val jellyfinItemId: String? = null,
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
    @SerialName("concurrentBlocks") val concurrentBlocks: List<TvNowBlock> = emptyList(),
    @SerialName("nextBlock") val nextBlock: TvNextBlock? = null,
    @SerialName("nextConcurrent") val nextConcurrent: List<TvNextBlock> = emptyList(),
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
 * Pure 1-second local countdown & progress interpolator between `/api/tv/now` syncs.
 * When offline (or between polls after a block boundary), automatically advances through
 * `snapshot.allBlocks` using the local clock so the TV keeps running the full day seamlessly.
 */
object TvCountdownInterpolator {
    private const val SECONDS_PER_DAY = 86_400

    private val SLEEP_REGEX = Regex("\\b(spanek|spat|usnout|sleep|bedtime)\\b", RegexOption.IGNORE_CASE)

    private fun stripDiacritics(input: String): String =
        java.text.Normalizer.normalize(input, java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")

    private fun isSleepTimelineBlock(b: TvTimelineBlock): Boolean {
        val norm = stripDiacritics(b.label)
        return SLEEP_REGEX.containsMatchIn(norm)
    }

    private fun blockPriorityTier(source: String): Int = if (source == "skeleton") 1 else 0

    private fun blockSourceRank(source: String): Int = when (source) {
        "calendar" -> 0
        "todoist" -> 1
        "manual" -> 2
        else -> 3
    }

    private fun formatHHMM(min: Double): String {
        val clamped = min.roundToInt().coerceIn(0, 1440)
        return "%02d:%02d".format(clamped / 60, clamped % 60)
    }

    fun interpolate(
        snapshot: TvNowResponse,
        fetchedAtMonotonicMs: Long,
        nowMonotonicMs: Long,
        wallSecOfDayOverride: Int? = null,
    ): InterpolatedTvState {
        val deltaSec = ((nowMonotonicMs - fetchedAtMonotonicMs) / 1000L).toInt().coerceAtLeast(0)
        val block = snapshot.currentBlock
        val next = snapshot.nextBlock ?: snapshot.upcomingBlocks.firstOrNull()

        val baseNextStartsIn = snapshot.startsInSec ?: next?.startsInSec
        val nextStartsInSec = baseNextStartsIn?.let { (it - deltaSec).coerceAtLeast(0) }

        val finishedLocally = block != null && run {
            val baseRemaining = if (block.totalSec > 0) block.remainingSec else snapshot.remainingSec
            baseRemaining > 0 && (baseRemaining - deltaSec) <= 0
        }
        val nextStartingLocally = block == null && baseNextStartsIn != null && baseNextStartsIn > 0 && nextStartsInSec == 0

        // When offline or after a local block transition (or booted from disk cache),
        // advance cleanly through `snapshot.allBlocks` using the local wall clock!
        val shouldAdvanceFromTimeline = snapshot.allBlocks.isNotEmpty() && (
            finishedLocally ||
                nextStartingLocally ||
                wallSecOfDayOverride != null
            )

        if (shouldAdvanceFromTimeline) {
            val effectiveSecOfDay = (
                wallSecOfDayOverride
                    ?: (snapshot.nowSecOfDay + deltaSec)
                ).coerceIn(0, SECONDS_PER_DAY)

            return computeFromAllBlocks(
                snapshot = snapshot,
                nowSec = effectiveSecOfDay,
                shouldTriggerImmediateRefresh = finishedLocally || nextStartingLocally,
            )
        }

        val upcomingAfterNext = if (next != null) {
            snapshot.upcomingBlocks.filterNot { it.id == next.id && it.startMin == next.startMin }
        } else {
            snapshot.upcomingBlocks
        }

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

    private fun computeFromAllBlocks(
        snapshot: TvNowResponse,
        nowSec: Int,
        shouldTriggerImmediateRefresh: Boolean,
    ): InterpolatedTvState {
        val valid = snapshot.allBlocks.filter { it.endMin > it.startMin }
        val sleepBlocks = valid.filter(::isSleepTimelineBlock)
        val morningSleep = sleepBlocks
            .filter { it.startMin <= 420.0 && it.endMin <= 600.0 }
            .minByOrNull { it.startMin }
        val nightSleep = sleepBlocks
            .filter { it.endMin >= 1440.0 }
            .maxByOrNull { it.endMin }
        val hasOvernightSleep = morningSleep != null || nightSleep != null
        val overnightEndMin = morningSleep?.endMin ?: 360.0
        val overnightEndSec = (overnightEndMin * 60.0).roundToInt()

        val activeCandidates = valid
            .filter {
                val s = (it.startMin * 60.0).roundToInt()
                val e = (it.endMin * 60.0).roundToInt()
                s <= nowSec && nowSec < e
            }
            .sortedWith(
                compareBy<TvTimelineBlock>(
                    { blockPriorityTier(it.source) },
                    { it.endMin },
                    { -it.startMin },
                    { blockSourceRank(it.source) },
                    { it.id },
                ),
            )

        var currentBlock: TvNowBlock? = null
        var inOvernightSleep = false

        if (activeCandidates.isNotEmpty()) {
            val active = activeCandidates.first()
            val startSec = (active.startMin * 60.0).roundToInt()
            val endSec = (active.endMin * 60.0).roundToInt()

            if (hasOvernightSleep && morningSleep != null && active.id == morningSleep.id) {
                inOvernightSleep = true
                val preMidnightSec = nightSleep?.let { ((1440.0 - it.startMin) * 60.0).roundToInt().coerceAtLeast(0) } ?: 0
                val totalSec = (preMidnightSec + overnightEndSec).coerceAtLeast(1)
                val elapsedSec = (preMidnightSec + nowSec).coerceIn(0, totalSec)
                val remainingSec = (overnightEndSec - nowSec).coerceIn(0, totalSec)
                currentBlock = active.toNowBlock(
                    startMin = nightSleep?.startMin ?: 0.0,
                    endMin = overnightEndMin,
                    startTime = nightSleep?.let { formatHHMM(it.startMin) } ?: "00:00",
                    endTime = formatHHMM(overnightEndMin),
                    durationMin = totalSec / 60.0,
                    elapsedSec = elapsedSec,
                    remainingSec = remainingSec,
                    totalSec = totalSec,
                )
            } else if (hasOvernightSleep && nightSleep != null && active.id == nightSleep.id && overnightEndSec > 0) {
                val preMidnightTotal = (SECONDS_PER_DAY - startSec).coerceAtLeast(0)
                val totalSec = (preMidnightTotal + overnightEndSec).coerceAtLeast(1)
                val elapsedSec = (nowSec - startSec).coerceIn(0, totalSec)
                val remainingSec = ((SECONDS_PER_DAY - nowSec) + overnightEndSec).coerceIn(0, totalSec)
                currentBlock = active.toNowBlock(
                    startMin = active.startMin,
                    endMin = overnightEndMin,
                    startTime = active.startTime,
                    endTime = formatHHMM(overnightEndMin),
                    durationMin = totalSec / 60.0,
                    elapsedSec = elapsedSec,
                    remainingSec = remainingSec,
                    totalSec = totalSec,
                )
            } else {
                val totalSec = (endSec - startSec).coerceAtLeast(1)
                val elapsedSec = (nowSec - startSec).coerceIn(0, totalSec)
                val remainingSec = (endSec - nowSec).coerceIn(0, totalSec)
                currentBlock = active.toNowBlock(
                    startMin = active.startMin,
                    endMin = active.endMin,
                    startTime = active.startTime,
                    endTime = active.endTime,
                    durationMin = active.durationMin,
                    elapsedSec = elapsedSec,
                    remainingSec = remainingSec,
                    totalSec = totalSec,
                )
            }
        } else if (hasOvernightSleep && nowSec < overnightEndSec) {
            inOvernightSleep = true
            val tpl = morningSleep ?: nightSleep!!
            val preMidnightSec = nightSleep?.let { ((1440.0 - it.startMin) * 60.0).roundToInt().coerceAtLeast(0) } ?: 0
            val totalSec = (preMidnightSec + overnightEndSec).coerceAtLeast(1)
            val elapsedSec = (preMidnightSec + nowSec).coerceIn(0, totalSec)
            val remainingSec = (overnightEndSec - nowSec).coerceIn(0, totalSec)
            currentBlock = tpl.toNowBlock(
                startMin = nightSleep?.startMin ?: 0.0,
                endMin = overnightEndMin,
                startTime = nightSleep?.let { formatHHMM(it.startMin) } ?: "00:00",
                endTime = formatHHMM(overnightEndMin),
                durationMin = totalSec / 60.0,
                elapsedSec = elapsedSec,
                remainingSec = remainingSec,
                totalSec = totalSec,
            )
        }

        val upcoming = valid
            .filter { b ->
                if (inOvernightSleep && morningSleep != null && b.id == morningSleep.id) return@filter false
                (b.startMin * 60.0).roundToInt() > nowSec
            }
            .sortedWith(
                compareBy<TvTimelineBlock>(
                    { it.startMin },
                    { blockPriorityTier(it.source) },
                    { it.endMin },
                    { blockSourceRank(it.source) },
                    { it.id },
                ),
            )
            .take(5)
            .map { b ->
                val startSec = (b.startMin * 60.0).roundToInt()
                TvNextBlock(
                    id = b.id,
                    label = b.label,
                    startMin = b.startMin,
                    endMin = b.endMin,
                    startTime = b.startTime,
                    endTime = b.endTime,
                    durationMin = b.durationMin,
                    color = b.color,
                    source = b.source,
                    sourceId = b.sourceId,
                    projectName = b.projectName,
                    calendarName = b.calendarName,
                    coverUrl = b.coverUrl,
                    priority = b.priority,
                    completed = b.completed,
                    isBreakOrMeal = b.isBreakOrMeal,
                    startsInSec = (startSec - nowSec).coerceAtLeast(0),
                )
            }

        val next = upcoming.firstOrNull()
        val afterNext = if (next != null) upcoming.drop(1) else emptyList()

        return InterpolatedTvState(
            snapshot = snapshot,
            currentBlock = currentBlock,
            nextBlock = next,
            upcomingAfterNext = afterNext,
            elapsedSec = currentBlock?.elapsedSec ?: 0,
            remainingSec = currentBlock?.remainingSec ?: 0,
            totalSec = currentBlock?.totalSec ?: 0,
            progress = currentBlock?.progress?.toFloat()?.coerceIn(0f, 1f) ?: 0f,
            nextStartsInSec = next?.startsInSec,
            shouldTriggerImmediateRefresh = shouldTriggerImmediateRefresh,
        )
    }

    private fun TvTimelineBlock.toNowBlock(
        startMin: Double,
        endMin: Double,
        startTime: String,
        endTime: String,
        durationMin: Double,
        elapsedSec: Int,
        remainingSec: Int,
        totalSec: Int,
    ): TvNowBlock = TvNowBlock(
        id = id,
        label = label,
        startMin = startMin,
        endMin = endMin,
        startTime = startTime,
        endTime = endTime,
        durationMin = durationMin,
        color = color,
        source = source,
        sourceId = sourceId,
        projectName = projectName,
        calendarName = calendarName,
        coverUrl = coverUrl,
        priority = priority,
        completed = completed,
        isBreakOrMeal = isBreakOrMeal,
        elapsedSec = elapsedSec,
        remainingSec = remainingSec,
        totalSec = totalSec,
        progress = (elapsedSec.toDouble() / totalSec.toDouble()).coerceIn(0.0, 1.0),
    )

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

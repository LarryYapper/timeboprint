package dev.timeboprint

import dev.timeboprint.data.DimMode
import dev.timeboprint.data.SecondsDisplayMode
import dev.timeboprint.data.TvCountdownInterpolator
import dev.timeboprint.data.TvNextBlock
import dev.timeboprint.data.TvNowBlock
import dev.timeboprint.data.TvNowResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TvCountdownInterpolationTest {
    private fun sampleActiveResponse(remainingSec: Int = 600, elapsedSec: Int = 1200, totalSec: Int = 1800): TvNowResponse {
        val next = TvNextBlock(
            id = "next-1",
            label = "Oběd",
            startMin = 720.0,
            endMin = 765.0,
            startTime = "12:00",
            endTime = "12:45",
            durationMin = 45.0,
            color = "#e5a037",
            startsInSec = 900,
        )
        val after = TvNextBlock(
            id = "next-2",
            label = "Standup",
            startMin = 780.0,
            endMin = 810.0,
            startTime = "13:00",
            endTime = "13:30",
            durationMin = 30.0,
            color = "#1e8485",
            startsInSec = 4500,
        )
        return TvNowResponse(
            date = "2026-12-29",
            language = "cs",
            currentBlock = TvNowBlock(
                id = "curr-1",
                label = "Focus Sprint",
                startMin = 660.0,
                endMin = 690.0,
                startTime = "11:00",
                endTime = "11:30",
                durationMin = 30.0,
                color = "#e05a47",
                elapsedSec = elapsedSec,
                remainingSec = remainingSec,
                totalSec = totalSec,
                progress = elapsedSec.toDouble() / totalSec.toDouble(),
            ),
            nextBlock = next,
            upcomingBlocks = listOf(next, after),
            elapsedSec = elapsedSec,
            remainingSec = remainingSec,
            totalSec = totalSec,
            progress = elapsedSec.toDouble() / totalSec.toDouble(),
            startsInSec = 900,
        )
    }

    @Test
    fun interpolatesCountdownAndProgressSmoothlyOverTenSeconds() {
        val snapshot = sampleActiveResponse(remainingSec = 600, elapsedSec = 1200, totalSec = 1800)
        val state = TvCountdownInterpolator.interpolate(
            snapshot = snapshot,
            fetchedAtMonotonicMs = 10_000L,
            nowMonotonicMs = 20_400L, // +10 seconds
        )

        assertEquals(590, state.remainingSec)
        assertEquals(1210, state.elapsedSec)
        assertEquals(1800, state.totalSec)
        assertEquals(1210f / 1800f, state.progress, 0.0001f)
        assertEquals(890, state.nextStartsInSec)
        assertFalse(state.shouldTriggerImmediateRefresh)
        // upcomingAfterNext should exclude nextBlock to avoid UI duplication
        assertEquals(1, state.upcomingAfterNext.size)
        assertEquals("next-2", state.upcomingAfterNext.first().id)
    }

    @Test
    fun clampsAtZeroAndSignalsImmediateRefreshWhenBlockFinishesLocally() {
        val snapshot = sampleActiveResponse(remainingSec = 8, elapsedSec = 1792, totalSec = 1800)
        val state = TvCountdownInterpolator.interpolate(
            snapshot = snapshot,
            fetchedAtMonotonicMs = 1_000L,
            nowMonotonicMs = 12_000L, // +11s > 8s remaining
        )

        assertEquals(0, state.remainingSec)
        assertEquals(1800, state.elapsedSec)
        assertEquals(1.0f, state.progress, 0.0001f)
        assertTrue(state.shouldTriggerImmediateRefresh)
    }

    @Test
    fun freeTimeStateSignalsImmediateRefreshWhenNextBlockStartsLocally() {
        val next = TvNextBlock(
            id = "next-1",
            label = "Standup",
            startMin = 600.0,
            endMin = 630.0,
            startTime = "10:00",
            endTime = "10:30",
            durationMin = 30.0,
            startsInSec = 5,
        )
        val freeTime = TvNowResponse(
            date = "2026-12-29",
            language = "en",
            currentBlock = null,
            nextBlock = next,
            upcomingBlocks = listOf(next),
            startsInSec = 5,
        )

        val beforeStart = TvCountdownInterpolator.interpolate(freeTime, 1_000L, 4_000L)
        assertEquals(2, beforeStart.nextStartsInSec)
        assertFalse(beforeStart.shouldTriggerImmediateRefresh)

        val atStart = TvCountdownInterpolator.interpolate(freeTime, 1_000L, 6_500L)
        assertEquals(0, atStart.nextStartsInSec)
        assertTrue(atStart.shouldTriggerImmediateRefresh)
    }

    @Test
    fun formatsCountdownsDurationsAndLocalizedStartsIn() {
        assertEquals("00:00", TvCountdownInterpolator.formatCountdown(0))
        assertEquals("09:05", TvCountdownInterpolator.formatCountdown(545))
        assertEquals("59:59", TvCountdownInterpolator.formatCountdown(3599))
        assertEquals("1:00:00", TvCountdownInterpolator.formatCountdown(3600))
        assertEquals("2:05:09", TvCountdownInterpolator.formatCountdown(7509))

        assertEquals("90 min", TvCountdownInterpolator.formatDurationMin(90.0))
        assertEquals("7.5 min", TvCountdownInterpolator.formatDurationMin(7.5))

        assertEquals("za < 1 min", TvCountdownInterpolator.formatStartsIn(30, isCzech = true))
        assertEquals("in < 1 min", TvCountdownInterpolator.formatStartsIn(30, isCzech = false))
        assertEquals("za 14 min", TvCountdownInterpolator.formatStartsIn(840, isCzech = true))
        assertEquals("in 14 min", TvCountdownInterpolator.formatStartsIn(840, isCzech = false))
        assertEquals("za 1 h 15 min", TvCountdownInterpolator.formatStartsIn(4500, isCzech = true))
        assertEquals("in 1h 15m", TvCountdownInterpolator.formatStartsIn(4500, isCzech = false))
    }

    @Test
    fun formatsDisplayCountdownAcrossSecondsModesAndEvaluatesAutoEveningDim() {
        // FINAL_MINUTE (default): calm minutes > 60s, switches to seconds in final 60s
        assertEquals("42 min", TvCountdownInterpolator.formatDisplayCountdown(42 * 60, SecondsDisplayMode.FINAL_MINUTE))
        assertEquals("42 min", TvCountdownInterpolator.formatDisplayCountdown(41 * 60 + 15, SecondsDisplayMode.FINAL_MINUTE))
        assertEquals("1h 15m", TvCountdownInterpolator.formatDisplayCountdown(75 * 60, SecondsDisplayMode.FINAL_MINUTE))
        assertEquals("2h", TvCountdownInterpolator.formatDisplayCountdown(120 * 60, SecondsDisplayMode.FINAL_MINUTE))
        assertEquals("01:00", TvCountdownInterpolator.formatDisplayCountdown(60, SecondsDisplayMode.FINAL_MINUTE))
        assertEquals("00:45", TvCountdownInterpolator.formatDisplayCountdown(45, SecondsDisplayMode.FINAL_MINUTE))

        // OFF: never shows seconds
        assertEquals("42 min", TvCountdownInterpolator.formatDisplayCountdown(41 * 60 + 15, SecondsDisplayMode.OFF))
        assertEquals("< 1 min", TvCountdownInterpolator.formatDisplayCountdown(45, SecondsDisplayMode.OFF))
        assertEquals("0 min", TvCountdownInterpolator.formatDisplayCountdown(0, SecondsDisplayMode.OFF))

        // ALWAYS: full ticking MM:SS / H:MM:SS
        assertEquals("41:15", TvCountdownInterpolator.formatDisplayCountdown(41 * 60 + 15, SecondsDisplayMode.ALWAYS))
        assertEquals("1:15:00", TvCountdownInterpolator.formatDisplayCountdown(75 * 60, SecondsDisplayMode.ALWAYS))

        // Auto evening dim: 20:00..06:59
        assertTrue(DimMode.AUTO.isDimmedAt(20))
        assertTrue(DimMode.AUTO.isDimmedAt(23))
        assertTrue(DimMode.AUTO.isDimmedAt(0))
        assertTrue(DimMode.AUTO.isDimmedAt(6))
        assertFalse(DimMode.AUTO.isDimmedAt(7))
        assertFalse(DimMode.AUTO.isDimmedAt(14))
        assertFalse(DimMode.AUTO.isDimmedAt(19))
        assertTrue(DimMode.ON.isDimmedAt(12))
        assertFalse(DimMode.OFF.isDimmedAt(22))
    }
}

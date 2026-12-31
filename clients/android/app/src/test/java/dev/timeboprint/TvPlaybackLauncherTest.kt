package dev.timeboprint

import dev.timeboprint.ui.tv.TvPlaybackLauncher
import org.junit.Assert.assertEquals
import org.junit.Test

class TvPlaybackLauncherTest {
    @Test
    fun buildsVerifiedWholphinUriWithServerUserAndPositionThreshold() {
        assertEquals(
            "wholphin://play?itemId=ep-123&serverId=srv-1&userId=usr-9",
            TvPlaybackLauncher.buildWholphinUri(
                itemId = "ep-123",
                serverId = "srv-1",
                userId = "usr-9",
                positionMs = 1500L, // <= 2000ms omitted
            ),
        )

        assertEquals(
            "wholphin://play?itemId=ep-123&serverId=srv-1&userId=usr-9&position=120000",
            TvPlaybackLauncher.buildWholphinUri(
                itemId = "ep-123",
                serverId = "srv-1",
                userId = "usr-9",
                positionMs = 120_000L,
            ),
        )

        assertEquals(
            "wholphin://play?itemId=mov-55",
            TvPlaybackLauncher.buildWholphinUri(itemId = "mov-55"),
        )
    }

    @Test
    fun buildsOnAirDeepLinkUriAndUsesVerifiedWholphinAction() {
        assertEquals("com.github.damontecres.wholphin.PLAYBACK", TvPlaybackLauncher.WHOLPHIN_ACTION_PLAYBACK)
        assertEquals("onair://play?itemId=ep-777", TvPlaybackLauncher.buildOnAirUri("ep-777"))
    }
}

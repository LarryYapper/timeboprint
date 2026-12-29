package dev.timeboprint

import dev.timeboprint.data.HealthResponse
import dev.timeboprint.data.TimeboApiClient
import dev.timeboprint.data.TvNowResponse
import dev.timeboprint.data.UpdateChecker
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsSerializationTest {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    @Test
    fun decodesActiveTvNowResponseWithHalfQuarterDurationAndCover() {
        val raw = """
            {
              "date": "2026-12-29",
              "title": "Dnešní plán",
              "quote": "Focus on one block at a time.",
              "language": "cs",
              "serverTimeIso": "2026-12-29T10:30:00.000Z",
              "nowSecOfDay": 37800,
              "nowMin": 630,
              "currentBlock": {
                "id": "blk-1",
                "label": "Deep Work — Android TV",
                "startMin": 600,
                "endMin": 667.5,
                "startTime": "10:00",
                "endTime": "11:07",
                "durationMin": 67.5,
                "color": "#e05a47",
                "source": "todoist",
                "sourceId": "td-99",
                "projectName": "TimeboPrint",
                "coverUrl": "/api/books/cover/abc.jpg",
                "priority": 1,
                "elapsedSec": 1800,
                "remainingSec": 2250,
                "totalSec": 4050,
                "progress": 0.4444
              },
              "nextBlock": {
                "id": "blk-2",
                "label": "Oběd",
                "startMin": 720,
                "endMin": 765,
                "startTime": "12:00",
                "endTime": "12:45",
                "durationMin": 45,
                "color": "#e5a037",
                "source": "skeleton",
                "startsInSec": 5400
              },
              "upcomingBlocks": [
                {
                  "id": "blk-2",
                  "label": "Oběd",
                  "startMin": 720,
                  "endMin": 765,
                  "startTime": "12:00",
                  "endTime": "12:45",
                  "durationMin": 45,
                  "color": "#e5a037",
                  "source": "skeleton",
                  "startsInSec": 5400
                },
                {
                  "id": "blk-3",
                  "label": "Review PR",
                  "startMin": 780,
                  "endMin": 840,
                  "startTime": "13:00",
                  "endTime": "14:00",
                  "durationMin": 60,
                  "color": "#1e8485",
                  "source": "manual",
                  "startsInSec": 9000
                }
              ],
              "elapsedSec": 1800,
              "remainingSec": 2250,
              "totalSec": 4050,
              "progress": 0.4444,
              "startsInSec": 5400,
              "futureUnknownField": true
            }
        """.trimIndent()

        val parsed = json.decodeFromString(TvNowResponse.serializer(), raw)
        assertEquals("2026-12-29", parsed.date)
        assertTrue(parsed.isCzech)
        assertNotNull(parsed.currentBlock)
        assertEquals("Deep Work — Android TV", parsed.currentBlock!!.label)
        assertEquals(67.5, parsed.currentBlock!!.durationMin, 0.001)
        assertEquals("/api/books/cover/abc.jpg", parsed.currentBlock!!.coverUrl)
        assertEquals(2250, parsed.currentBlock!!.remainingSec)
        assertNotNull(parsed.nextBlock)
        assertEquals("Oběd", parsed.nextBlock!!.label)
        assertEquals(2, parsed.upcomingBlocks.size)
        assertEquals(5400, parsed.startsInSec)

        val resolvedCover = TimeboApiClient.resolveMediaUrl("http://192.168.1.50:5173/", parsed.currentBlock!!.coverUrl)
        assertEquals("http://192.168.1.50:5173/api/books/cover/abc.jpg", resolvedCover)
    }

    @Test
    fun decodesFreeTimeEnglishResponse() {
        val raw = """
            {
              "date": "2026-12-29",
              "title": "Today",
              "quote": "",
              "language": "en",
              "serverTimeIso": "2026-12-29T16:00:00.000Z",
              "nowSecOfDay": 57600,
              "nowMin": 960,
              "currentBlock": null,
              "nextBlock": null,
              "upcomingBlocks": [],
              "elapsedSec": 0,
              "remainingSec": 0,
              "totalSec": 0,
              "progress": 0,
              "startsInSec": null
            }
        """.trimIndent()

        val parsed = json.decodeFromString(TvNowResponse.serializer(), raw)
        assertFalse(parsed.isCzech)
        assertNull(parsed.currentBlock)
        assertNull(parsed.nextBlock)
        assertNull(parsed.startsInSec)
        assertTrue(parsed.allBlocks.isEmpty())
        assertTrue(parsed.todayMedia.isEmpty())
        assertTrue(parsed.birthdays.today.isEmpty())
    }

    @Test
    fun decodesEnrichedTvTimelineMediaAndBirthdays() {
        val raw = """
            {
              "date": "2026-12-29",
              "language": "cs",
              "allBlocks": [
                {
                  "id": "b1",
                  "label": "Oběd",
                  "startMin": 720,
                  "endMin": 765,
                  "startTime": "12:00",
                  "endTime": "12:45",
                  "durationMin": 45,
                  "color": "#eca621",
                  "source": "skeleton",
                  "isBreakOrMeal": true,
                  "status": "current"
                }
              ],
              "todayMedia": [
                { "id": "book:1", "kind": "book", "title": "Ripley", "coverUrl": "/api/books/cover/1.jpg" }
              ],
              "birthdays": {
                "today": ["Eva"],
                "tomorrow": ["Petr"]
              }
            }
        """.trimIndent()

        val parsed = json.decodeFromString(TvNowResponse.serializer(), raw)
        assertEquals(1, parsed.allBlocks.size)
        assertTrue(parsed.allBlocks.first().isBreakOrMeal)
        assertEquals("current", parsed.allBlocks.first().status)
        assertEquals(1, parsed.todayMedia.size)
        assertEquals("book", parsed.todayMedia.first().kind)
        assertEquals(listOf("Eva"), parsed.birthdays.today)
        assertEquals(listOf("Petr"), parsed.birthdays.tomorrow)
    }

    @Test
    fun decodesHealthAndReleaseUpdatePayload() {
        val health = json.decodeFromString(
            HealthResponse.serializer(),
            """{"ok":true,"app":"timeboprint","version":"1.8.0"}""",
        )
        assertTrue(health.ok)
        assertEquals("timeboprint", health.app)
        assertEquals("1.8.0", health.version)

        val releaseJson = """
            {
              "tag_name": "v1.9.0",
              "body": "Android Phone + TV support",
              "html_url": "https://github.com/LarryYapper/timeboprint/releases/tag/v1.9.0",
              "assets": [
                {
                  "name": "TimeboPrint-Setup-x64.exe",
                  "size": 45000000,
                  "browser_download_url": "https://example.com/setup.exe"
                },
                {
                  "name": "TimeboPrint-Android.apk",
                  "size": 12000000,
                  "browser_download_url": "https://example.com/TimeboPrint-Android.apk"
                }
              ]
            }
        """.trimIndent()

        val update = UpdateChecker.parseReleaseUpdate(releaseJson, currentVersion = "1.8.0")
        assertNotNull(update)
        assertEquals("1.9.0", update!!.versionName)
        assertEquals("TimeboPrint-Android.apk", update.assetName)
        assertEquals("https://example.com/TimeboPrint-Android.apk", update.apkDownloadUrl)

        // Same version returns null
        assertNull(UpdateChecker.parseReleaseUpdate(releaseJson, currentVersion = "1.9.0"))
    }
}

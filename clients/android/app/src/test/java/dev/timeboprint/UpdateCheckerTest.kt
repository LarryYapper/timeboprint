package dev.timeboprint

import dev.timeboprint.data.UpdateChecker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class UpdateCheckerTest {
    @Test
    fun isNewerVersion_comparesSemverProperly() {
        assertTrue(UpdateChecker.isNewerVersion("v2.0.3", "2.0.2"))
        assertTrue(UpdateChecker.isNewerVersion("2.1.0", "2.0.9"))
        assertFalse(UpdateChecker.isNewerVersion("v2.0.2", "2.0.2"))
        assertFalse(UpdateChecker.isNewerVersion("v1.9.9", "2.0.0"))
    }

    @Test
    fun parseReleaseUpdate_picksPreferredApkAsset() {
        val json = """
            {
              "tag_name": "v2.0.3",
              "html_url": "https://github.com/LarryYapper/timeboprint/releases/tag/v2.0.3",
              "body": "In-app installer update",
              "assets": [
                {
                  "name": "TimeboPrint-Setup-x64.exe",
                  "size": 50000000,
                  "browser_download_url": "https://example.com/setup.exe"
                },
                {
                  "name": "TimeboPrint-Android.apk",
                  "size": 12345678,
                  "browser_download_url": "https://example.com/TimeboPrint-Android.apk"
                }
              ]
            }
        """.trimIndent()

        val info = UpdateChecker.parseReleaseUpdate(json, "2.0.2")
        assertNotNull(info)
        assertEquals("2.0.3", info!!.versionName)
        assertEquals("TimeboPrint-Android.apk", info.assetName)
        assertEquals("https://example.com/TimeboPrint-Android.apk", info.apkDownloadUrl)

        assertNull(UpdateChecker.parseReleaseUpdate(json, "2.0.3"))
    }

    @Test
    fun isValidApkFile_checksZipMagicBytes() {
        val valid = File.createTempFile("valid", ".apk")
        val invalid = File.createTempFile("invalid", ".apk")
        try {
            valid.writeBytes(byteArrayOf(0x50, 0x4B, 0x03, 0x04, 0x00))
            invalid.writeText("<html>not an apk</html>")
            assertTrue(UpdateChecker.isValidApkFile(valid))
            assertFalse(UpdateChecker.isValidApkFile(invalid))
        } finally {
            valid.delete()
            invalid.delete()
        }
    }
}

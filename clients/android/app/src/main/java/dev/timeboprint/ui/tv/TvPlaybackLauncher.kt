package dev.timeboprint.ui.tv

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.widget.Toast

data class TvPlaybackTarget(
    val blockId: String,
    val label: String,
    val itemId: String? = null,
    val serverId: String? = null,
    val userId: String? = null,
    val positionMs: Long = 0L,
    val isExternal: Boolean = false,
    val externalUrl: String? = null,
    val playUrl: String? = null,
)

/**
 * Verified Android TV media playback handoff matching `on-air-for-jellyfin`:
 * 1. External shows (`isExternal == true`) -> `Intent.ACTION_VIEW` on `externalUrl`
 * 2. Wholphin (`com.github.damontecres.wholphin.PLAYBACK` + `wholphin://play?...` URI & extras, with `ACTION_VIEW` fallback)
 * 3. On Air Android app (`onair://play?itemId=...` targeting `dev.onair`)
 * 4. Jellyfin Web URL fallback (`playUrl`)
 */
object TvPlaybackLauncher {
    const val WHOLPHIN_ACTION_PLAYBACK = "com.github.damontecres.wholphin.PLAYBACK"
    const val ON_AIR_PACKAGE = "dev.onair"

    val WHOLPHIN_PACKAGES = listOf(
        "com.github.damontecres.wholphin",
        "com.github.damontecres.wholphin.debug",
    )

    fun buildWholphinUri(
        itemId: String,
        serverId: String? = null,
        userId: String? = null,
        positionMs: Long = 0L,
    ): String {
        val params = mutableListOf("itemId=$itemId")
        if (!serverId.isNullOrBlank()) params.add("serverId=$serverId")
        if (!userId.isNullOrBlank()) params.add("userId=$userId")
        if (positionMs > 2000L) params.add("position=$positionMs")
        return "wholphin://play?${params.joinToString("&")}"
    }

    fun buildOnAirUri(itemId: String): String = "onair://play?itemId=$itemId"

    private fun isPackageInstalled(pm: PackageManager, pkg: String): Boolean =
        runCatching { pm.getPackageInfo(pkg, 0) }.isSuccess

    fun buildWholphinIntents(
        context: Context,
        itemId: String,
        serverId: String? = null,
        userId: String? = null,
        positionMs: Long = 0L,
    ): List<Intent> {
        val uriStr = buildWholphinUri(itemId, serverId, userId, positionMs)
        val uri = Uri.parse(uriStr)
        val pkg = WHOLPHIN_PACKAGES.firstOrNull { isPackageInstalled(context.packageManager, it) }

        val primary = Intent(WHOLPHIN_ACTION_PLAYBACK, uri).apply {
            if (pkg != null) setPackage(pkg)
            putExtra("itemId", itemId)
            if (!serverId.isNullOrBlank()) putExtra("serverId", serverId)
            if (!userId.isNullOrBlank()) putExtra("userId", userId)
            if (positionMs > 2000L) putExtra("position", positionMs)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val fallback = Intent(Intent.ACTION_VIEW, uri).apply {
            if (pkg != null) setPackage(pkg)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return listOf(primary, fallback)
    }

    fun launch(context: Context, target: TvPlaybackTarget): Boolean {
        // 1. External shows (iVysílání, Netflix, YouTube, etc.) — never send to Wholphin/Jellyfin
        if (target.isExternal) {
            val url = target.externalUrl?.trim().orEmpty()
            if (url.isBlank()) {
                Toast.makeText(context, "No external link configured for ${target.label}.", Toast.LENGTH_SHORT).show()
                return false
            }
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return runCatching { context.startActivity(intent) }.isSuccess
        }

        val itemId = target.itemId?.trim().orEmpty()
        if (itemId.isNotBlank()) {
            // 2. Wholphin verified playback intent (primary PLAYBACK action, then VIEW fallback)
            val wholphinInstalled = WHOLPHIN_PACKAGES.any { isPackageInstalled(context.packageManager, it) }
            if (wholphinInstalled) {
                val intents = buildWholphinIntents(
                    context = context,
                    itemId = itemId,
                    serverId = target.serverId,
                    userId = target.userId,
                    positionMs = target.positionMs,
                )
                for (intent in intents) {
                    if (runCatching { context.startActivity(intent) }.isSuccess) {
                        return true
                    }
                }
            }

            // 3. On Air Android app deep link (`onair://play?itemId=...`)
            if (isPackageInstalled(context.packageManager, ON_AIR_PACKAGE)) {
                val onAirIntent = Intent(Intent.ACTION_VIEW, Uri.parse(buildOnAirUri(itemId))).apply {
                    setPackage(ON_AIR_PACKAGE)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (runCatching { context.startActivity(onAirIntent) }.isSuccess) {
                    return true
                }
            }
        }

        // 4. Fallback: open Jellyfin Web details URL if available
        val fallbackUrl = target.playUrl?.trim().orEmpty()
        if (fallbackUrl.isNotBlank()) {
            val webIntent = Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (runCatching { context.startActivity(webIntent) }.isSuccess) {
                return true
            }
        }

        Toast.makeText(
            context,
            "Install Wholphin or On Air on Android TV to play directly.",
            Toast.LENGTH_SHORT,
        ).show()
        return false
    }
}

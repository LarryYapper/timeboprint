package dev.timeboprint.data

import android.app.PendingIntent
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import dev.timeboprint.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

data class AppUpdateInfo(
    val versionName: String,
    val releaseNotes: String,
    val apkDownloadUrl: String,
    val htmlUrl: String,
    val assetName: String,
    val assetSizeBytes: Long,
)

@Serializable
private data class GitHubReleaseDto(
    @SerialName("tag_name") val tagName: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("body") val body: String = "",
    @SerialName("html_url") val htmlUrl: String = "",
    @SerialName("assets") val assets: List<GitHubReleaseAssetDto> = emptyList(),
)

@Serializable
private data class GitHubReleaseAssetDto(
    @SerialName("name") val name: String = "",
    @SerialName("size") val size: Long = 0L,
    @SerialName("browser_download_url") val browserDownloadUrl: String = "",
)

object UpdateChecker {
    const val RELEASES_API_URL = "https://api.github.com/repos/LarryYapper/timeboprint/releases/latest"
    const val PREFERRED_APK_NAME = "TimeboPrint-Android.apk"
    const val ACTION_INSTALL_STATUS_SUFFIX = ".ACTION_PACKAGE_INSTALL_STATUS"

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    fun installStatusAction(context: Context): String =
        "${context.packageName}$ACTION_INSTALL_STATUS_SUFFIX"

    fun parseSemver(raw: String): List<Int> {
        val clean = raw.trim()
            .removePrefix("v")
            .removePrefix("V")
            .substringBefore('-')
            .substringBefore('+')
        if (clean.isBlank()) return listOf(0, 0, 0)
        val parts = clean.split('.').mapNotNull { it.trim().toIntOrNull() }
        return when {
            parts.isEmpty() -> listOf(0, 0, 0)
            parts.size == 1 -> listOf(parts[0], 0, 0)
            parts.size == 2 -> listOf(parts[0], parts[1], 0)
            else -> parts.take(3)
        }
    }

    fun isNewerVersion(latestTag: String, currentVersion: String): Boolean {
        val latest = parseSemver(latestTag)
        val current = parseSemver(currentVersion)
        for (i in 0 until 3) {
            val l = latest.getOrElse(i) { 0 }
            val c = current.getOrElse(i) { 0 }
            if (l != c) return l > c
        }
        return false
    }

    fun parseReleaseUpdate(jsonBody: String, currentVersion: String): AppUpdateInfo? {
        val release = json.decodeFromString(GitHubReleaseDto.serializer(), jsonBody)
        val versionTag = release.tagName.trim().removePrefix("v").removePrefix("V")
        if (versionTag.isBlank() || !isNewerVersion(release.tagName, currentVersion)) {
            return null
        }
        val apkAsset = release.assets.firstOrNull { it.name.equals(PREFERRED_APK_NAME, ignoreCase = true) }
            ?: release.assets.firstOrNull { it.name.endsWith(".apk", ignoreCase = true) }
            ?: return null

        if (apkAsset.browserDownloadUrl.isBlank()) return null

        return AppUpdateInfo(
            versionName = versionTag,
            releaseNotes = release.body.trim(),
            apkDownloadUrl = apkAsset.browserDownloadUrl,
            htmlUrl = release.htmlUrl,
            assetName = apkAsset.name,
            assetSizeBytes = apkAsset.size,
        )
    }

    fun isValidApkFile(file: File): Boolean {
        if (!file.isFile || file.length() < 4L) return false
        return runCatching {
            FileInputStream(file).use { input ->
                val header = ByteArray(4)
                val read = input.read(header)
                read == 4 && header[0] == 0x50.toByte() && header[1] == 0x4B.toByte()
            }
        }.getOrDefault(false)
    }

    suspend fun checkForUpdate(
        currentVersion: String = BuildConfig.VERSION_NAME,
        endpointUrl: String = RELEASES_API_URL,
    ): Result<AppUpdateInfo?> = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url(endpointUrl)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "TimeboPrint-Android/$currentVersion")
                .get()
                .build()

            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    error("Update check failed (HTTP ${res.code})")
                }
                val body = res.body?.string().orEmpty()
                parseReleaseUpdate(body, currentVersion)
            }
        }
    }

    /**
     * Downloads the release APK directly into the app's private cache directory via OkHttp
     * with live progress reporting — never opens a browser or clutters the Downloads folder.
     */
    suspend fun downloadApk(
        context: Context,
        downloadUrl: String,
        onProgress: (percent: Int) -> Unit,
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val outFile = File(updatesDir, PREFERRED_APK_NAME)
            val tmpFile = File(updatesDir, "$PREFERRED_APK_NAME.part")
            if (tmpFile.exists()) tmpFile.delete()

            val req = Request.Builder()
                .url(downloadUrl)
                .header("User-Agent", "TimeboPrint-Android/${BuildConfig.VERSION_NAME}")
                .header("Accept", "application/octet-stream")
                .get()
                .build()

            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    error("Download failed (HTTP ${res.code})")
                }
                val body = res.body ?: error("Empty download body")
                val totalBytes = body.contentLength()
                var downloaded = 0L
                var lastPct = -1

                body.byteStream().use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buffer = ByteArray(32 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (totalBytes > 0L) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    onProgress(pct)
                                }
                            }
                        }
                        output.flush()
                    }
                }
            }

            if (!isValidApkFile(tmpFile)) {
                tmpFile.delete()
                error("Downloaded file is not a valid APK.")
            }

            if (outFile.exists()) outFile.delete()
            if (!tmpFile.renameTo(outFile)) {
                tmpFile.copyTo(outFile, overwrite = true)
                tmpFile.delete()
            }
            onProgress(100)
            outFile
        }
    }

    /**
     * Stages the APK directly into Android's native PackageInstaller session so the OS
     * presents an in-app "Update TimeboPrint?" confirmation dialog without leaving the app
     * or opening a browser/Downloads folder.
     */
    suspend fun installApkViaPackageInstaller(
        context: Context,
        apkFile: File,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            if (!isValidApkFile(apkFile)) {
                error("Downloaded APK file is invalid or missing.")
            }
            val packageInstaller = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL,
            ).apply {
                setAppPackageName(context.packageName)
                setSize(apkFile.length())
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
            }

            val sessionId = packageInstaller.createSession(params)
            val session = packageInstaller.openSession(sessionId)
            try {
                session.openWrite(PREFERRED_APK_NAME, 0, apkFile.length()).use { out ->
                    FileInputStream(apkFile).use { input ->
                        input.copyTo(out, bufferSize = 64 * 1024)
                    }
                    session.fsync(out)
                }

                val statusIntent = Intent(installStatusAction(context)).apply {
                    setPackage(context.packageName)
                }
                val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                } else {
                    PendingIntent.FLAG_UPDATE_CURRENT
                }
                val pendingIntent = PendingIntent.getBroadcast(
                    context,
                    sessionId,
                    statusIntent,
                    piFlags,
                )
                session.commit(pendingIntent.intentSender)
            } catch (t: Throwable) {
                runCatching { session.abandon() }
                throw t
            } finally {
                runCatching { session.close() }
            }
        }
    }

    fun canRequestPackageInstalls(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun buildUnknownSourcesSettingsIntent(context: Context): Intent {
        return Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}"),
        )
    }

    fun buildInstallApkIntent(context: Context, apkFile: File): Intent {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile,
        )
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            clipData = ClipData.newRawUri("", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }
}

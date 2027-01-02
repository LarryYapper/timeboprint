package dev.timeboprint.ui.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SettingsEthernet
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import dev.timeboprint.BuildConfig
import dev.timeboprint.data.ConnectionKind
import dev.timeboprint.ui.TimeboUiState
import dev.timeboprint.ui.UpdateAvailableBanner
import dev.timeboprint.ui.theme.TimeboColors

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PhoneWebScreen(
    state: TimeboUiState,
    onOpenConnectionSettings: () -> Unit,
    onAttemptFailover: () -> Unit,
    onWebViewOffline: (String?) -> Unit,
    onWebViewOnline: () -> Unit,
    onCheckUpdates: () -> Unit,
    onDownloadUpdate: () -> Unit,
    onDismissUpdate: () -> Unit,
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var swipeRefreshRef by remember { mutableStateOf<SwipeRefreshLayout?>(null) }
    var canGoBack by remember { mutableStateOf(false) }
    var lastLoadedBaseUrl by remember { mutableStateOf("") }

    // Remember configured origins so same-server navigation stays inside WebView while
    // Todoist deep links, OAuth, and external https:// links hand off cleanly to Android.
    val internalHosts = remember(state.activeUrl, state.config.localUrl, state.config.remoteUrl) {
        listOf(state.activeUrl, state.config.localUrl, state.config.remoteUrl)
            .mapNotNull { url -> runCatching { Uri.parse(url).host?.lowercase() }.getOrNull() }
            .filter { it.isNotBlank() }
            .toSet()
    }
    val latestInternalHosts by rememberUpdatedState(internalHosts)
    val latestIsOffline by rememberUpdatedState(state.isOffline)
    val latestOnAttemptFailover by rememberUpdatedState(onAttemptFailover)
    val latestOnWebViewOffline by rememberUpdatedState(onWebViewOffline)
    val latestOnWebViewOnline by rememberUpdatedState(onWebViewOnline)
    val latestOnCheckUpdates by rememberUpdatedState(onCheckUpdates)
    val latestOnDownloadUpdate by rememberUpdatedState(onDownloadUpdate)
    val latestHasUpdate by rememberUpdatedState(state.availableUpdate != null)
    val hostContext = LocalContext.current
    val hostActivity = remember(hostContext) { hostContext.findActivity() }

    BackHandler(enabled = canGoBack) {
        webViewRef?.goBack()
    }

    DisposableEffect(Unit) {
        onDispose {
            hostActivity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            webViewRef?.stopLoading()
            webViewRef?.destroy()
            webViewRef = null
            swipeRefreshRef = null
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(TimeboColors.Obsidian)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        // Offline / Local<->Remote automatic failover banner (36dp terracotta bar only when offline/reconnecting)
        AnimatedVisibility(visible = state.isOffline || state.isReconnecting) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(36.dp)
                    .background(TimeboColors.Terracotta)
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.WifiOff,
                    contentDescription = null,
                    tint = Color.White,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = if (state.isReconnecting) {
                        "Switching Local ↔ Remote…"
                    } else {
                        "Server unreachable · Tap Retry or check settings"
                    },
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    text = "Retry",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.22f))
                        .clickable {
                            onAttemptFailover()
                            webViewRef?.reload()
                        }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
                Text(
                    text = "Server",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.22f))
                        .clickable(onClick = onOpenConnectionSettings)
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
        }

        // Optional APK update banner
        if (state.availableUpdate != null) {
            Box(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                UpdateAvailableBanner(
                    update = state.availableUpdate,
                    downloadProgress = state.updateDownloadProgress,
                    isTv = false,
                    onDownloadAndInstall = onDownloadUpdate,
                    onDismiss = onDismissUpdate,
                )
            }
        }

        // Full-bleed WebView with native SwipeRefreshLayout + subtle unobtrusive connection pill
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    val swipe = SwipeRefreshLayout(ctx).apply {
                        setColorSchemeColors(TimeboColors.Terracotta.toArgb())
                        setProgressBackgroundColorSchemeColor(TimeboColors.Card.toArgb())
                    }

                    val webView = WebView(ctx).apply {
                        setBackgroundColor(TimeboColors.Obsidian.toArgb())
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.cacheMode = WebSettings.LOAD_DEFAULT
                        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                        settings.loadsImagesAutomatically = true
                        settings.useWideViewPort = true
                        settings.loadWithOverviewMode = true
                        settings.setSupportZoom(false)
                        settings.builtInZoomControls = false
                        settings.displayZoomControls = false
                        settings.allowFileAccess = false
                        settings.userAgentString = "${settings.userAgentString} TimeboPrintAndroid/${BuildConfig.VERSION_NAME}"

                        addJavascriptInterface(
                            object {
                                @JavascriptInterface
                                fun checkForUpdates() {
                                    post { latestOnCheckUpdates() }
                                }

                                @JavascriptInterface
                                fun installUpdate() {
                                    post {
                                        if (latestHasUpdate) {
                                            latestOnDownloadUpdate()
                                        } else {
                                            latestOnCheckUpdates()
                                        }
                                    }
                                }

                                @JavascriptInterface
                                fun setOrientation(mode: String) {
                                    post {
                                        val act = hostActivity ?: return@post
                                        act.requestedOrientation = when (mode.lowercase()) {
                                            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                                            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                                            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                                        }
                                    }
                                }
                            },
                            "timeboAndroid",
                        )

                        val cm = CookieManager.getInstance()
                        cm.setAcceptCookie(true)
                        cm.setAcceptThirdPartyCookies(this, true)

                        webChromeClient = WebChromeClient()
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                request: WebResourceRequest?,
                            ): Boolean {
                                val targetUri = request?.url ?: return false
                                val scheme = targetUri.scheme?.lowercase().orEmpty()
                                val host = targetUri.host?.lowercase().orEmpty()
                                val path = targetUri.path.orEmpty()

                                // External custom schemes (e.g. todoist://, mailto:, tel:)
                                if (scheme != "http" && scheme != "https") {
                                    launchExternalUri(ctx, targetUri)
                                    return true
                                }

                                // Google OAuth flow must open in system browser so Google never blocks WebView
                                if (path.startsWith("/api/auth/google/start") ||
                                    host.endsWith("accounts.google.com")
                                ) {
                                    launchExternalUri(ctx, targetUri)
                                    return true
                                }

                                // Any non-TimeboPrint external https:// link opens in external app / browser
                                if (host.isNotEmpty() && host !in latestInternalHosts) {
                                    launchExternalUri(ctx, targetUri)
                                    return true
                                }

                                return false
                            }

                            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                canGoBack = view?.canGoBack() == true
                            }

                            override fun onPageFinished(view: WebView?, url: String?) {
                                swipe.isRefreshing = false
                                canGoBack = view?.canGoBack() == true
                                latestOnWebViewOnline()
                            }

                            override fun onReceivedError(
                                view: WebView?,
                                request: WebResourceRequest?,
                                error: WebResourceError?,
                            ) {
                                if (request?.isForMainFrame == true) {
                                    swipe.isRefreshing = false
                                    val desc = error?.description?.toString()
                                    latestOnWebViewOffline(desc)
                                }
                            }
                        }
                    }

                    // Only trigger SwipeRefresh when WebView is scrolled all the way to the top
                    swipe.setOnChildScrollUpCallback { _, _ -> webView.scrollY > 0 }
                    swipe.setOnRefreshListener {
                        if (latestIsOffline) {
                            latestOnAttemptFailover()
                        }
                        webView.reload()
                    }
                    swipe.addView(
                        webView,
                        android.view.ViewGroup.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                        ),
                    )

                    webViewRef = webView
                    swipeRefreshRef = swipe
                    if (state.activeUrl.isNotBlank()) {
                        lastLoadedBaseUrl = state.activeUrl
                        webView.loadUrl(state.activeUrl)
                    }
                    swipe
                },
                update = { _ ->
                    val target = state.activeUrl
                    val wv = webViewRef
                    if (wv != null && target.isNotBlank() && target != lastLoadedBaseUrl) {
                        lastLoadedBaseUrl = target
                        wv.loadUrl(target)
                    }
                },
            )

            // Quick unobtrusive connection-settings floating pill tucked bottom-left above MobileNav
            Row(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = 12.dp, bottom = 74.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(TimeboColors.Card.copy(alpha = 0.88f))
                    .border(1.dp, TimeboColors.Border, RoundedCornerShape(999.dp))
                    .clickable(onClick = onOpenConnectionSettings)
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                val dotColor = when {
                    state.isOffline -> TimeboColors.StatusOffline
                    state.activeConnectionKind == ConnectionKind.LOCAL -> null
                    else -> TimeboColors.Ochre
                }
                if (dotColor != null) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .background(dotColor, CircleShape),
                    )
                }
                Icon(
                    imageVector = Icons.Default.SettingsEthernet,
                    contentDescription = "Server connection settings",
                    tint = TimeboColors.Ivory.copy(alpha = 0.85f),
                    modifier = Modifier.size(14.dp),
                )
            }

            // Quick reload tap when offline and WebView is empty
            if (state.isOffline) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 12.dp, bottom = 74.dp)
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(TimeboColors.Terracotta)
                        .clickable {
                            onAttemptFailover()
                            webViewRef?.reload()
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Default.Refresh,
                        contentDescription = "Reconnect",
                        tint = Color.White,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun launchExternalUri(context: android.content.Context, uri: Uri) {
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    runCatching {
        context.startActivity(intent)
    }.onFailure {
        // Fallback for todoist:// if native Todoist app is not installed
        if (uri.scheme.equals("todoist", ignoreCase = true)) {
            val webFallback = Intent(Intent.ACTION_VIEW, Uri.parse("https://app.todoist.com")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(webFallback) }
        }
    }
}

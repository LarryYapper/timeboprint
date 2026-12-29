package dev.timeboprint.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.timeboprint.data.AppUpdateInfo
import dev.timeboprint.data.ServerConnectionResolver
import dev.timeboprint.data.StructuredServerUrl
import dev.timeboprint.ui.theme.TimeboColors

/**
 * High-contrast, touch-friendly & D-pad unmistakable action button for both Android Phone and Android TV.
 */
@Composable
fun TimeboFocusableButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    primary: Boolean = false,
    accentColor: Color = TimeboColors.Terracotta,
    selected: Boolean = false,
    enabled: Boolean = true,
    isTv: Boolean = false,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = if (focused && isTv) 1.03f else 1f,
        label = "timeboBtnScale",
    )

    val bg = when {
        !enabled -> TimeboColors.Card.copy(alpha = 0.55f)
        focused && primary -> accentColor
        focused -> TimeboColors.FocusFill
        primary -> accentColor.copy(alpha = 0.94f)
        selected -> accentColor.copy(alpha = 0.22f)
        else -> TimeboColors.SurfaceElevated
    }

    val borderWidth = if (focused) 2.5.dp else if (selected) 1.5.dp else 1.dp
    val borderColor = when {
        focused -> if (primary) TimeboColors.Ivory else TimeboColors.Terracotta
        selected -> accentColor
        else -> TimeboColors.Border
    }

    val textColor = when {
        !enabled -> TimeboColors.Muted.copy(alpha = 0.6f)
        primary -> Color.White
        focused -> TimeboColors.Ivory
        selected -> TimeboColors.Ivory
        else -> TimeboColors.Ivory.copy(alpha = 0.92f)
    }

    Row(
        modifier = modifier
            .heightIn(min = 48.dp)
            .scale(scale)
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(borderWidth, borderColor, RoundedCornerShape(10.dp))
            .onFocusChanged { focused = it.isFocused }
            .focusable(enabled = enabled)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = if (isTv) 18.dp else 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        if (icon != null) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = textColor,
                modifier = Modifier.size(18.dp),
            )
        }
        Text(
            text = if (focused && isTv) "▸ $label" else label,
            color = textColor,
            fontSize = if (isTv) 15.sp else 14.sp,
            fontWeight = if (primary || selected || focused) FontWeight.SemiBold else FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun TimeboTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    keyboardType: KeyboardType = KeyboardType.Text,
    isTv: Boolean = false,
) {
    var focused by remember { mutableStateOf(false) }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = TimeboColors.Terracotta,
        unfocusedBorderColor = TimeboColors.Border,
        focusedTextColor = TimeboColors.Ivory,
        unfocusedTextColor = TimeboColors.Ivory,
        focusedLabelColor = TimeboColors.Terracotta,
        unfocusedLabelColor = TimeboColors.Secondary,
        cursorColor = TimeboColors.Terracotta,
        focusedContainerColor = if (focused && isTv) TimeboColors.FocusFill else TimeboColors.Obsidian,
        unfocusedContainerColor = TimeboColors.Obsidian,
    )

    Box(
        modifier = modifier.then(
            if (focused && isTv) {
                Modifier
                    .border(2.5.dp, TimeboColors.Terracotta, RoundedCornerShape(10.dp))
                    .padding(2.dp)
            } else {
                Modifier
            }
        )
    ) {
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            label = { Text(if (focused && isTv) "▸ $label" else label) },
            placeholder = if (placeholder.isNotBlank()) {
                { Text(placeholder, color = TimeboColors.Muted) }
            } else {
                null
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
            colors = fieldColors,
            modifier = Modifier
                .fillMaxWidth()
                .onFocusChanged { focused = it.isFocused || it.hasFocus },
        )
    }
}

/**
 * Structured TimeboPrint URL input with `http://` | `https://` selector, Host/IP field,
 * and prefilled port `5173` (automatically clears to blank when switching to `https://`).
 */
@Composable
fun StructuredUrlInput(
    title: String,
    subtitle: String? = null,
    value: StructuredServerUrl,
    onValueChange: (StructuredServerUrl) -> Unit,
    hostPlaceholder: String = "192.168.1.50",
    isTv: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val composed = value.compose()

    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(TimeboColors.Obsidian.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
            .border(1.dp, TimeboColors.Border, RoundedCornerShape(12.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    color = TimeboColors.Ivory,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        color = TimeboColors.Muted,
                        fontSize = 12.sp,
                    )
                }
            }
            if (composed.isNotBlank()) {
                Text(
                    text = composed,
                    color = TimeboColors.Ochre,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf("http" to "http://", "https" to "https://").forEach { (schemeKey, schemeLabel) ->
                val isSelected = value.scheme.equals(schemeKey, ignoreCase = true)
                TimeboFocusableButton(
                    label = schemeLabel,
                    selected = isSelected,
                    isTv = isTv,
                    modifier = Modifier.weight(1f),
                    onClick = {
                        val nextPort = when {
                            schemeKey == "https" && value.port == ServerConnectionResolver.DEFAULT_PORT -> ""
                            schemeKey == "http" && value.port.isBlank() -> ServerConnectionResolver.DEFAULT_PORT
                            else -> value.port
                        }
                        onValueChange(value.copy(scheme = schemeKey, port = nextPort))
                    },
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Top,
        ) {
            TimeboTextField(
                value = value.host,
                onValueChange = { typed ->
                    val trimmed = typed.trim()
                    if (trimmed.startsWith("http://", ignoreCase = true) ||
                        trimmed.startsWith("https://", ignoreCase = true)
                    ) {
                        onValueChange(ServerConnectionResolver.parseStructuredUrl(trimmed))
                    } else {
                        onValueChange(value.copy(host = typed))
                    }
                },
                label = "Host or IP",
                placeholder = hostPlaceholder,
                keyboardType = KeyboardType.Uri,
                isTv = isTv,
                modifier = Modifier.weight(2.2f),
            )

            TimeboTextField(
                value = value.port,
                onValueChange = { typed ->
                    onValueChange(value.copy(port = typed.filter { it.isDigit() }.take(5)))
                },
                label = "Port",
                placeholder = if (value.scheme == "https") "443" else ServerConnectionResolver.DEFAULT_PORT,
                keyboardType = KeyboardType.Number,
                isTv = isTv,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
fun UpdateAvailableBanner(
    update: AppUpdateInfo,
    downloadProgress: Int?,
    isTv: Boolean,
    onDownloadAndInstall: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(TimeboColors.Card, RoundedCornerShape(12.dp))
            .border(1.5.dp, TimeboColors.Terracotta.copy(alpha = 0.72f), RoundedCornerShape(12.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = "Update Available · v${update.versionName}",
                    color = TimeboColors.Terracotta,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "New TimeboPrint Android release (${update.assetName}) ready to install.",
                    color = TimeboColors.Secondary,
                    fontSize = 12.sp,
                )
            }
        }

        if (downloadProgress != null) {
            LinearProgressIndicator(
                progress = { (downloadProgress / 100f).coerceIn(0f, 1f) },
                color = TimeboColors.Terracotta,
                trackColor = TimeboColors.SurfaceElevated,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(4.dp)
                    .clip(RoundedCornerShape(999.dp)),
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TimeboFocusableButton(
                label = if (downloadProgress != null) "Downloading $downloadProgress%" else "Download & Install",
                primary = true,
                enabled = downloadProgress == null,
                isTv = isTv,
                modifier = Modifier.weight(1.4f),
                onClick = onDownloadAndInstall,
            )
            TimeboFocusableButton(
                label = "Dismiss",
                isTv = isTv,
                modifier = Modifier.weight(0.8f),
                onClick = onDismiss,
            )
        }
    }
}

package dev.timeboprint.ui.theme

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.timeboprint.data.ConnectionKind

/**
 * TimeboPrint Warm Obsidian Editorial Studio palette (aligned with `timeboprint/src/ui/tokens.css`
 * and the Swiss Bauhaus mark).
 */
object TimeboColors {
    val Obsidian = Color(0xFF141311)
    val AmbientDimCanvas = Color(0xFF0D0C0B)
    val Card = Color(0xFF1C1A17)
    val SurfaceElevated = Color(0xFF26231F)
    val FocusFill = Color(0xFF332721)

    val Paper = Color(0xFFFAF8F4)
    val Ivory = Color(0xFFF4F0E6)
    val Secondary = Color(0xFFB5AFA4)
    val Muted = Color(0xFF7D776D)
    val Border = Color(0x1AF4F0E6) // 10% warm ivory

    // Signature Bauhaus pigments matching favicon.svg
    val Terracotta = Color(0xFFE05A47)
    val Ochre = Color(0xFFE5A037)
    val Teal = Color(0xFF1E8485)
    val StatusOk = Color(0xFF44B961)
    val StatusStale = Color(0xFFE5A037)
    val StatusOffline = Color(0xFFE05A47)
}

private val TimeboDarkColorScheme = darkColorScheme(
    primary = TimeboColors.Terracotta,
    onPrimary = Color.White,
    secondary = TimeboColors.Ochre,
    onSecondary = TimeboColors.Obsidian,
    tertiary = TimeboColors.Teal,
    background = TimeboColors.Obsidian,
    onBackground = TimeboColors.Ivory,
    surface = TimeboColors.Card,
    onSurface = TimeboColors.Ivory,
    surfaceVariant = TimeboColors.SurfaceElevated,
    onSurfaceVariant = TimeboColors.Secondary,
    outline = TimeboColors.Border,
)

@Composable
fun TimeboTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = TimeboDarkColorScheme,
        content = content,
    )
}

/**
 * Parses a TimeboPrint block hex color (e.g. `#e05a47` or `#1e8485`) safely into Compose [Color].
 */
fun parseBlockColor(hex: String?, fallback: Color = TimeboColors.Terracotta): Color {
    val raw = hex?.trim().orEmpty()
    if (raw.isEmpty()) return fallback
    return runCatching {
        val normalized = if (raw.startsWith("#")) raw else "#$raw"
        Color(android.graphics.Color.parseColor(normalized))
    }.getOrDefault(fallback)
}

/**
 * Ensures dark block colors remain legible for eyebrow text / subtle glows on `#141311` obsidian canvas:
 * if relative luminance < 0.18, blend 25% toward `#F4F0E6` ivory.
 */
fun readableAccentOnDark(rawColor: Color): Color {
    return if (rawColor.luminance() < 0.18f) {
        lerp(rawColor, TimeboColors.Ivory, 0.28f)
    } else {
        rawColor
    }
}

/**
 * Vector canvas rendering of TimeboPrint's simplified Swiss Bauhaus mark (`favicon.svg`).
 */
@Composable
fun TimeboBrandMark(
    size: Dp = 24.dp,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val s = w / 420f
        // Warm paper card
        drawRoundRect(
            color = TimeboColors.Paper,
            topLeft = Offset.Zero,
            size = Size(w, h),
            cornerRadius = CornerRadius(86f * s, 86f * s),
        )
        // Row 1: Terracotta full-width block
        drawRoundRect(
            color = TimeboColors.Terracotta,
            topLeft = Offset(46f * s, 54f * s),
            size = Size(328f * s, 86f * s),
            cornerRadius = CornerRadius(22f * s, 22f * s),
        )
        // Row 2: Ochre + Deep Teal
        drawRoundRect(
            color = TimeboColors.Ochre,
            topLeft = Offset(46f * s, 167f * s),
            size = Size(176f * s, 86f * s),
            cornerRadius = CornerRadius(22f * s, 22f * s),
        )
        drawRoundRect(
            color = TimeboColors.Teal,
            topLeft = Offset(246f * s, 167f * s),
            size = Size(128f * s, 86f * s),
            cornerRadius = CornerRadius(22f * s, 22f * s),
        )
        // Row 3: Deep Ink anchor block
        drawRoundRect(
            color = TimeboColors.Obsidian,
            topLeft = Offset(46f * s, 280f * s),
            size = Size(236f * s, 86f * s),
            cornerRadius = CornerRadius(22f * s, 22f * s),
        )
    }
}

@Composable
fun TimeboWordmark(
    iconSize: Dp = 28.dp,
    fontSize: TextUnit = 22.sp,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        TimeboBrandMark(size = iconSize)
        Text(
            text = "TimeboPrint",
            color = TimeboColors.Ivory,
            fontSize = fontSize,
            fontWeight = FontWeight.Bold,
            letterSpacing = (-0.4).sp,
        )
    }
}

@Composable
fun ConnectionBadge(
    kind: ConnectionKind,
    isOnline: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val dotColor = when {
        !isOnline -> TimeboColors.StatusOffline
        kind == ConnectionKind.LOCAL -> TimeboColors.StatusOk
        else -> TimeboColors.Ochre
    }
    val label = when {
        !isOnline -> "Offline"
        kind == ConnectionKind.LOCAL -> "Local LAN"
        else -> "Remote"
    }
    Row(
        modifier = modifier
            .background(Color(0x0DF4F0E6), RoundedCornerShape(999.dp))
            .border(1.dp, TimeboColors.Border, RoundedCornerShape(999.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .background(dotColor, CircleShape),
        )
        Text(
            text = label,
            color = TimeboColors.Ivory.copy(alpha = 0.85f),
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

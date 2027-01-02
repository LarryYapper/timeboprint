package dev.timeboprint.ui.tv

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * Synthesizes warm, pleasant harmonic bell chimes directly via [AudioTrack]
 * on [AudioAttributes.USAGE_MEDIA] stereo output so Android TV remotes and
 * HDMI/TV speakers always play them reliably at the TV's media volume.
 */
object TvChimePlayer {
    private const val SAMPLE_RATE = 44_100
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private data class Note(
        val freqHz: Double,
        val startOffsetSec: Double,
        val durationSec: Double,
        val amplitude: Double,
    )

    fun playBlockStart(isBreakOrMeal: Boolean, volumeScale: Double = 1.0) {
        val notes = if (isBreakOrMeal) {
            // Warm open major triad (F4 -> A4 -> C5) for meals & breaks
            listOf(
                Note(349.23, 0.00, 0.55, 0.42),
                Note(440.00, 0.16, 0.60, 0.44),
                Note(523.25, 0.34, 0.85, 0.48),
            )
        } else {
            // Crisp gentle studio fifth (C5 -> G5) for starting a work/focus block
            listOf(
                Note(523.25, 0.00, 0.55, 0.44),
                Note(783.99, 0.18, 0.80, 0.46),
            )
        }
        playNotesAsync(notes, volumeScale)
    }

    fun playBlockEnd(volumeScale: Double = 1.0) {
        // Calm descending interval (E5 -> C5) when finishing into Free Time
        playNotesAsync(
            listOf(
                Note(659.25, 0.00, 0.55, 0.42),
                Note(523.25, 0.20, 0.85, 0.44),
            ),
            volumeScale,
        )
    }

    fun playThreeMinuteWarning(volumeScale: Double = 1.0) {
        // Soft resonant A4 bell for 3-minute heads-up
        playNotesAsync(
            listOf(
                Note(440.00, 0.00, 0.65, 0.36),
            ),
            volumeScale,
        )
    }

    private fun playNotesAsync(notes: List<Note>, volumeScale: Double) {
        scope.launch {
            runCatching {
                val safeScale = volumeScale.coerceIn(0.2, 1.0)
                val totalDurationSec = notes.maxOfOrNull { it.startOffsetSec + it.durationSec } ?: return@runCatching
                val totalFrames = (totalDurationSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
                val mix = DoubleArray(totalFrames)

                for (note in notes) {
                    val startFrame = (note.startOffsetSec * SAMPLE_RATE).toInt().coerceIn(0, totalFrames - 1)
                    val noteFrames = (note.durationSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
                    val attackFrames = (0.020 * SAMPLE_RATE).toInt().coerceAtLeast(1)

                    for (i in 0 until noteFrames) {
                        val idx = startFrame + i
                        if (idx >= totalFrames) break
                        val t = i.toDouble() / SAMPLE_RATE
                        val attack = if (i < attackFrames) i.toDouble() / attackFrames else 1.0
                        val decay = exp(-4.5 * (t / note.durationSec))
                        val env = attack * decay
                        // Fundamental sine + subtle 2nd harmonic warmth
                        val wave = sin(2.0 * PI * note.freqHz * t) +
                            0.20 * sin(2.0 * PI * (note.freqHz * 2.0) * t) * exp(-7.0 * (t / note.durationSec))
                        mix[idx] += wave * env * note.amplitude * safeScale
                    }
                }

                // Interleaved stereo PCM (L = R) for maximum HDMI/Android TV compatibility
                val stereoPcm = ShortArray(totalFrames * 2)
                for (i in 0 until totalFrames) {
                    val clamped = mix[i].coerceIn(-0.95, 0.95)
                    val sample = (clamped * Short.MAX_VALUE).toInt().toShort()
                    stereoPcm[i * 2] = sample
                    stereoPcm[i * 2 + 1] = sample
                }

                val minBuf = AudioTrack.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_STEREO,
                    AudioFormat.ENCODING_PCM_16BIT,
                ).coerceAtLeast(4096)
                val bufferBytes = (stereoPcm.size * 2).coerceAtLeast(minBuf)

                val track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build(),
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                            .build(),
                    )
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .setBufferSizeInBytes(bufferBytes)
                    .build()

                try {
                    track.play()
                    var written = 0
                    while (written < stereoPcm.size) {
                        val n = track.write(stereoPcm, written, stereoPcm.size - written)
                        if (n <= 0) break
                        written += n
                    }
                    Thread.sleep((totalDurationSec * 1000L).toLong() + 180L)
                } finally {
                    runCatching { track.stop() }
                    runCatching { track.release() }
                }
            }
        }
    }
}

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
 * Synthesizes warm, low-volume harmonic bell chimes directly via [AudioTrack]
 * so the Android TV Pomodoro display gives calm audio cues without external audio files
 * or harsh system beeps.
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

    fun playBlockStart(isBreakOrMeal: Boolean) {
        val notes = if (isBreakOrMeal) {
            // Warm open major triad (F4 -> A4 -> C5) for meals & breaks
            listOf(
                Note(349.23, 0.00, 0.55, 0.16),
                Note(440.00, 0.16, 0.60, 0.17),
                Note(523.25, 0.34, 0.85, 0.19),
            )
        } else {
            // Crisp gentle studio fifth (C5 -> G5) for starting a work/focus block
            listOf(
                Note(523.25, 0.00, 0.55, 0.17),
                Note(783.99, 0.18, 0.80, 0.18),
            )
        }
        playNotesAsync(notes)
    }

    fun playBlockEnd() {
        // Calm descending interval (E5 -> C5) when finishing into Free Time
        playNotesAsync(
            listOf(
                Note(659.25, 0.00, 0.55, 0.16),
                Note(523.25, 0.20, 0.85, 0.17),
            ),
        )
    }

    fun playThreeMinuteWarning() {
        // Single soft resonant A4 bell for 3-minute heads-up
        playNotesAsync(
            listOf(
                Note(440.00, 0.00, 0.65, 0.13),
            ),
        )
    }

    private fun playNotesAsync(notes: List<Note>) {
        scope.launch {
            runCatching {
                val totalDurationSec = notes.maxOfOrNull { it.startOffsetSec + it.durationSec } ?: return@runCatching
                val totalSamples = (totalDurationSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
                val mix = DoubleArray(totalSamples)

                for (note in notes) {
                    val startSample = (note.startOffsetSec * SAMPLE_RATE).toInt().coerceIn(0, totalSamples - 1)
                    val noteSamples = (note.durationSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
                    val attackSamples = (0.025 * SAMPLE_RATE).toInt().coerceAtLeast(1)

                    for (i in 0 until noteSamples) {
                        val idx = startSample + i
                        if (idx >= totalSamples) break
                        val t = i.toDouble() / SAMPLE_RATE
                        val attack = if (i < attackSamples) i.toDouble() / attackSamples else 1.0
                        val decay = exp(-4.8 * (t / note.durationSec))
                        val env = attack * decay
                        // Fundamental sine + subtle 2nd harmonic warmth
                        val wave = sin(2.0 * PI * note.freqHz * t) +
                            0.18 * sin(2.0 * PI * (note.freqHz * 2.0) * t) * exp(-7.5 * (t / note.durationSec))
                        mix[idx] += wave * env * note.amplitude
                    }
                }

                val pcm = ShortArray(totalSamples) { i ->
                    val clamped = mix[i].coerceIn(-0.95, 0.95)
                    (clamped * Short.MAX_VALUE).toInt().toShort()
                }

                val bufferBytes = pcm.size * 2
                val track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build(),
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build(),
                    )
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(bufferBytes)
                    .build()

                try {
                    track.write(pcm, 0, pcm.size)
                    track.play()
                    Thread.sleep((totalDurationSec * 1000L).toLong() + 120L)
                } finally {
                    runCatching { track.stop() }
                    runCatching { track.release() }
                }
            }
        }
    }
}

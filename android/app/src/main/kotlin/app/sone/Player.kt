package app.sone

import android.net.Uri
import androidx.annotation.OptIn
import androidx.core.net.toUri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.LoadErrorInfo
import androidx.media3.extractor.DefaultExtractorsFactory
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import androidx.media3.common.Player as MediaPlayer

class Song(
    /** Each place in the queue has its own key, because the same song can be queued twice. */
    val key: Int,
    val trackId: String,
    val albumId: String,
    val title: String,
    val artist: String,
    val album: String,
    val isBook: Boolean,
    /** The song's address on the website, or a full address elsewhere for free music. */
    val path: String,
    val format: String,
    val art: List<String>,
)

sealed interface Sleep {
    class At(val until: Long) : Sleep

    /** A moment in the current song, for the end of a chapter. */
    class AtTime(val time: Double) : Sleep

    data object AtEnd : Sleep
}

/**
 * Plays the queue. It holds the queue itself, so music moves on to the next song and the
 * lock screen buttons work while the app's pages aren't running. Only used on the main thread.
 */
@OptIn(UnstableApi::class)
object Player : MediaPlayer.Listener {
    /** How long a song fades for before the sleep timer stops it, in seconds. */
    private const val FADE_OVER = 8.0
    private const val TICK = 500L

    var onChange: (() -> Unit)? = null

    var playId = 0
        private set
    var error: String? = null
        private set
    var sleep: Sleep? = null
        private set

    private val store = kept("player")

    /** The length to show while a song isn't loaded. */
    private var knownDuration = 0.0
    private var isTicking = false

    val exo: ExoPlayer = ExoPlayer.Builder(app)
        .setMediaSourceFactory(
            DefaultMediaSourceFactory(
                ResolvingDataSource.Factory(DefaultDataSource.Factory(app, DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)), ::find),
                DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true),
            ).setLoadErrorHandlingPolicy(Retries),
        )
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .setSeekBackIncrementMs(15_000)
        .setSeekForwardIncrementMs(30_000)
        .build()
        .also { it.addListener(this) }

    val current: Song? get() = exo.currentMediaItem?.song
    val isPlaying get() = exo.playWhenReady
    val isLoading get() = exo.playWhenReady && !exo.isPlaying
    val time get() = max(0L, exo.currentPosition) / 1000.0
    val duration get() = if (exo.duration == C.TIME_UNSET) knownDuration else exo.duration / 1000.0
    val rate get() = exo.playbackParameters.speed

    val repeat
        get() = when (exo.repeatMode) {
            MediaPlayer.REPEAT_MODE_ALL -> "all"
            MediaPlayer.REPEAT_MODE_ONE -> "one"
            else -> "off"
        }

    // The queue

    fun setQueue(queue: List<Song>, index: Int, time: Double, duration: Double, play: Boolean) {
        if (index !in queue.indices) return
        // A paused song is fetched when it's played, so opening the app doesn't use up a link.
        if (!play) {
            exo.pause()
            exo.stop()
        }
        exo.setMediaItems(queue.map(::mediaItem), index, (time * 1000).toLong())
        if (play) {
            play()
        } else {
            knownDuration = duration
            changed()
        }
    }

    /** Changes what comes after a place in the queue, without touching the current song. */
    fun setUpcoming(upcoming: List<Song>, after: Int) {
        val queue = songs
        val place = queue.indexOfFirst { it.key == after }
        if (place < 0) return
        val next = queue.take(place + 1) + upcoming
        val playing = exo.currentMediaItemIndex
        // The next song may have started while this was on its way.
        val now = next.indexOfFirst { it.key == current?.key }
        if (now < 0) {
            exo.replaceMediaItems(place + 1, exo.mediaItemCount, upcoming.map(::mediaItem))
            return
        }
        exo.replaceMediaItems(playing + 1, exo.mediaItemCount, next.drop(now + 1).map(::mediaItem))
        if (now != playing) exo.replaceMediaItems(0, playing, next.take(now).map(::mediaItem))
        changed()
    }

    fun jump(key: Int) {
        val index = songs.indexOfFirst { it.key == key }
        if (index < 0) return
        val isSame = index == exo.currentMediaItemIndex
        exo.seekToDefaultPosition(index)
        if (isSame) started()
        play()
    }

    fun next() {
        if (!exo.hasNextMediaItem()) return
        exo.seekToNextMediaItem()
        play()
    }

    fun previous() {
        // Like most players: restart the song first, then go back one.
        if (time > 3 || exo.currentMediaItemIndex == 0) return seek(0.0)
        exo.seekToPreviousMediaItem()
        play()
    }

    private val songs get() = (0 until exo.mediaItemCount).mapNotNull { exo.getMediaItemAt(it).song }

    private val MediaItem.song get() = localConfiguration?.tag as? Song

    private fun mediaItem(song: Song): MediaItem {
        val about = MediaMetadata.Builder()
            .setTitle(song.title)
            .setArtist(song.artist)
            .setAlbumTitle(song.album)
            .setMediaType(if (song.isBook) MediaMetadata.MEDIA_TYPE_AUDIO_BOOK_CHAPTER else MediaMetadata.MEDIA_TYPE_MUSIC)
            .setArtworkUri(Covers.uri(song.art))
        // Where the song really is gets looked up when it's about to be played.
        val place = Uri.Builder().scheme("sone").authority("song")
            .appendQueryParameter("id", song.trackId)
            .appendQueryParameter("format", song.format)
            .appendQueryParameter("path", song.path)
        return MediaItem.Builder().setMediaId(song.key.toString()).setUri(place.build()).setTag(song).setMediaMetadata(about.build()).build()
    }

    // Playing

    fun play() {
        if (current == null) return
        error = null
        if (exo.playbackState == MediaPlayer.STATE_IDLE) exo.prepare()
        exo.play()
    }

    fun pause() = exo.pause()

    fun seek(to: Double) {
        val length = duration
        val target = if (length > 0) min(to, max(0.0, length - 0.5)) else to
        exo.seekTo((max(0.0, target) * 1000).toLong())
    }

    fun setRate(rate: Float) = exo.setPlaybackSpeed(rate)

    fun setRepeat(mode: String) {
        exo.repeatMode = when (mode) {
            "all" -> MediaPlayer.REPEAT_MODE_ALL
            "one" -> MediaPlayer.REPEAT_MODE_ONE
            else -> MediaPlayer.REPEAT_MODE_OFF
        }
    }

    fun setSleep(sleep: Sleep?) {
        this.sleep = sleep
        exo.volume = 1f
        exo.pauseAtEndOfMediaItems = sleep is Sleep.AtEnd
        changed()
    }

    fun stop() {
        Reporter.save()
        exo.pause()
        exo.stop()
        exo.clearMediaItems()
        store.edit().remove("last").apply()
        changed()
    }

    // Finding songs

    /** Uses the copy saved on the phone if there is one. Called by the player on its own thread. */
    private fun find(spec: DataSpec): DataSpec {
        val uri = spec.uri
        if (uri.scheme != "sone") return spec
        val saved = Downloads.file(uri.getQueryParameter("id")!!, uri.getQueryParameter("format")!!)
        if (saved != null) return spec.withUri(saved.toUri())
        val link = Server.link(uri.getQueryParameter("path")!!)
        return spec.buildUpon().setUri(link.url).setHttpRequestHeaders(link.headers).build()
    }

    /** Links run out after a few hours, so each try after a failure gets a new one. */
    private object Retries : DefaultLoadErrorHandlingPolicy(5) {
        override fun getRetryDelayMsFor(info: LoadErrorInfo): Long {
            info.loadEventInfo.dataSpec.uri.getQueryParameter("path")?.let(Server::forgetLink)
            val isSignedOut = generateSequence<Throwable>(info.exception) { it.cause }.any { it is Refused && it.code == "SIGNED_OUT" }
            return if (isSignedOut) C.TIME_UNSET else super.getRetryDelayMsFor(info)
        }
    }

    // What the player reports

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = started()

    private fun started() {
        val song = current ?: return
        playId += 1
        error = null
        knownDuration = 0.0
        val kind = if (song.isBook) C.AUDIO_CONTENT_TYPE_SPEECH else C.AUDIO_CONTENT_TYPE_MUSIC
        if (exo.audioAttributes.contentType != kind || playId == 1) {
            exo.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(kind).build(), true)
        }
        Reporter.started(song, time)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (!playWhenReady) Reporter.save()
        if (reason != MediaPlayer.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) return
        setSleep(null)
        if (exo.hasNextMediaItem()) exo.seekToNextMediaItem() else rewind()
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == MediaPlayer.STATE_BUFFERING) error = null
        if (playbackState == MediaPlayer.STATE_ENDED && current != null) rewind()
    }

    /** Leaves the last song ready to start again. */
    private fun rewind() {
        Reporter.save()
        exo.pause()
        exo.seekTo(0)
    }

    override fun onPlayerError(error: PlaybackException) {
        val length = duration
        exo.pause()
        knownDuration = length
        this.error = "Couldn't play ${current?.title ?: "this"}. Check your connection, then try again."
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying && !isTicking) {
            isTicking = true
            tick()
        }
    }

    override fun onEvents(player: MediaPlayer, events: MediaPlayer.Events) = changed()

    private fun tick() {
        if (!exo.isPlaying) {
            isTicking = false
            return
        }
        Reporter.tick(time, duration)
        checkSleep()
        changed()
        onMainAfter(TICK, ::tick)
    }

    private fun checkSleep() {
        val left = when (val sleep = sleep) {
            is Sleep.At -> (sleep.until - System.currentTimeMillis()) / 1000.0
            is Sleep.AtTime -> (sleep.time - time) / max(rate, 0.1f)
            else -> return
        }
        if (left <= 0) {
            exo.pause()
            setSleep(null)
        } else {
            exo.volume = min(1.0, left / FADE_OVER).toFloat()
        }
    }

    /** Where to pick up from if the app is closed. */
    val last: JSONObject? get() = store.getString("last", null)?.let(::JSONObject)

    private fun changed() {
        current?.let {
            val place = JSONObject().put("key", it.key).put("time", time).put("duration", duration)
            store.edit().putString("last", place.toString()).apply()
        }
        onChange?.invoke()
    }
}

package app.sone

import android.app.PendingIntent
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.common.Player as MediaPlayer

/** Keeps music going when the app isn't on screen, and puts it on the lock screen and in the notifications. */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    private var session: MediaSession? = null

    private val follower = object : MediaPlayer.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = chooseButtons()
    }

    override fun onCreate() {
        super.onCreate()
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        setMediaNotificationProvider(DefaultMediaNotificationProvider(this).apply { setSmallIcon(R.drawable.ic_playing) })
        session = MediaSession.Builder(this, Player.exo)
            .setSessionActivity(open)
            .setBitmapLoader(CacheBitmapLoader(Covers.Loader()))
            .build()
        Player.exo.addListener(follower)
        chooseButtons()
    }

    /** Audiobooks get skip buttons, and music gets previous and next. */
    private fun chooseButtons() {
        val buttons = if (Player.current?.isBook == true) {
            listOf(
                CommandButton.Builder(CommandButton.ICON_SKIP_BACK_15)
                    .setDisplayName("Back 15 seconds").setPlayerCommand(MediaPlayer.COMMAND_SEEK_BACK).build(),
                CommandButton.Builder(CommandButton.ICON_SKIP_FORWARD_30)
                    .setDisplayName("Forward 30 seconds").setPlayerCommand(MediaPlayer.COMMAND_SEEK_FORWARD).build(),
            )
        } else {
            emptyList()
        }
        session?.setMediaButtonPreferences(buttons)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    override fun onDestroy() {
        Player.exo.removeListener(follower)
        session?.release()
        session = null
        super.onDestroy()
    }
}

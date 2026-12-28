package app.sone

import android.content.ComponentName
import android.content.Intent
import android.media.MediaRouter2
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import androidx.activity.OnBackPressedCallback
import androidx.core.content.FileProvider
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.URL

/** What the app's pages can ask the phone to do. The matching list is in src/app/native.ts. */
@CapacitorPlugin(name = "Sone")
class SonePlugin : Plugin() {
    /** Being connected is what starts the service that plays in the background. */
    private var connection: ListenableFuture<MediaController>? = null
    private var isShown = false

    private val onPlayer = { if (isShown) notifyListeners("player", playerState()) }
    private val onSignedOut = { notifyListeners("signedOut", JSObject()) }
    private val onDownload = { id: String, change: Map<String, Any> ->
        notifyListeners("download", JSObject().put("id", id).also { for ((name, value) in change) it.put(name, value) })
    }

    override fun load() {
        connection = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync()
        Player.onChange = onPlayer
        Downloads.onChange = onDownload
        Downloads.resume()
        Server.onSignedOut = onSignedOut
        activity.onBackPressedDispatcher.addCallback(
            activity,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() = notifyListeners("back", JSObject())
            },
        )
    }

    override fun handleOnStart() {
        isShown = true
        Reporter.flush()
        notifyListeners("player", playerState())
        notifyListeners("opened", JSObject())
    }

    override fun handleOnStop() {
        isShown = false
    }

    override fun handleOnDestroy() {
        connection?.let(MediaController::releaseFuture)
        // If the app has been opened again already, the new pages are the ones listening.
        if (Player.onChange === onPlayer) Player.onChange = null
        if (Downloads.onChange === onDownload) Downloads.onChange = null
        if (Server.onSignedOut === onSignedOut) Server.onSignedOut = null
    }

    // The website

    @PluginMethod
    fun info(call: PluginCall) = call.resolve(
        JSObject()
            .put("version", BuildConfig.VERSION_NAME).put("platform", "android")
            .put("signedIn", Server.isSignedIn).put("server", Server.BASE),
    )

    @PluginMethod
    fun signIn(call: PluginCall) {
        val directToken = call.getString("token")
        if (!directToken.isNullOrEmpty()) {
            Server.signIn(directToken)
            call.resolve(JSObject().put("signedIn", true))
            return
        }
        val email = call.getString("email")
        val password = call.getString("password")
        if (!email.isNullOrEmpty() && !password.isNullOrEmpty()) {
            inBackground {
                val (ok, error) = Server.login(email, password)
                val out = JSObject().put("signedIn", ok)
                if (error != null) out.put("error", error)
                call.resolve(out)
            }
            return
        }
        onMain {
            SignIn(activity) { token ->
                if (token != null) Server.signIn(token)
                call.resolve(JSObject().put("signedIn", token != null))
            }.show()
        }
    }

    @PluginMethod
    fun signOut(call: PluginCall) = onMain {
        Player.stop()
        Reporter.forget()
        Server.signIn(null)
        SignIn.forget { call.resolve() }
    }

    @PluginMethod
    fun request(call: PluginCall) {
        val method = call.getString("method") ?: return call.reject("Missing method")
        val path = call.getString("path") ?: return call.reject("Missing path")
        val body = call.getString("body")
        inBackground {
            try {
                val answer = Server.send(method, path, body)
                call.resolve(JSObject().put("status", answer.status).put("body", answer.body))
            } catch (error: Refused) {
                call.reject(error.message, error.code)
            }
        }
    }

    // The phone

    @PluginMethod
    fun cover(call: PluginCall) = onMain {
        Covers.find(call.strings("art")) { file ->
            if (file != null) call.resolve(JSObject().put("url", Uri.fromFile(file).toString())) else call.reject("No cover")
        }
    }

    @PluginMethod
    fun tint(call: PluginCall) = onMain {
        Covers.load(call.strings("art")) { picture -> call.resolve(JSObject().put("color", picture?.let(Covers::tint) ?: "")) }
    }

    @PluginMethod
    fun open(call: PluginCall) {
        val url = Uri.parse(call.getString("url") ?: "")
        if (url.scheme != "https") return call.reject("Can't open that")
        activity.startActivity(Intent(Intent.ACTION_VIEW, url))
        call.resolve()
    }

    @PluginMethod
    fun tap(call: PluginCall) = onMain {
        bridge.webView.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
        call.resolve()
    }

    /** Leaves the app, as pressing back on its first screen should. */
    @PluginMethod
    fun leave(call: PluginCall) = onMain {
        activity.moveTaskToBack(true)
        call.resolve()
    }

    /** Opens the list of speakers and headphones, or the Bluetooth settings on phones older than Android 14. */
    @PluginMethod
    fun showOutputs(call: PluginCall) = onMain {
        val isOpen = Build.VERSION.SDK_INT >= 34 && MediaRouter2.getInstance(context).showSystemOutputSwitcher()
        if (!isOpen) activity.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
        call.resolve()
    }

    /** Fetches a new version of the app and hands it to Android, which asks before installing it. */
    @PluginMethod
    fun install(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("Missing path")
        inBackground {
            try {
                val file = File(context.cacheDir, "Sone.apk")
                URL(Server.link(path).url).openStream().use { from -> file.outputStream().use { from.copyTo(it) } }
                val address = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                val intent = Intent(Intent.ACTION_VIEW)
                    .setDataAndType(address, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                activity.startActivity(intent)
                call.resolve()
            } catch (error: IOException) {
                call.reject("Couldn't fetch the new version", (error as? Refused)?.code)
            }
        }
    }

    /** Small files the pages keep, such as the library for when there's no connection. */
    @PluginMethod
    fun read(call: PluginCall) {
        val file = notes(call)?.takeIf { it.exists() }
        call.resolve(JSObject().put("value", file?.readText() ?: JSONObject.NULL))
    }

    @PluginMethod
    fun write(call: PluginCall) {
        val file = notes(call) ?: return call.reject("Missing key")
        try {
            file.parentFile?.mkdirs()
            val part = File(file.path + ".part")
            part.writeText(call.getString("value") ?: "")
            if (part.renameTo(file)) call.resolve() else call.reject("Couldn't save that")
        } catch (error: IOException) {
            call.reject("Couldn't save that")
        }
    }

    private fun notes(call: PluginCall): File? {
        val key = call.getString("key").orEmpty()
        if (key.isEmpty() || !key.all { it.isLetter() || it == '-' }) return null
        return File(context.filesDir, "Notes/$key.json")
    }

    // The player

    @PluginMethod
    fun setQueue(call: PluginCall) {
        val songs = songs(call)
        control(call) {
            it.setQueue(songs, call.getInt("index") ?: 0, call.getDouble("time") ?: 0.0, call.getDouble("duration") ?: 0.0, call.getBoolean("play") ?: true)
        }
    }

    @PluginMethod
    fun setUpcoming(call: PluginCall) {
        val songs = songs(call)
        control(call) { it.setUpcoming(songs, call.getInt("after") ?: -1) }
    }

    @PluginMethod
    fun jump(call: PluginCall) = control(call) { it.jump(call.getInt("key") ?: -1) }

    @PluginMethod
    fun next(call: PluginCall) = control(call) { it.next() }

    @PluginMethod
    fun previous(call: PluginCall) = control(call) { it.previous() }

    @PluginMethod
    fun play(call: PluginCall) = control(call) { it.play() }

    @PluginMethod
    fun pause(call: PluginCall) = control(call) { it.pause() }

    @PluginMethod
    fun stop(call: PluginCall) = control(call) { it.stop() }

    @PluginMethod
    fun seek(call: PluginCall) = control(call) { it.seek(call.getDouble("time") ?: 0.0) }

    @PluginMethod
    fun setRate(call: PluginCall) = control(call) { it.setRate(call.getFloat("rate") ?: 1f) }

    @PluginMethod
    fun setRepeat(call: PluginCall) = control(call) { it.setRepeat(call.getString("mode") ?: "off") }

    @PluginMethod
    fun setSleep(call: PluginCall) = control(call) {
        val minutes = call.getDouble("minutes")
        val time = call.getDouble("atTime")
        it.setSleep(
            when {
                minutes != null -> Sleep.At(System.currentTimeMillis() + (minutes * 60_000).toLong())
                time != null -> Sleep.AtTime(time)
                call.getBoolean("atEnd") == true -> Sleep.AtEnd
                else -> null
            },
        )
    }

    @PluginMethod
    fun state(call: PluginCall) = onMain { call.resolve(playerState()) }

    private fun control(call: PluginCall, action: (Player) -> Unit) = onMain {
        action(Player)
        call.resolve()
    }

    private fun songs(call: PluginCall): List<Song> = call.objects("items").map {
        Song(
            key = it.getInt("key"),
            trackId = it.getString("trackId"),
            albumId = it.optString("albumId"),
            title = it.optString("title"),
            artist = it.optString("artist"),
            album = it.optString("album"),
            isBook = it.optBoolean("isBook"),
            path = it.getString("path"),
            format = it.optString("format"),
            art = it.optJSONArray("art")?.let { art -> List(art.length(), art::getString) }.orEmpty(),
        )
    }

    private fun playerState(): JSObject {
        val sleep = when (val sleep = Player.sleep) {
            is Sleep.At -> JSONObject().put("until", sleep.until)
            is Sleep.AtTime -> JSONObject().put("atTime", sleep.time)
            Sleep.AtEnd -> JSONObject().put("atEnd", true)
            null -> JSONObject.NULL
        }
        return JSObject()
            .put("key", Player.current?.key ?: -1)
            .put("playId", Player.playId)
            .put("playing", Player.isPlaying)
            .put("loading", Player.isLoading)
            .put("time", Player.time)
            .put("duration", Player.duration)
            .put("rate", Player.rate.toDouble())
            .put("repeat", Player.repeat)
            .put("error", Player.error ?: JSONObject.NULL)
            .put("places", Reporter.places)
            .put("sleep", sleep)
            .put("last", Player.last ?: JSONObject.NULL)
    }

    // Saved songs

    @PluginMethod
    fun download(call: PluginCall) {
        val files = call.objects("files").map { Downloads.Wanted(it.getString("id"), it.getString("path"), it.getString("format")) }
        onMain {
            Downloads.start(files)
            call.resolve()
        }
    }

    @PluginMethod
    fun cancelDownloads(call: PluginCall) = onMain {
        Downloads.cancel(call.strings("ids").toSet())
        call.resolve()
    }

    @PluginMethod
    fun removeDownloads(call: PluginCall) = onMain {
        Downloads.remove(call.strings("ids").toSet())
        call.resolve()
    }

    @PluginMethod
    fun downloads(call: PluginCall) = onMain {
        val files = JSObject()
        for ((id, file) in Downloads.files) files.put(id, JSObject().put("url", Uri.fromFile(file).toString()).put("bytes", file.length()))
        val active = JSObject()
        for ((id, share) in Downloads.progress) active.put(id, share)
        call.resolve(JSObject().put("files", files).put("active", active))
    }

    private fun PluginCall.strings(name: String): List<String> = (getArray(name) ?: JSArray()).toList<String>()

    private fun PluginCall.objects(name: String): List<JSONObject> =
        (getArray(name) ?: JSArray()).let { array -> List(array.length(), array::getJSONObject) }
}

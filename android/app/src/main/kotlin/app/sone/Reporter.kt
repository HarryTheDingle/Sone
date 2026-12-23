package app.sone

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.abs
import kotlin.math.min

/**
 * Tells the website what's been listened to, and where each audiobook is up to. It's done here
 * rather than in the app's pages, because those can be closed while music plays. Only used on the main thread.
 */
object Reporter {
    /** A song counts as played after this many seconds, or half of a shorter song. */
    private const val COUNTS_AFTER = 30.0

    /** Bigger jumps between time updates are seeks, not listening. */
    private const val MAX_STEP = 5.0
    private const val PLACE_EVERY = 15.0

    private class Listen(val song: Song, var lastTime: Double) {
        val id = UUID.randomUUID().toString()
        var duration = 0.0
        var seconds = 0.0
        var saved = 0.0
        var counts = false
        var placeSavedAt = lastTime
    }

    private var listen: Listen? = null
    private var isSending = false
    private val store = kept("listening")

    /** Where each audiobook is up to on this phone, by album. */
    val places get() = JSONObject(store.getString("places", null) ?: "{}")

    fun started(song: Song, time: Double) {
        save()
        listen = Listen(song, time)
    }

    fun tick(time: Double, duration: Double) {
        val now = listen ?: return
        val step = time - now.lastTime
        now.lastTime = time
        now.duration = duration
        if (step > 0 && step < MAX_STEP) now.seconds += step
        if (!now.counts && duration > 0 && now.seconds >= min(COUNTS_AFTER, duration / 2)) {
            now.counts = true
            savePlay(now)
        }
        if (now.song.isBook && time >= 2 && abs(time - now.placeSavedAt) >= PLACE_EVERY) savePlace(now)
    }

    /** Called whenever playing stops or moves on, so nothing is lost if the app is closed. */
    fun save() {
        val now = listen ?: return
        savePlay(now)
        savePlace(now)
    }

    private fun savePlay(now: Listen) {
        if (!now.counts || now.saved == now.seconds) return
        now.saved = now.seconds
        put("/api/me/plays/${now.id}", "play-${now.id}", JSONObject().put("trackId", now.song.trackId).put("seconds", now.seconds))
    }

    private fun savePlace(now: Listen) {
        if (!now.song.isBook || now.lastTime < 2 || now.lastTime == now.placeSavedAt) return
        now.placeSavedAt = now.lastTime
        val place = JSONObject()
            .put("albumId", now.song.albumId).put("trackId", now.song.trackId)
            .put("time", now.lastTime).put("duration", now.duration)
        val here = JSONObject(place.toString()).put("updatedAt", System.currentTimeMillis())
        store.edit().putString("places", places.put(now.song.albumId, here).toString()).apply()
        put("/api/me/progress", "place-${now.song.albumId}", place)
    }

    /** Clears one person's listening, so it isn't sent as someone else's. */
    fun forget() {
        listen = null
        store.edit().clear().apply()
    }

    /** What hasn't reached the website yet: an address and what to send there, by name. */
    private val waiting get() = JSONObject(store.getString("waiting", null) ?: "{}")

    /** Anything that can't be sent now is kept, and sent the next time there's a connection. */
    private fun put(path: String, name: String, body: JSONObject) {
        val entry = JSONArray().put(path).put(body.toString())
        store.edit().putString("waiting", waiting.put(name, entry).toString()).apply()
        flush()
    }

    fun flush() {
        val waiting = waiting
        if (isSending || !waiting.keys().hasNext()) return
        val name = waiting.keys().next()
        val entry = waiting.getJSONArray(name)
        isSending = true
        inBackground {
            val isDone = try {
                Server.send("PUT", entry.getString(0), entry.getString(1)).status < 500
            } catch (error: Refused) {
                false
            }
            onMain { sent(name, entry, isDone) }
        }
    }

    private fun sent(name: String, entry: JSONArray, isDone: Boolean) {
        isSending = false
        if (!isDone) return
        // A newer version may have been added while this one was on its way.
        val waiting = waiting
        if (waiting.optJSONArray(name)?.toString() == entry.toString()) {
            waiting.remove(name)
            store.edit().putString("waiting", waiting.toString()).apply()
        }
        flush()
    }
}

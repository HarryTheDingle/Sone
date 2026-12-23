package app.sone

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import androidx.annotation.OptIn
import androidx.core.graphics.scale
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Album covers, kept on the phone so they're there straight away and without a connection. */
object Covers {
    /** Big enough for the full-screen player. */
    private const val MAX_SIZE = 1000

    private val folder = File(app.cacheDir, "Covers").apply { mkdirs() }
    private val shown = LruCache<String, Bitmap>(6)

    /** Who's waiting for each address, so a cover shown in several places is only fetched once. */
    private val waiting = mutableMapOf<String, MutableList<(File?) -> Unit>>()

    /** Tries each address in order until one gives a picture. Asks and answers on the main thread. */
    fun find(addresses: List<String>, done: (File?) -> Unit) {
        val known = addresses.map(::place).firstOrNull { it.exists() }
        if (known != null) return done(known)
        val address = addresses.firstOrNull() ?: return done(null)
        fetch(address) { file -> if (file != null) done(file) else find(addresses.drop(1), done) }
    }

    fun load(addresses: List<String>, done: (Bitmap?) -> Unit) = find(addresses) { file ->
        if (file == null) return@find done(null)
        shown[file.path]?.let { return@find done(it) }
        inBackground {
            val picture = BitmapFactory.decodeFile(file.path)
            onMain {
                if (picture != null) shown.put(file.path, picture)
                done(picture)
            }
        }
    }

    private fun place(address: String): File {
        val name = MessageDigest.getInstance("SHA-256").digest(address.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(folder, "$name.jpg")
    }

    private fun fetch(address: String, done: (File?) -> Unit) {
        waiting[address]?.let {
            it += done
            return
        }
        waiting[address] = mutableListOf(done)
        inBackground {
            val file = try {
                download(address)?.let { keep(it, place(address)) }
            } catch (error: IOException) {
                null
            }
            onMain { waiting.remove(address)?.forEach { it(file) } }
        }
    }

    private fun download(address: String): ByteArray? {
        val link = Server.link(address)
        val connection = URL(link.url).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        for ((name, value) in link.headers) connection.setRequestProperty(name, value)
        try {
            return if (connection.responseCode == 200) connection.inputStream.use { it.readBytes() } else null
        } finally {
            connection.disconnect()
        }
    }

    private fun keep(data: ByteArray, file: File): File? {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, size)
        val longest = max(size.outWidth, size.outHeight)
        if (longest <= 0) return null
        // Read at a half or a quarter first, so a huge picture doesn't use up the phone's memory.
        val options = BitmapFactory.Options().apply { inSampleSize = Integer.highestOneBit(max(1, longest / MAX_SIZE)) }
        val picture = BitmapFactory.decodeByteArray(data, 0, data.size, options) ?: return null
        val shrink = min(1f, MAX_SIZE.toFloat() / max(picture.width, picture.height))
        val small = picture.scale((picture.width * shrink).roundToInt(), (picture.height * shrink).roundToInt())
        val part = File.createTempFile("cover", null, folder)
        part.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        return if (part.renameTo(file)) file else null
    }

    /** The cover's strongest colour as #rrggbb, or null when it's close to grey. */
    fun tint(picture: Bitmap): String? {
        val side = 28
        val pixels = IntArray(side * side)
        picture.scale(side, side).getPixels(pixels, 0, side, 0, 0, side, side)

        // Vivid pixels vote for their hue. The winning hue's average is the tint.
        val votes = Array(12) { DoubleArray(4) }
        for (pixel in pixels) {
            val red = (pixel shr 16 and 255).toDouble()
            val green = (pixel shr 8 and 255).toDouble()
            val blue = (pixel and 255).toDouble()
            val high = maxOf(red, green, blue)
            val spread = high - minOf(red, green, blue)
            if (high <= 40 || spread <= 24) continue
            var hue = when (high) {
                red -> (green - blue) / spread
                green -> (blue - red) / spread + 2
                else -> (red - green) / spread + 4
            }
            if (hue < 0) hue += 6
            val vote = votes[min(11, (hue * 2).toInt())]
            vote[0] += spread
            vote[1] += red * spread
            vote[2] += green * spread
            vote[3] += blue * spread
        }
        val best = votes.maxBy { it[0] }
        if (best[0] <= 1500) return null
        return "#%02x%02x%02x".format((best[1] / best[0]).toInt(), (best[2] / best[0]).toInt(), (best[3] / best[0]).toInt())
    }

    /** Stands for a cover in what the lock screen is told, until [Loader] finds it. */
    fun uri(art: List<String>): Uri =
        Uri.Builder().scheme("sone").authority("cover").apply { art.forEach { appendQueryParameter("art", it) } }.build()

    /** Finds covers for the lock screen and the notification. */
    @OptIn(UnstableApi::class)
    class Loader : BitmapLoader {
        override fun supportsMimeType(mimeType: String) = mimeType.startsWith("image/")

        override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> =
            SettableFuture.create<Bitmap>().also { it.answer(BitmapFactory.decodeByteArray(data, 0, data.size)) }

        override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> =
            SettableFuture.create<Bitmap>().also { answer -> onMain { load(uri.getQueryParameters("art")) { answer.answer(it) } } }

        private fun SettableFuture<Bitmap>.answer(picture: Bitmap?) {
            if (picture != null) set(picture) else setException(IOException("No cover"))
        }
    }
}

package app.sone

import android.app.DownloadManager
import android.net.Uri
import java.io.File

/** Songs saved on the phone. Android does the downloading, so it carries on when the app is closed. */
object Downloads {
    class Wanted(val id: String, val path: String, val format: String)

    /** What Android says about a download. */
    private class Report(val status: Int, val share: Double)

    private const val CHECK_EVERY = 700L

    var onChange: ((id: String, change: Map<String, Any>) -> Unit)? = null

    val progress = mutableMapOf<String, Double>()

    private val folder = File(app.getExternalFilesDir(null) ?: app.filesDir, "Music").apply { mkdirs() }
    private val manager = app.getSystemService(DownloadManager::class.java)

    /** The song and format of each of Android's downloads, by its number. */
    private val running = kept("downloads")
    private val toStart = ArrayDeque<Wanted>()
    private var isStarting = false
    private var isWatching = false

    /** Picks up downloads that carried on while the app was closed. */
    fun resume() {
        for (name in running.all.values) progress.putIfAbsent(name.toString().substringBefore("|"), 0.0)
        watch()
    }

    val files: Map<String, File>
        get() = folder.listFiles().orEmpty().filter { it.extension != "part" }.associateBy { it.nameWithoutExtension }

    fun file(id: String, format: String): File? = place(id, format).takeIf { it.exists() }

    private fun place(id: String, format: String) = File(folder, "$id.${format.lowercase()}")
    private fun part(id: String) = File(folder, "$id.part")

    fun start(wanted: List<Wanted>) {
        for (file in wanted) {
            if (file.id in progress || file(file.id, file.format) != null) continue
            progress[file.id] = 0.0
            toStart += file
        }
        startNext()
    }

    /** Links are asked for one at a time, to stay within TorBox's limits. */
    private fun startNext() {
        if (isStarting) return
        val file = toStart.removeFirstOrNull() ?: return
        isStarting = true
        inBackground {
            val link = try {
                Server.link(file.path)
            } catch (error: Refused) {
                null
            }
            onMain {
                isStarting = false
                // It may have been cancelled in the meantime.
                if (file.id in progress) {
                    if (link != null) begin(file, link) else fail(file.id)
                }
                startNext()
            }
        }
    }

    private fun begin(file: Wanted, link: Server.Link) {
        part(file.id).delete()
        val request = DownloadManager.Request(Uri.parse(link.url))
            .setDestinationUri(Uri.fromFile(part(file.id)))
            // The app shows how it's going itself.
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_HIDDEN)
        for ((name, value) in link.headers) request.addRequestHeader(name, value)
        val number = manager.enqueue(request)
        running.edit().putString(number.toString(), "${file.id}|${file.format}").apply()
        watch()
    }

    fun cancel(ids: Set<String>) {
        toStart.removeAll { it.id in ids }
        progress -= ids
        for ((number, name) in running.all) {
            if (name.toString().substringBefore("|") in ids) forget(number)
        }
    }

    fun remove(ids: Set<String>) {
        cancel(ids)
        for ((id, file) in files) if (id in ids) file.delete()
    }

    private fun forget(number: String) {
        running.edit().remove(number).apply()
        manager.remove(number.toLong())
    }

    private fun fail(id: String) {
        progress.remove(id)
        onChange?.invoke(id, mapOf("failed" to true))
    }

    /** Android doesn't say how a download is getting on, so it's asked for as long as there are any. */
    private fun watch() {
        if (isWatching || running.all.isEmpty()) return
        isWatching = true
        val numbers = running.all.keys.toList()
        inBackground {
            val reports = ask(numbers)
            onMain {
                for (number in numbers) handle(number, reports[number])
                isWatching = false
                if (running.all.isNotEmpty()) onMainAfter(CHECK_EVERY, ::watch)
            }
        }
    }

    private fun ask(numbers: List<String>): Map<String, Report> {
        val found = mutableMapOf<String, Report>()
        manager.query(DownloadManager.Query().setFilterById(*numbers.map(String::toLong).toLongArray()))?.use { rows ->
            val number = rows.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
            val status = rows.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
            val got = rows.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
            val total = rows.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
            while (rows.moveToNext()) {
                val size = rows.getLong(total)
                found[rows.getString(number)] = Report(rows.getInt(status), if (size > 0) rows.getLong(got).toDouble() / size else 0.0)
            }
        }
        return found
    }

    private fun handle(number: String, report: Report?) {
        // It may have been cancelled while Android was being asked.
        val (id, format) = running.getString(number, null)?.split("|") ?: return
        when {
            report?.status == DownloadManager.STATUS_SUCCESSFUL -> {
                val isKept = part(id).renameTo(place(id, format))
                forget(number)
                if (!isKept) return fail(id)
                progress.remove(id)
                onChange?.invoke(id, mapOf("done" to true))
            }
            report == null || report.status == DownloadManager.STATUS_FAILED -> {
                forget(number)
                fail(id)
            }
            report.share - (progress[id] ?: 0.0) >= 0.02 -> {
                progress[id] = report.share
                onChange?.invoke(id, mapOf("progress" to report.share))
            }
        }
    }
}

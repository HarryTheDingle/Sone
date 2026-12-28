package app.sone

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Why the website couldn't be asked something. The codes are the ones in src/app/native.ts. */
class Refused(val code: String, message: String) : IOException(message)

/**
 * The website the app gets its library from. Cloudflare Access guards it, and lets
 * requests through that carry the token it gave when the person signed in.
 */
object Server {
    class Answer(val status: Int, val body: String, val location: String?)

    /** Where a song can be fetched from, with any headers it needs. */
    class Link(val url: String, val headers: Map<String, String> = emptyMap())

    private class Found(val link: Link, val expires: Long)

    const val BASE = BuildConfig.SONE_SERVER
    private const val LINK_LASTS = 60 * 60 * 1000L

    var onSignedOut: (() -> Unit)? = null

    private val store = kept("sign-in")
    private val links = ConcurrentHashMap<String, Found>()

    @Volatile
    private var token: String? = store.getString("token", null)

    val host: String = URL(BASE).host

    /** The website lets anyone in when it runs on this computer for development, and so does the app. */
    val isSignedIn get() = token != null || host == "localhost"

    fun signIn(token: String?) {
        this.token = token
        links.clear()
        store.edit().putString("token", token).apply()
    }

    /** Signs in with a Lumen (Stremio) email and password via /api/auth/login. */
    fun login(email: String, password: String): Pair<Boolean, String?> {
        val url = address("/api/auth/login")
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 25_000
            connection.instanceFollowRedirects = false
            connection.doOutput = true
            connection.setRequestProperty("Origin", BASE)
            connection.setRequestProperty("Content-Type", "application/json")
            val payload = org.json.JSONObject().put("email", email).put("password", password).toString()
            connection.outputStream.use { it.write(payload.toByteArray()) }
            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { org.json.JSONObject(text) } catch (_: Exception) { org.json.JSONObject() }
            val token = json.optString("token", "")
            if (status == 200 && token.isNotEmpty()) {
                signIn(token)
                return Pair(true, null)
            }
            val error = json.optString("error", "").ifEmpty { "Incorrect Lumen email or password." }
            return Pair(false, error)
        } catch (_: IOException) {
            return Pair(false, "Couldn't reach the server. Check your connection.")
        } finally {
            connection.disconnect()
        }
    }

    private val authHeaders
        get() = token?.let { mapOf("Authorization" to "Stremio $it", "cf-access-token" to it) } ?: emptyMap()

    /** Calls the website and waits for its answer, so never on the main thread. */
    fun send(method: String, path: String, body: String? = null): Answer {
        val url = address(path)
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = 25_000
            // Redirects are read, not followed: one leads to a song, or to the sign-in page.
            connection.instanceFollowRedirects = false
            for ((name, value) in authHeaders) connection.setRequestProperty(name, value)
            if (method != "GET") connection.setRequestProperty("Origin", BASE)
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = connection.responseCode
            val location = connection.getHeaderField("Location")?.let { URL(url, it) }
            if (status == 401 || location?.host?.endsWith(".cloudflareaccess.com") == true) {
                onMain { onSignedOut?.invoke() }
                throw Refused("SIGNED_OUT", "Signed out")
            }
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            return Answer(status, stream?.bufferedReader()?.use { it.readText() } ?: "", location?.toString())
        } catch (error: Refused) {
            throw error
        } catch (error: IOException) {
            throw Refused("OFFLINE", "No connection")
        } finally {
            connection.disconnect()
        }
    }

    /** The token must never go to another site, so only paths on ours are accepted. */
    private fun address(path: String): URL {
        if (path.startsWith("/") && !path.startsWith("//")) {
            val url = URL(BASE + path)
            if (url.host == host) return url
        }
        throw Refused("UNEXPECTED", "Not a page on the website")
    }

    /** Finds where a song or picture is. TorBox files are behind a temporary link, which is reused for an hour. */
    fun link(path: String): Link {
        if (!path.startsWith("/")) return Link(path)
        // The website passes these through itself, so they need the token.
        if (path.startsWith("/api/easynews/")) return Link(address(path).toString(), authHeaders)
        links[path]?.let { if (it.expires > System.currentTimeMillis()) return it.link }
        val location = send("GET", path).location ?: throw Refused("UNEXPECTED", "Unexpected answer")
        return Link(location).also { links[path] = Found(it, System.currentTimeMillis() + LINK_LASTS) }
    }

    /** Has a link found again, for when one has stopped working. */
    fun forgetLink(path: String) {
        links.remove(path)
    }
}

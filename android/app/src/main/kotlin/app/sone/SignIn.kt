package app.sone

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.net.Uri
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/** Shows Cloudflare's sign-in page, and hands back the token it leaves once the person is through. */
@SuppressLint("SetJavaScriptEnabled")
class SignIn(activity: Activity, private var done: ((String?) -> Unit)?) : Dialog(activity, android.R.style.Theme_DeviceDefault_NoActionBar) {
    private val web = WebView(activity)

    init {
        val cancel = Button(activity, null, android.R.attr.borderlessButtonStyle).apply {
            text = "Cancel"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setOnClickListener { finish(null) }
        }
        val page = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(11, 8, 18))
            addView(cancel, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { gravity = Gravity.START })
            addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
            val edges = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(page)
        setOnCancelListener { finish(null) }

        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun onPageCommitVisible(view: WebView, url: String) = lookForToken(url)
            override fun onPageFinished(view: WebView, url: String) = lookForToken(url)
        }
        web.loadUrl("${Server.BASE}/api/profile")
    }

    /** Only the website itself comes after signing in, so reaching it means the cookie is there. */
    private fun lookForToken(address: String) {
        val url = Uri.parse(address)
        if (url.host != Server.host || url.path.orEmpty().startsWith("/cdn-cgi/")) return
        val cookies = CookieManager.getInstance().getCookie(Server.BASE).orEmpty().split("; ")
        cookies.firstOrNull { it.startsWith("CF_Authorization=") }?.let { finish(it.substringAfter("=")) }
    }

    private fun finish(token: String?) {
        val done = done ?: return
        this.done = null
        done(token)
        dismiss()
        // This is often called by the page itself, so it's let finish first.
        onMain(web::destroy)
    }

    companion object {
        /** Forgets the sign-in page's cookies, so the next person has to sign in themselves. */
        fun forget(done: () -> Unit) = CookieManager.getInstance().removeAllCookies { done() }
    }
}

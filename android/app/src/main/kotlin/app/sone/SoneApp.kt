package app.sone

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import java.util.concurrent.Executors

/** The running app. Set before anything else starts. */
lateinit var app: Application
    private set

class SoneApp : Application() {
    override fun onCreate() {
        super.onCreate()
        app = this
    }
}

private val main = Handler(Looper.getMainLooper())
private val workers = Executors.newFixedThreadPool(6)

fun onMain(work: () -> Unit) {
    main.post(work)
}

fun onMainAfter(milliseconds: Long, work: () -> Unit) {
    main.postDelayed(work, milliseconds)
}

fun inBackground(work: () -> Unit) {
    workers.execute(work)
}

/** Small things kept on the phone. Android's backup leaves them out. */
fun kept(name: String): SharedPreferences = app.getSharedPreferences(name, Context.MODE_PRIVATE)

package app.dailyup.focus
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.view.View
import android.widget.ImageView
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

// Écran de blocage : aucun passage possible ; seul retour vers DailyUp (la pause d'urgence se lance depuis DailyUp).
class BlockActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val bg = FocusState.color(this, "bg", "#121212"); val fg = FocusState.color(this, "text", "#ECE8E1")
        val dim = FocusState.color(this, "dim", "#B8B2A7"); val accent = FocusState.color(this, "accent", "#C8814A")
        fun light(x: Int) = (Color.red(x) * 299 + Color.green(x) * 587 + Color.blue(x) * 114) / 1000 > 140
        val d = resources.displayMetrics.density
        fun dp(n: Int) = (n * d).toInt()
        fun line(t: String, size: Float, color: Int, top: Int) = TextView(this).apply { text = t; textSize = size; gravity = Gravity.CENTER; setTextColor(color); setPadding(0, dp(top), 0, 0) }
        val icon = ImageView(this).apply { setImageDrawable(packageManager.getApplicationIcon(packageName)) }
        val title = line("Session en cours", 28f, fg, 24).apply { typeface = Typeface.SERIF }
        val sub = line("Cette application est bloquée le temps de ton travail.", 16f, dim, 12)
        val back = Button(this).apply { text = "Retourner à ma session"; textSize = 16f; isAllCaps = false; stateListAnimator = null
            setTextColor(if (light(accent)) Color.BLACK else Color.WHITE)
            background = GradientDrawable().apply { setColor(accent); cornerRadius = 14 * d }
            setOnClickListener { launchApp(); finish() } }
        window.statusBarColor = bg; window.navigationBarColor = bg
        if (light(bg)) window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setBackgroundColor(bg); setPadding(dp(32), dp(32), dp(32), dp(32))
            addView(icon, LinearLayout.LayoutParams(dp(96), dp(96))); addView(title); addView(sub)
            addView(back, LinearLayout.LayoutParams(-1, dp(52)).apply { topMargin = dp(40) })
        })
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }   // singleTask : garder l'app visée à jour
    private fun launchApp() = startActivity(packageManager.getLaunchIntentForPackage(packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    @Deprecated("") override fun onBackPressed() { launchApp(); finish() }
}

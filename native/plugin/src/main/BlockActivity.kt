package app.dailyup.focus
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

// Écran de blocage : aucun passage possible ; seul retour vers DailyUp (la pause d'urgence se lance depuis DailyUp).
class BlockActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val tv = TextView(this).apply { text = "Appli bloquée pendant ta session de travail."; textSize = 20f; setPadding(48, 96, 48, 48) }
        val back = Button(this).apply { text = "Retourner à ma session"; setOnClickListener { launchApp(); finish() } }
        setContentView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(tv); addView(back) })
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }   // singleTask : garder l'app visée à jour
    private fun launchApp() = startActivity(packageManager.getLaunchIntentForPackage(packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    @Deprecated("") override fun onBackPressed() { launchApp(); finish() }
}

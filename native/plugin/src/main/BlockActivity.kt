package app.dailyup.focus
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.CountDownTimer
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

// Écran de friction : rappel de la session ; « Continuer quand même » après 10 s (limité à 3 passages par session) ; retour à DailyUp à tout moment.
class BlockActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val tv = TextView(this).apply { text = "Tu es en session de travail.\nRetourne à DailyUp ?"; textSize = 20f; setPadding(48, 96, 48, 48) }
        val back = Button(this).apply { text = "Retourner à ma session"; setOnClickListener { launchApp(); finish() } }
        val go = Button(this).apply { isEnabled = false; text = "Continuer quand même (10 s)" }
        if (FocusState.passes(this@BlockActivity) >= 3) go.visibility = android.view.View.GONE
        go.setOnClickListener { FocusState.addPass(this@BlockActivity, intent.getStringExtra("pkg") ?: "", 5 * 60_000L); finish() }   // 5 min de répit pour cette app
        object : CountDownTimer(10_000, 1000) {
            override fun onTick(ms: Long) { go.text = "Continuer quand même (${ms / 1000 + 1} s)" }
            override fun onFinish() { go.text = "Continuer quand même"; go.isEnabled = true }
        }.start()
        setContentView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(tv); addView(back); addView(go) })
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); intent = i }   // singleTask : garder l'app visée à jour
    private fun launchApp() = startActivity(packageManager.getLaunchIntentForPackage(packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    @Deprecated("") override fun onBackPressed() { launchApp(); finish() }
}

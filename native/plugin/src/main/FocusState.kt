package app.dailyup.focus
import android.content.Context

// État du Focus partagé entre le plugin et le service d'accessibilité (SharedPreferences, dans l'appareil seulement).
object FocusState {
    private fun p(c: Context) = c.getSharedPreferences("dailyup_focus", Context.MODE_PRIVATE)
    fun active(c: Context) = p(c).getBoolean("active", false) && System.currentTimeMillis() > p(c).getLong("pausedUntil", 0)
    fun set(c: Context, on: Boolean, allowed: Set<String>) {
        val e = p(c).edit()
        p(c).all.keys.filter { it.startsWith("pass_") }.forEach { e.remove(it) }
        e.putBoolean("active", on).putStringSet("allowed", allowed).putInt("passes", 0).putLong("pausedUntil", 0).apply()
    }
    fun setTheme(c: Context, t: org.json.JSONObject?) {
        val e = p(c).edit()
        listOf("bg", "text", "dim", "accent").forEach { k -> e.putString("c_$k", t?.optString(k, "") ?: "") }
        e.apply()
    }
    fun color(c: Context, key: String, def: String) = android.graphics.Color.parseColor(p(c).getString("c_$key", "")?.takeIf { it.startsWith("#") } ?: def)
    fun passed(c: Context, pkg: String) = System.currentTimeMillis() < p(c).getLong("pass_$pkg", 0)
    fun allowed(c: Context): Set<String> = p(c).getStringSet("allowed", emptySet()) ?: emptySet()
    fun pause(c: Context, minutes: Int) = p(c).edit().putLong("pausedUntil", System.currentTimeMillis() + minutes * 60_000L).apply()
    fun passes(c: Context) = p(c).getInt("passes", 0)
    fun addPass(c: Context, pkg: String, allowedForMs: Long) = p(c).edit().putInt("passes", passes(c) + 1).putLong("pass_$pkg", System.currentTimeMillis() + allowedForMs).apply()
}

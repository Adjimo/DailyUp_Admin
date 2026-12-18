package app.dailyup.focus
import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import android.provider.Telephony
import android.telecom.TelecomManager
import android.view.accessibility.AccessibilityEvent

// Détecte l'app au premier plan ; si elle n'est pas autorisée pendant un Focus actif, affiche l'écran de friction. Ne lit AUCUN contenu.
class FocusAccessibilityService : AccessibilityService() {
    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = e.packageName?.toString() ?: return
        if (!FocusState.active(this) || pkg == packageName || pkg in allowedWithCompanions() || pkg in ALWAYS || FocusState.passed(this, pkg) || pkg == home || isSystemEssential(pkg)) return
        startActivity(Intent(this, BlockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("pkg", pkg))
    }
    // Certaines apps ouvrent leurs écrans dans une AUTRE app du système (Gemini : assistant, micro et connexion passent par l'app Google et Google Play services).
    // Si l'une des apps d'une famille est autorisée, ses compagnons le sont aussi, sinon l'app « marche pas trop » (écran de friction en plein usage).
    private fun allowedWithCompanions(): Set<String> {
        val a = FocusState.allowed(this)
        return a + FAMILIES.filter { f -> f.any { it in a } }.flatten()
    }
    private val home: String? by lazy { packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName }
    // Clavier, téléphone et SMS réellement utilisés sur cet appareil (Samsung, etc.), relus à chaque fois car ils peuvent changer.
    private fun isSystemEssential(pkg: String) =
        pkg == Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/') ||
        pkg == getSystemService(TelecomManager::class.java)?.defaultDialerPackage ||
        pkg == Telephony.Sms.getDefaultSmsPackage(this)
    override fun onInterrupt() {}
    companion object {
        val FAMILIES: List<Set<String>> = listOf(
            setOf("com.google.android.apps.bard", "com.google.android.googlequicksearchbox", "com.google.android.apps.googleassistant", "com.google.android.gms", "com.google.android.tts"),
            // Navigateur Chrome : connexion Google, gestionnaire de mots de passe et saisie automatique passent par Google Play services ; liste des téléchargements.
            setOf("com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary", "com.google.android.gms", "com.android.providers.downloads.ui")
        )
        val ALWAYS = setOf("com.google.android.documentsui", "com.android.documentsui", "com.google.android.providers.media.module", "com.android.providers.media.module", "com.android.systemui", "com.android.dialer", "com.google.android.dialer", "com.android.mms", "com.google.android.apps.messaging", "com.google.android.apps.maps", "com.android.emergency", "com.android.settings", "com.samsung.android.incallui", "com.android.incallui", "android", "com.android.intentresolver", "com.android.permissioncontroller", "com.google.android.permissioncontroller")
    }
}

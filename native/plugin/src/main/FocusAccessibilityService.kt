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
        if (!FocusState.active(this) || pkg == packageName || pkg in FocusState.allowed(this) || pkg in ALWAYS || FocusState.passed(this, pkg) || pkg == home || isSystemEssential(pkg)) return
        startActivity(Intent(this, BlockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("pkg", pkg))
    }
    private val home: String? by lazy { packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName }
    // Clavier, téléphone et SMS réellement utilisés sur cet appareil (Samsung, etc.), relus à chaque fois car ils peuvent changer.
    private fun isSystemEssential(pkg: String) =
        pkg == Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/') ||
        pkg == getSystemService(TelecomManager::class.java)?.defaultDialerPackage ||
        pkg == Telephony.Sms.getDefaultSmsPackage(this)
    override fun onInterrupt() {}
    companion object { val ALWAYS = setOf("com.android.systemui", "com.android.dialer", "com.google.android.dialer", "com.android.mms", "com.google.android.apps.messaging", "com.google.android.apps.maps", "com.android.emergency", "com.android.settings", "com.samsung.android.incallui", "com.android.incallui", "android", "com.android.intentresolver", "com.android.permissioncontroller", "com.google.android.permissioncontroller") }
}

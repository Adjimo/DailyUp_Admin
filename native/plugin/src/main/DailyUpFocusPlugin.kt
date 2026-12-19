package app.dailyup.focus
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import androidx.activity.result.ActivityResult
import com.getcapacitor.*
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "DailyUpFocus")
class DailyUpFocusPlugin : Plugin() {
    private fun serviceOn(): Boolean {
        val s = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val me = ComponentName(context, FocusAccessibilityService::class.java)
        return s.split(':').any { ComponentName.unflattenFromString(it) == me }   // accepte la forme courte et la forme longue
    }
    // Ouvre les réglages d'accessibilité : c'est l'utilisateur qui active le service (jamais de contournement).
    @PluginMethod fun requestPermission(call: PluginCall) {
        if (serviceOn()) { call.resolve(JSObject().put("granted", true)); return }
        startActivityForResult(call, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), "afterSettings")
    }
    @ActivityCallback private fun afterSettings(call: PluginCall?, result: ActivityResult) { call?.resolve(JSObject().put("granted", serviceOn())) }
    @PluginMethod fun listApps(call: PluginCall) {   // apps lançables, pour choisir les exceptions
        val pm = context.packageManager
        val arr = JSArray()
        pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).forEach {
            arr.put(JSObject().put("id", it.activityInfo.packageName).put("name", it.loadLabel(pm).toString())) }
        call.resolve(JSObject().put("apps", arr))
    }
    // Icône du lanceur selon la palette : appliquée quand l'app passe en arrière-plan (certains lanceurs la ferment sinon).
    private var icon: String? = null
    @PluginMethod fun setIcon(call: PluginCall) { icon = call.getString("palette"); call.resolve() }
    override fun handleOnStop() {
        super.handleOnStop()
        val wanted = icon ?: return
        val pm = context.packageManager
        val all = listOf("cuivre", "ocean", "foret", "amethyste", "rose", "lagon")
        if (wanted !in all) return
        fun set(p: String, state: Int) {
            val c = ComponentName(context.packageName, "${context.packageName}.Icon_$p")
            if (pm.getComponentEnabledSetting(c) != state) pm.setComponentEnabledSetting(c, state, PackageManager.DONT_KILL_APP)
        }
        try {
            set(wanted, PackageManager.COMPONENT_ENABLED_STATE_ENABLED)   // d'abord activer : il reste toujours une icône
            all.filter { it != wanted }.forEach { set(it, PackageManager.COMPONENT_ENABLED_STATE_DISABLED) }
        } catch (e: IllegalArgumentException) { /* APK sans alias */ }
    }
    @PluginMethod fun start(call: PluginCall) {
        if (!serviceOn()) { call.reject("permission"); return }
        val allowed = mutableSetOf<String>(); call.getArray("allowed")?.toList<String>()?.let { allowed.addAll(it) }
        FocusState.setTheme(context, call.getObject("theme")); FocusState.set(context, true, allowed); call.resolve()
    }
    // Export de données : enregistre le fichier dans le dossier Téléchargements du téléphone (Android 10+ : aucune permission nécessaire).
    @PluginMethod fun saveToDownloads(call: PluginCall) {
        val text = call.getString("text")
        if (text == null) { call.reject("empty"); return }
        if (android.os.Build.VERSION.SDK_INT < 29) { call.reject("old-android"); return }
        try {
            val name = (call.getString("name") ?: "dailyup-backup.json").replace(Regex("[^A-Za-z0-9._-]"), "_")
            val values = android.content.ContentValues()
            values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name)
            values.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/json")
            values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
            val uri = context.contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            if (uri == null) { call.reject("insert"); return }
            val out = context.contentResolver.openOutputStream(uri)
            if (out == null) { call.reject("stream"); return }
            out.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            call.resolve(JSObject().put("path", "Téléchargements/" + name))
        } catch (e: Exception) { call.reject(e.message ?: "save") }
    }
    // Export de données : écrit le fichier dans le cache de l'app puis ouvre le menu de partage du téléphone (Enregistrer dans Fichiers / Drive, envoyer…).
    @PluginMethod fun shareFile(call: PluginCall) {
        val text = call.getString("text")
        if (text == null) { call.reject("empty"); return }
        try {
            val name = (call.getString("name") ?: "dailyup-backup.json").replace(Regex("[^A-Za-z0-9._-]"), "_")
            val dir = java.io.File(context.cacheDir, "exports"); dir.mkdirs()
            val f = java.io.File(dir, name); f.writeText(text, Charsets.UTF_8)
            val uri = androidx.core.content.FileProvider.getUriForFile(context, "app.dailyup.focus.share", f)
            val send = Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_SUBJECT, name)
            send.clipData = android.content.ClipData.newRawUri("", uri)
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val chooser = Intent.createChooser(send, "Enregistrer la sauvegarde")
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(chooser)
            call.resolve()
        } catch (e: Exception) { call.reject(e.message ?: "share") }
    }
    @PluginMethod fun stop(call: PluginCall) { FocusState.set(context, false, emptySet()); call.resolve() }
    @PluginMethod fun emergencyPause(call: PluginCall) { FocusState.pause(context, call.getInt("minutes") ?: 5); call.resolve() }
}

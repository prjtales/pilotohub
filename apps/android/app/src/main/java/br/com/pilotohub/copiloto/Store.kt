package br.com.pilotohub.copiloto

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/** Guarda URL da API, token e a ultima configuracao do Copiloto (token cifrado no aparelho). */
class Store(context: Context) {
    private val prefs = EncryptedSharedPreferences.create(
        context,
        "pilotohub_secure",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    var apiUrl: String
        get() = prefs.getString("apiUrl", "http://10.0.2.2:3001") ?: "http://10.0.2.2:3001"
        set(v) = prefs.edit().putString("apiUrl", v.trim().trimEnd('/')).apply()

    var token: String?
        get() = prefs.getString("token", null)
        set(v) = prefs.edit().putString("token", v).apply()

    var params: CopilotParams?
        get() {
            if (!prefs.contains("costPerKm")) return null
            return CopilotParams(
                prefs.getFloat("costPerKm", 0f).toDouble(),
                prefs.getFloat("minPerKm", 0f).toDouble(),
                prefs.getFloat("minPerHour", 0f).toDouble(),
                prefs.getFloat("tol", 15f).toDouble(),
            )
        }
        set(v) {
            if (v == null) return
            prefs.edit()
                .putFloat("costPerKm", v.costPerKm.toFloat()).putFloat("minPerKm", v.minPerKm.toFloat())
                .putFloat("minPerHour", v.minPerHour.toFloat()).putFloat("tol", v.warnTolerancePct.toFloat()).apply()
        }

    var activeApps: Set<String>
        get() = prefs.getStringSet("apps", setOf("UBER", "99")) ?: setOf("UBER", "99")
        set(v) = prefs.edit().putStringSet("apps", v).apply()

    fun logout() = prefs.edit().remove("token").apply()
}

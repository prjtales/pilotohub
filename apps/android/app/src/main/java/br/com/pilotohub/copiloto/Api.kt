package br.com.pilotohub.copiloto

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class ApiException(val status: Int, override val message: String) : Exception(message)

/** Cliente minimo da API PilotoHub (login + configuracao do Copiloto). Chamar fora da thread principal. */
class Api(private val store: Store) {
    fun login(email: String, password: String) {
        val res = request("POST", "/auth/login", JSONObject().put("email", email).put("password", password), auth = false)
        store.token = res.getString("token")
    }

    /** Baixa minimos + custo/km e guarda no aparelho para uso offline. */
    fun syncConfig(): CopilotParams {
        val c = request("GET", "/copilot/config")
        val params = CopilotParams(
            costPerKm = c.optDouble("costPerKm", 0.0),
            minPerKm = c.getDouble("minPerKm"),
            minPerHour = c.getDouble("minPerHour"),
            warnTolerancePct = c.optDouble("warnTolerancePct", 15.0),
        )
        store.params = params
        val apps = c.optJSONArray("activeApps")
        if (apps != null) store.activeApps = (0 until apps.length()).map { apps.getString(it) }.toSet()
        return params
    }

    private fun request(method: String, path: String, body: JSONObject? = null, auth: Boolean = true): JSONObject {
        val conn = (URL(store.apiUrl + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 8000
            readTimeout = 8000
            if (auth) store.token?.let { setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                outputStream.use { it.write(body.toString().toByteArray()) }
            }
        }
        val status = conn.responseCode
        val text = (if (status in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.readText().orEmpty()
        if (status !in 200..299) {
            val msg = runCatching { JSONObject(text).optString("message") }.getOrNull().orEmpty()
            throw ApiException(status, msg.ifBlank { "Erro $status" })
        }
        return JSONObject(text)
    }
}

package br.com.pilotohub.copiloto

import android.app.Activity
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.concurrent.thread

/** Tela unica: login, sincronizar configuracao e atalho para ativar o servico de acessibilidade. */
class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var api: Api
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        api = Api(store)
        render()
    }

    override fun onResume() {
        super.onResume()
        if (::status.isInitialized) refreshStatus()
    }

    private fun render() {
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 64, 48, 48) }
        fun text(t: String, size: Float = 15f, bold: Boolean = false) = TextView(this).apply {
            text = t; textSize = size; if (bold) typeface = Typeface.DEFAULT_BOLD; setPadding(0, 12, 0, 12)
        }
        col.addView(text("PilotoHub Copiloto", 24f, true))
        col.addView(text("Lê a oferta de corrida na tela e mostra se vale a pena. Não aceita nem recusa corridas."))

        if (store.token == null) {
            val url = EditText(this).apply { hint = "URL da API"; setText(store.apiUrl); inputType = InputType.TYPE_TEXT_VARIATION_URI }
            val email = EditText(this).apply { hint = "E-mail"; inputType = InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS }
            val pass = EditText(this).apply { hint = "Senha"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
            val msg = text("")
            val btn = Button(this).apply { this.text = "Entrar" }
            btn.setOnClickListener {
                btn.isEnabled = false
                store.apiUrl = url.text.toString()
                thread {
                    val err = runCatching { api.login(email.text.toString().trim(), pass.text.toString()); api.syncConfig() }.exceptionOrNull()
                    runOnUiThread {
                        if (err == null) recreate() else { msg.text = err.message ?: "Falha ao entrar"; btn.isEnabled = true }
                    }
                }
            }
            listOf(url, email, pass, btn, msg).forEach(col::addView)
        } else {
            status = text("")
            col.addView(status)
            col.addView(Button(this).apply {
                text = "Sincronizar mínimos e custo/km"
                setOnClickListener {
                    thread {
                        val r = runCatching { api.syncConfig() }
                        runOnUiThread { refreshStatus(r.exceptionOrNull()?.message) }
                    }
                }
            })
            col.addView(Button(this).apply {
                text = "Ativar serviço de acessibilidade"
                setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
            })
            col.addView(Button(this).apply { text = "Sair"; setOnClickListener { store.logout(); recreate() } })
            col.addView(text("Em Acessibilidade, abra “PilotoHub Copiloto” e ative. O serviço só lê a tela dos apps Uber, 99, inDrive e iFood Entregador, e só quando você está com o app aberto.", 13f))
            refreshStatus()
        }
        setContentView(ScrollView(this).apply { addView(col, ViewGroup.LayoutParams(-1, -2)) })
    }

    private fun refreshStatus(error: String? = null) {
        val p = store.params
        status.text = error?.let { "Erro: $it" } ?: if (p == null) "Configuração ainda não sincronizada." else
            "Mínimo R$/km %.2f · R$/h %.2f · custo do carro R$ %.2f/km%s".format(
                java.util.Locale("pt", "BR"), p.minPerKm, p.minPerHour, p.costPerKm,
                if (p.costPerKm <= 0) "\n⚠ Configure o custo/km no portal (Veículo e custos)." else "",
            )
    }
}

package br.com.pilotohub.copiloto

import android.accessibilityservice.AccessibilityService
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.LinearLayout
import android.widget.TextView

/**
 * SOMENTE LE a tela do app do motorista e mostra um selo com o veredito (Boa / Atencao / Ruim).
 * Nunca clica, aceita, recusa nem executa gestos (o config do servico nao pede canPerformGestures).
 * Todo o calculo e local (usa a ultima configuracao sincronizada), entao responde em poucos ms.
 */
class CopilotService : AccessibilityService() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var store: Store
    private var overlay: LinearLayout? = null
    private var lastSignature = ""
    private var lastScan = 0L
    private val hide = Runnable { removeOverlay() }

    private val appByPackage = mapOf(
        "com.ubercab.driver" to "UBER",
        "com.app99.driver" to "99",
        "sinet.startup.inDriver" to "INDRIVE",
        "br.com.ifood.driver.app" to "IFOOD",
    )

    override fun onServiceConnected() {
        store = Store(this)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        val app = appByPackage[pkg] ?: return
        if (app !in store.activeApps) return
        val params = store.params ?: return // sem configuracao sincronizada: nao avalia

        // limita a frequencia: no maximo ~4 leituras por segundo
        val now = System.currentTimeMillis()
        if (now - lastScan < 250) return
        lastScan = now

        val root = rootInActiveWindow ?: return
        val offer = OfferParser.parse(OfferParser.collectTexts(root)) ?: return
        val sig = "${offer.amount}|${offer.km}|${offer.minutes}"
        if (sig == lastSignature && overlay != null) return
        lastSignature = sig

        show(RideEvaluator.evaluate(offer, params))
    }

    private fun show(r: RideEvaluation) {
        main.removeCallbacks(hide)
        removeOverlay()
        val (color, label) = when (r.verdict) {
            Verdict.BOA -> Color.parseColor("#16A34A") to "BOA"
            Verdict.ATENCAO -> Color.parseColor("#D97706") to "ATENÇÃO"
            Verdict.RUIM -> Color.parseColor("#DC2626") to "RUIM"
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(36, 24, 36, 24)
            background = GradientDrawable().apply { setColor(color); cornerRadius = 36f }
        }
        box.addView(TextView(this).apply {
            text = "$label  ·  R$ %.2f/km  ·  R$ %.0f/h".format(java.util.Locale("pt", "BR"), r.perKm, r.perHour)
            setTextColor(Color.WHITE); textSize = 16f; typeface = Typeface.DEFAULT_BOLD
        })
        box.addView(TextView(this).apply {
            text = "Lucro R$ %.2f (%.0f%%)".format(java.util.Locale("pt", "BR"), r.profit, r.profitPct)
            setTextColor(Color.WHITE); textSize = 13f
        })
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, // nao exige permissao extra de sobreposicao
            // nao captura toques nem foco: o motorista continua usando o app normalmente
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT,
        ).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = 120 }
        (getSystemService(WINDOW_SERVICE) as WindowManager).addView(box, lp)
        overlay = box
        main.postDelayed(hide, 12_000) // some sozinho
    }

    private fun removeOverlay() {
        overlay?.let { runCatching { (getSystemService(WINDOW_SERVICE) as WindowManager).removeView(it) } }
        overlay = null
    }

    override fun onInterrupt() = removeOverlay()
    override fun onDestroy() { removeOverlay(); super.onDestroy() }
}

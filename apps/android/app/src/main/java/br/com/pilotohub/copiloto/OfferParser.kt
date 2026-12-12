package br.com.pilotohub.copiloto

import android.view.accessibility.AccessibilityNodeInfo

/**
 * Extrai valor (R$), distancia (km) e tempo (min) dos textos visiveis na tela do app do motorista.
 * Heuristica por regex: os apps mudam o layout com frequencia, entao NAO dependemos de ids de views.
 * Distancias: quando ha duas ("embarque" + "viagem"), somamos todas; o mesmo para tempos.
 */
object OfferParser {
    private val money = Regex("""R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})""")
    private val km = Regex("""(\d+(?:[.,]\d+)?)\s*km\b""", RegexOption.IGNORE_CASE)
    private val meters = Regex("""(\d+)\s*m\b(?!in)""")
    private val minutes = Regex("""(\d+)\s*min\b""", RegexOption.IGNORE_CASE)
    private val hours = Regex("""(\d+)\s*h\s*(?:(\d+)\s*min)?""", RegexOption.IGNORE_CASE)

    fun collectTexts(root: AccessibilityNodeInfo?, out: MutableList<String> = mutableListOf(), depth: Int = 0): List<String> {
        if (root == null || depth > 40) return out
        root.text?.toString()?.takeIf { it.isNotBlank() }?.let(out::add)
        root.contentDescription?.toString()?.takeIf { it.isNotBlank() }?.let(out::add)
        for (i in 0 until root.childCount) {
            val child = root.getChild(i)
            collectTexts(child, out, depth + 1)
            @Suppress("DEPRECATION") child?.recycle()
        }
        return out
    }

    fun parse(texts: List<String>): RideOffer? {
        val joined = texts.joinToString(" | ")
        val amount = money.findAll(joined).mapNotNull { parseBr(it.groupValues[1]) }.firstOrNull() ?: return null

        var totalKm = km.findAll(joined).sumOf { parseBr(it.groupValues[1]) ?: 0.0 }
        if (totalKm == 0.0) totalKm = meters.findAll(joined).sumOf { (it.groupValues[1].toDoubleOrNull() ?: 0.0) / 1000.0 }

        var totalMin = 0.0
        val hMatches = hours.findAll(joined).toList()
        hMatches.forEach { totalMin += (it.groupValues[1].toDoubleOrNull() ?: 0.0) * 60 + (it.groupValues[2].toDoubleOrNull() ?: 0.0) }
        if (hMatches.isEmpty()) totalMin = minutes.findAll(joined).sumOf { it.groupValues[1].toDoubleOrNull() ?: 0.0 }

        if (totalKm <= 0.0 || totalMin <= 0.0) return null
        return RideOffer(amount, totalKm, totalMin)
    }

    private fun parseBr(s: String): Double? =
        if (s.contains(',')) s.replace(".", "").replace(',', '.').toDoubleOrNull() else s.toDoubleOrNull()
}

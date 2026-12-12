package br.com.pilotohub.copiloto

import org.junit.Assert.assertEquals
import org.junit.Test

class RideEvaluatorTest {
    private val p = CopilotParams(costPerKm = 0.95, minPerKm = 1.8, minPerHour = 30.0, warnTolerancePct = 15.0)

    @Test
    fun exemploDrivh_eBoa() {
        // Mesmo caso do copilot.test.ts: 28,10 / 9,2 km / 24 min
        val r = RideEvaluator.evaluate(RideOffer(28.10, 9.2, 24.0), p)
        assertEquals(Verdict.BOA, r.verdict)
        assertEquals(3.05, r.perKm, 0.001)
        assertEquals(70.25, r.perHour, 0.001)
        assertEquals(8.74, r.cost, 0.001)
        assertEquals(19.36, r.profit, 0.001)
        assertEquals(69.0, r.profitPct, 0.001)
    }

    @Test
    fun semLucro_eRuim() {
        val r = RideEvaluator.evaluate(RideOffer(5.0, 10.0, 10.0), p)
        assertEquals(Verdict.RUIM, r.verdict)
    }

    @Test
    fun umMinimoAtingido_eAtencao() {
        // R$/km 2,00 (ok) mas R$/h 20 (abaixo de 30 e fora da tolerancia)
        val r = RideEvaluator.evaluate(RideOffer(20.0, 10.0, 60.0), p)
        assertEquals(Verdict.ATENCAO, r.verdict)
    }

    @Test
    fun dadosInvalidos_eRuim() {
        assertEquals(Verdict.RUIM, RideEvaluator.evaluate(RideOffer(10.0, 0.0, 10.0), p).verdict)
    }
}

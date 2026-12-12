package br.com.pilotohub.copiloto

import kotlin.math.roundToLong

/**
 * Mesma regra de packages/shared/src/copilot.ts (evaluateRide). Mantenha as duas em sincronia
 * e os casos de teste (copilot.test.ts / RideEvaluatorTest.kt) identicos.
 */
enum class Verdict { BOA, ATENCAO, RUIM }

data class RideOffer(val amount: Double, val km: Double, val minutes: Double)

data class CopilotParams(
    val costPerKm: Double,
    val minPerKm: Double,
    val minPerHour: Double,
    val warnTolerancePct: Double,
)

data class RideEvaluation(
    val verdict: Verdict,
    val perKm: Double,
    val perHour: Double,
    val cost: Double,
    val profit: Double,
    val profitPct: Double,
    val reasons: List<String>,
)

object RideEvaluator {
    private fun round(n: Double, d: Int = 2): Double {
        var f = 1.0
        repeat(d) { f *= 10 }
        return (n * f).roundToLong() / f
    }

    private enum class Level { OK, NEAR, BAD }

    fun evaluate(ride: RideOffer, p: CopilotParams): RideEvaluation {
        if (!(ride.km > 0) || !(ride.minutes > 0) || !(ride.amount >= 0)) {
            return RideEvaluation(Verdict.RUIM, 0.0, 0.0, 0.0, 0.0, 0.0, listOf("Dados da corrida invalidos"))
        }
        val perKm = ride.amount / ride.km
        val perHour = ride.amount / (ride.minutes / 60.0)
        val cost = ride.km * p.costPerKm
        val profit = ride.amount - cost
        val profitPct = if (ride.amount > 0) profit / ride.amount * 100 else 0.0

        val tol = 1 - p.warnTolerancePct / 100
        fun level(value: Double, min: Double) = when {
            value >= min -> Level.OK
            value >= min * tol -> Level.NEAR
            else -> Level.BAD
        }
        val kmLevel = level(perKm, p.minPerKm)
        val hourLevel = level(perHour, p.minPerHour)

        val reasons = mutableListOf<String>()
        if (kmLevel != Level.OK) reasons += "Ganho por km abaixo do minimo (%.2f)".format(java.util.Locale.US, p.minPerKm)
        if (hourLevel != Level.OK) reasons += "Ganho por hora abaixo do minimo (%.2f)".format(java.util.Locale.US, p.minPerHour)
        if (profit <= 0) reasons += "Nao cobre o custo do carro"

        val verdict = when {
            profit <= 0 -> Verdict.RUIM
            kmLevel == Level.OK && hourLevel == Level.OK -> Verdict.BOA
            kmLevel == Level.OK || hourLevel == Level.OK -> Verdict.ATENCAO
            kmLevel == Level.NEAR && hourLevel == Level.NEAR -> Verdict.ATENCAO
            else -> Verdict.RUIM
        }
        if (verdict == Verdict.BOA) reasons += "Bate os seus minimos"

        return RideEvaluation(verdict, round(perKm), round(perHour), round(cost), round(profit), round(profitPct, 0), reasons)
    }
}

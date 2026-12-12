package br.com.pilotohub.copiloto

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class OfferParserTest {
    @Test
    fun somaEmbarqueEViagem() {
        val offer = OfferParser.parse(listOf("R$ 28,10", "4 min (1,2 km) de distância", "20 min (8,0 km) de viagem"))
        assertNotNull(offer)
        assertEquals(28.10, offer!!.amount, 0.001)
        assertEquals(9.2, offer.km, 0.001)
        assertEquals(24.0, offer.minutes, 0.001)
    }

    @Test
    fun semValor_retornaNulo() {
        assertNull(OfferParser.parse(listOf("Procurando corridas", "3 km", "5 min")))
    }

    @Test
    fun valorComMilhar() {
        val offer = OfferParser.parse(listOf("R$ 1.234,50", "10 km", "1 h 30 min"))
        assertEquals(1234.50, offer!!.amount, 0.001)
        assertEquals(90.0, offer.minutes, 0.001)
    }
}

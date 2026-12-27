package dev.workbench.appfocus

import org.junit.Assert.assertEquals
import org.junit.Test

class FocusTest {
    @Test
    fun formatsTimeWithLeadingZeros() {
        assertEquals("25:00", formatTime(1500))
        assertEquals("01:05", formatTime(65))
        assertEquals("00:00", formatTime(0))
    }
}

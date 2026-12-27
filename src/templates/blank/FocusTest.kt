package dev.workbench.appfocus

import org.junit.Assert.assertTrue
import org.junit.Test

class HomeTest {
    @Test
    fun showsGreeting() {
        assertTrue(greeting.isNotBlank())
    }
}

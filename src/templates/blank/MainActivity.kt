package dev.workbench.appfocus

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { HomeScreen() }
    }
}

internal const val greeting = "Hello, world!"

@Preview(showBackground = true)
@Composable
fun HomeScreen() {
    Column(modifier = Modifier.safeDrawingPadding().padding(24.dp)) {
        Text(greeting, style = MaterialTheme.typography.headlineMedium)
    }
}

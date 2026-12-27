package dev.workbench.appfocus

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val darkBar = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = darkBar, navigationBarStyle = darkBar)
        setContent { FocusScreen() }
    }
}

@Preview(showBackground = true)
@Composable
fun FocusScreen() {
    var running by rememberSaveable { mutableStateOf(false) }
    var seconds by rememberSaveable { mutableIntStateOf(1500) }
    val timerLabel = formatTime(seconds)

    LaunchedEffect(running) {
        if (running) {
            while (seconds > 0) {
                delay(1000)
                seconds--
            }
            running = false
            seconds = 1500
        }
    }

    Column(
        modifier = Modifier.fillMaxSize()
            .background(Color(0xFF131821))
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(22.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("TODAY", color = Color(0xFFAEF2CB), fontSize = 12.sp,
            fontWeight = FontWeight.Bold, letterSpacing = 2.sp)
        Text("Focus", color = Color.White, fontSize = 42.sp,
            lineHeight = 48.sp, fontWeight = FontWeight.Bold)

        Column(
            modifier = Modifier.fillMaxWidth()
                .background(Color(0xFFAEF2CB), RoundedCornerShape(28.dp))
                .padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Focus session", color = Color(0xFF131821), fontSize = 15.sp,
                fontWeight = FontWeight.Medium)
            Text(if (seconds == 1500) "25:00" else timerLabel,
                color = Color(0xFF131821), fontSize = 64.sp, lineHeight = 74.sp,
                fontWeight = FontWeight.Bold)
            Button(
                onClick = { running = !running },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF131821))
            ) {
                Text(if (running) "Pause" else "Start", color = Color.White,
                    fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        Text("My tasks", modifier = Modifier.padding(top = 14.dp),
            color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        TaskRow("Plan the day", "10 min")
        TaskRow("Design a screen", "25 min")
        TaskRow("Test on device", "15 min")
    }
}

@Composable
private fun TaskRow(title: String, duration: String) {
    var completed by rememberSaveable { mutableStateOf(false) }
    Row(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
            .background(Color(0xFF212937))
            .toggleable(value = completed, role = Role.Checkbox, onValueChange = { completed = it })
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Checkbox(
            checked = completed,
            onCheckedChange = null,
            colors = CheckboxDefaults.colors(
                checkedColor = Color(0xFFAEF2CB),
                uncheckedColor = Color(0xFFAEF2CB),
                checkmarkColor = Color(0xFF131821)
            )
        )
        Text(title, modifier = Modifier.weight(1f), color = Color.White, fontSize = 16.sp,
            textDecoration = if (completed) TextDecoration.LineThrough else TextDecoration.None)
        Text(duration, color = Color(0xFFAFBACC), fontSize = 12.sp)
    }
}

internal fun formatTime(seconds: Int): String =
    String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60)

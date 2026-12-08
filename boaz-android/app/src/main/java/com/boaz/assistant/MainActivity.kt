package com.boaz.assistant

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

private const val BOAZ_CHANNEL_ID = "boaz_presence"
private const val BOAZ_NOTIFICATION_ID = 4101

class MainActivity : ComponentActivity() {
    private val notificationPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) showPresenceNotification()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannel()
        setContent {
            BoazHome(
                onActivate = { activatePresence() },
                onDeactivate = { NotificationManagerCompat.from(this).cancel(BOAZ_NOTIFICATION_ID) }
            )
        }
    }

    private fun activatePresence() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            showPresenceNotification()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                BOAZ_CHANNEL_ID,
                "BOAZ presence",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps BOAZ's small status icon available while enabled."
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun showPresenceNotification() {
        val openApp = Intent(this, MainActivity::class.java)
        val pendingIntent = android.app.PendingIntent.getActivity(
            this, 0, openApp,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(this, BOAZ_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_boaz_status)
            .setContentTitle("BOAZ is ready")
            .setContentText("Tap to open your assistant.")
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()

        if (Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED
        ) {
            NotificationManagerCompat.from(this).notify(BOAZ_NOTIFICATION_ID, notification)
        }
    }
}

@Composable
private fun BoazHome(onActivate: () -> Unit, onDeactivate: () -> Unit) {
    val black = Color(0xFF080808)
    val gold = Color(0xFFD6B56D)
    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = black) {
            Column(
                modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 36.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                Text("BOAZ", color = gold, fontSize = 34.sp, letterSpacing = 8.sp)
                Spacer(Modifier.height(10.dp))
                Text("PERSONAL INTELLIGENCE", color = Color(0xFFB6A47E), fontSize = 10.sp, letterSpacing = 3.sp)
                Spacer(Modifier.height(42.dp))
                Text("Good to see you, Mark.", color = Color.White, fontSize = 24.sp)
                Spacer(Modifier.height(8.dp))
                Text(
                    "Your assistant is taking shape.",
                    color = Color(0xFFAAA6A0),
                    fontSize = 14.sp
                )
                Spacer(Modifier.height(34.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Button(
                        onClick = onActivate,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = gold, contentColor = black),
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("Enable status icon") }
                    Button(
                        onClick = onDeactivate,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF29251E), contentColor = gold),
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("Turn it off") }
                }
                Spacer(Modifier.height(22.dp))
                Text(
                    "The status icon uses Android notifications. Its exact position is controlled by your phone.",
                    color = Color(0xFF77736B),
                    fontSize = 11.sp,
                    lineHeight = 17.sp
                )
            }
        }
    }
}

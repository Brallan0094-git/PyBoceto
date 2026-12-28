package com.pyboceto.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * Vive en el proceso principal mientras hay un programa en marcha. Al ser un servicio en primer
 * plano, Android no congela ni la app ni el proceso «:ejecutor» que tiene enlazado.
 */
class ServicioGuardia : Service() {
    private var despierto: PowerManager.WakeLock? = null

    override fun onBind(i: Intent) = null

    override fun onStartCommand(i: Intent?, marcas: Int, id: Int): Int {
        if (i?.action == DETENER) { alDetener?.invoke() ?: stopSelf(); return START_NOT_STICKY }
        try {
            ServiceCompat.startForeground(this, 1, aviso(i?.getStringExtra("nombre") ?: "Python"),
                if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
            // Con límite, por si un programa se queda olvidado esperando un dato.
            if (despierto == null) despierto = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PyBoceto:programa").apply { setReferenceCounted(false) }
            despierto?.acquire(60 * 60 * 1000L)
        } catch (e: RuntimeException) { // sin permiso para el primer plano: el programa sigue sin protección
            Log.w("PyBoceto", "Sin primer plano", e)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        despierto?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    private fun aviso(nombre: String) = run {
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CANAL, "Programas en marcha", NotificationManager.IMPORTANCE_LOW))
        val abrir = PendingIntent.getActivity(this, 0, Intent(this, ActividadPrincipal::class.java), PendingIntent.FLAG_IMMUTABLE)
        val parar = PendingIntent.getService(this, 1, Intent(this, ServicioGuardia::class.java).setAction(DETENER), PendingIntent.FLAG_IMMUTABLE)
        NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.icono_aviso).setContentTitle(nombre).setContentText("En marcha")
            .setContentIntent(abrir).addAction(0, "Detener", parar)
            .setOngoing(true).setShowWhen(true).setUsesChronometer(true).setCategory(NotificationCompat.CATEGORY_SERVICE).build()
    }

    companion object {
        private const val CANAL = "programas"
        private const val DETENER = "com.pyboceto.app.DETENER"
        @Volatile private var corrida = 0L
        /** Lo pone la actividad: detiene el programa pasando por la interfaz. */
        @Volatile var alDetener: (() -> Unit)? = null

        // startService y no startForegroundService: este último cierra la app si el programa
        // acaba antes de que el servicio llegue a arrancar. Aquí la app siempre está visible.
        fun empezar(ctx: Context, id: Long, nombre: String) {
            corrida = id
            try { ctx.startService(Intent(ctx, ServicioGuardia::class.java).putExtra("nombre", nombre)) }
            catch (e: IllegalStateException) { Log.w("PyBoceto", "Sin guardia", e) }
        }

        fun terminar(ctx: Context, id: Long = corrida) {
            if (id == corrida) ctx.stopService(Intent(ctx, ServicioGuardia::class.java))
        }
    }
}

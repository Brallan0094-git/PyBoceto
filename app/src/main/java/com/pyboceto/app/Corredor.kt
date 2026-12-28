package com.pyboceto.app

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import android.os.Process
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Controla el proceso que ejecuta los programas. No llamar desde el hilo principal. */
class Corredor(private val ctx: Context, private val emitir: (String) -> Unit) {
    private var sesion: Sesion? = null

    private inner class Sesion : ServiceConnection {
        val lista = CountDownLatch(1)
        val muerta = CountDownLatch(1)
        @Volatile var remoto: IEjecutor? = null
        @Volatile var pid = 0
        @Volatile var corrida: Long? = null

        override fun onServiceConnected(n: ComponentName, b: IBinder) {
            if (remoto != null) return
            val r = IEjecutor.Stub.asInterface(b)
            try {
                b.linkToDeath({
                    muerta.countDown()
                    corrida?.let { emitir("""{"t":"muerto","corrida":$it}""") }
                }, 0)
                pid = r.pid()
                remoto = r
            } catch (e: android.os.RemoteException) {
                muerta.countDown()
            }
            lista.countDown()
        }
        override fun onServiceDisconnected(n: ComponentName) = muerta.countDown()
    }

    /** Deja un proceso con Python cargado, a la espera. */
    @Synchronized fun preparar(): Boolean {
        if (sesion?.muerta?.count == 0L) terminar()
        if (sesion == null) {
            val s = Sesion()
            check(ctx.bindService(Intent(ctx, ServicioEjecutor::class.java), s, Context.BIND_AUTO_CREATE)) { "No se pudo iniciar Python." }
            sesion = s
        }
        return true
    }

    @Synchronized fun correr(cfg: String): Boolean {
        if (sesion?.corrida != null) terminar()
        preparar()
        val s = sesion!!
        s.lista.await(20, TimeUnit.SECONDS)
        val r = checkNotNull(s.remoto) { "Python no respondió. Inténtalo otra vez." }
        val id = JSONObject(cfg).getLong("corrida")
        s.corrida = id
        r.iniciar(cfg, object : IAnfitrion.Stub() {
            override fun evento(json: String) = emitir("""{"corrida":$id,${json.drop(1)}""")
        })
        return true
    }

    fun enviar(json: String): Boolean { sesion?.remoto?.enviar(json); return true }

    @Synchronized fun parar(): Boolean { terminar(); return preparar() }

    /** Tras un final normal se renueva el proceso para que la próxima ejecución empiece limpia. */
    @Synchronized fun renovar(corrida: Long) { if (sesion?.corrida == corrida) parar() }

    @Synchronized fun terminar() {
        val s = sesion ?: return
        sesion = null
        s.corrida = null
        ctx.unbindService(s) // antes de matar: si no, Android lo reiniciaría
        if (s.pid != 0) {
            Process.killProcess(s.pid)
            s.muerta.await(3, TimeUnit.SECONDS)
        }
    }
}

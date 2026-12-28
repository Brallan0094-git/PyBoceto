package com.pyboceto.app

import android.app.Service
import android.content.Intent
import android.os.Process
import com.chaquo.python.PyObject
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.util.concurrent.Executors

/**
 * Vive en el proceso ":ejecutor". Cada programa se ejecuta en un proceso nuevo, así que
 * detenerlo es matar el proceso: funciona hasta con bucles infinitos y no afecta al editor.
 */
class ServicioEjecutor : Service() {
    private val arranque = Executors.newSingleThreadExecutor()
    private val modulo by lazy {
        if (!Python.isStarted()) Python.start(AndroidPlatform(this))
        Python.getInstance().getModule("motor.ejecutor")
    }

    /** Se pasa a Python, que llama a evento(). */
    class Salida(private val remoto: IAnfitrion) {
        fun evento(json: String) {
            try {
                remoto.evento(json)
            } catch (e: android.os.RemoteException) {
                Process.killProcess(Process.myPid()) // la app ya no está
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        arranque.execute { modulo } // Python queda listo antes de pulsar Ejecutar
    }

    override fun onBind(intent: Intent) = object : IEjecutor.Stub() {
        override fun pid() = Process.myPid()
        override fun iniciar(cfg: String, anfitrion: IAnfitrion) {
            arranque.execute {
                val m: PyObject = modulo
                Thread(null, { m.callAttr("ejecutar_android", cfg, Salida(anfitrion)) }, "programa", 16L shl 20).start()
            }
        }
        override fun enviar(json: String) { arranque.execute { modulo.callAttr("recibir", json) } }
    }
}

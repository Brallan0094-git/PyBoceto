package com.pyboceto.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

class ActividadPrincipal : Activity() {
    private class Aviso(mensaje: String) : Exception(mensaje)

    private val hilos = Executors.newCachedThreadPool()
    private lateinit var web: VistaWeb
    private lateinit var marco: FrameLayout
    private lateinit var corredor: Corredor
    private lateinit var motor: Future<com.chaquo.python.PyObject>
    @Volatile private var eleccion: CompletableFuture<Uri?>? = null
    @Volatile private var lista = false
    private var pendiente: Intent? = null
    private var avisado = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        motor = hilos.submit(Callable {
            if (!Python.isStarted()) Python.start(AndroidPlatform(applicationContext))
            Python.getInstance().getModule("motor.api").also {
                it.callAttr("iniciar", filesDir.path, cacheDir.path)
            }
        })
        corredor = Corredor(applicationContext, ::emitir)
        ServicioGuardia.alDetener = { js("__detener()") }
        pendiente = intent.takeIf { estado == null }

        val recursos = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web = VistaWeb(this)
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            textZoom = 100
            allowFileAccess = false
            allowContentAccess = false
        }
        web.setBackgroundColor(Color.TRANSPARENT)
        web.addJavascriptInterface(Puente(), "PyHost")
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest) = recursos.shouldInterceptRequest(r.url)
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
        }
        marco = FrameLayout(this).apply { addView(web) }
        setContentView(marco)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(marco) { v, i ->
            val b = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        barras()
        web.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/www/index.html")
    }

    override fun onNewIntent(i: Intent) { super.onNewIntent(i); pendiente = i; abrirExterno() }

    override fun onConfigurationChanged(c: Configuration) { super.onConfigurationChanged(c); barras() }

    /** Con el teléfono en horizontal la barra de estado quita un sitio que el código necesita. */
    private fun barras() = WindowCompat.getInsetsController(window, marco).run {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (resources.configuration.screenHeightDp < 480) hide(WindowInsetsCompat.Type.statusBars())
        else show(WindowInsetsCompat.Type.statusBars())
    }

    override fun onDestroy() {
        ServicioGuardia.alDetener = null
        ServicioGuardia.terminar(this)
        hilos.execute { corredor.terminar() }
        hilos.shutdown()
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Suficiente mientras targetSdk sea 35")
    override fun onBackPressed() {
        web.evaluateJavascript("window.__atras ? __atras() : false") { if (it != "true") moveTaskToBack(true) }
    }

    /** Archivos .py abiertos desde otra app. */
    private fun abrirExterno() {
        val uri = pendiente?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return
        if (!lista) return
        pendiente = null
        hilos.execute {
            try {
                val (nombre, texto) = leer(uri)
                js("__abrirExterno(${JSONObject.quote(nombre)}, ${JSONObject.quote(texto)})")
            } catch (e: Exception) { Log.w("PyBoceto", "No se pudo abrir", e) }
        }
    }

    private fun js(codigo: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(codigo, null) }

    /** Entrega un evento a la interfaz y espera a que lo procese. */
    private fun emitir(json: String) {
        val hecho = CountDownLatch(1)
        runOnUiThread {
            if (isDestroyed) hecho.countDown()
            else web.evaluateJavascript("__puente.evento(${JSONObject.quote(json)})") { hecho.countDown() }
        }
        hecho.await(2, TimeUnit.SECONDS)
        val m = JSONObject(json)
        if (m.getString("t") in setOf("fin", "muerto")) ServicioGuardia.terminar(this, m.getLong("corrida"))
        if (m.getString("t") == "fin" && !hilos.isShutdown) hilos.execute { corredor.renovar(m.getLong("corrida")) }
    }

    private inner class Puente {
        @JavascriptInterface
        fun llamar(id: Int, metodo: String, args: String) {
            if (hilos.isShutdown) return
            hilos.execute {
                val r = try {
                    if (metodo.startsWith("host.")) JSONObject().put("ok", true).put("v", propio(metodo.drop(5), JSONArray(args)) ?: JSONObject.NULL).toString()
                    else motor.get().callAttr("llamar", metodo, args).toString()
                } catch (e: Throwable) {
                    Log.e("PyBoceto", metodo, e)
                    val causa = e.cause ?: e
                    JSONObject().put("ok", false).put("e", (e as? Aviso ?: causa).message ?: causa.toString()).toString()
                }
                js("__puente.responder($id, ${JSONObject.quote(r)})")
            }
        }
    }

    private fun propio(metodo: String, a: JSONArray): Any? = when (metodo) {
        "listo" -> { corredor.preparar(); runOnUiThread { lista = true; abrirExterno() }; true }
        "correr" -> correr(a.getString(0))
        "enviar" -> corredor.enviar(a.getString(0))
        "parar" -> { ServicioGuardia.terminar(this); corredor.parar() }
        "tema" -> { val oscuro = a.getBoolean(0); runOnUiThread { tema(oscuro) }; true }
        "teclado" -> {
            web.tecladoCodigo = a.getBoolean(0)
            runOnUiThread { getSystemService(android.view.inputmethod.InputMethodManager::class.java).restartInput(web) }
            true
        }
        "pegar" -> enUi { getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.coerceToText(this)?.toString() ?: "" }
        "importar" -> elegir(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"))
            ?.let { val (n, t) = leer(it); JSONObject().put("nombre", n).put("texto", t) }
        "exportar" -> exportar(if (a.getBoolean(1)) File(a.getString(0)) else ruta(a.getString(0)))
        "compartir" -> compartir(ruta(a.getString(0)))
        else -> throw Aviso("Función desconocida: $metodo")
    }

    /** Mientras el programa corre, un servicio visible evita que Android lo congele al salir. */
    private fun correr(cfg: String): Boolean {
        val m = JSONObject(cfg)
        enUi { pedirNotificaciones() }
        ServicioGuardia.empezar(this, m.getLong("corrida"), m.optString("archivo").substringAfterLast('/').ifEmpty { "Python interactivo" })
        try { return corredor.correr(cfg) }
        catch (e: Exception) { ServicioGuardia.terminar(this); throw e }
    }

    /** Una vez por sesión como mucho; si se niega, los programas siguen igual pero sin el aviso. */
    private fun pedirNotificaciones() {
        if (avisado || Build.VERSION.SDK_INT < 33) return
        avisado = true
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
    }

    private fun ruta(rel: String) = File(motor.get().callAttr("ruta_abs", rel).toString())

    private fun <T> enUi(f: () -> T): T {
        val r = CompletableFuture<T>()
        runOnUiThread { try { r.complete(f()) } catch (e: Exception) { r.completeExceptionally(e) } }
        return r.get()
    }

    private fun tema(oscuro: Boolean) {
        marco.setBackgroundColor(Color.parseColor(if (oscuro) "#0f3570" else "#ffffff"))
        WindowCompat.getInsetsController(window, marco).apply {
            isAppearanceLightStatusBars = !oscuro
            isAppearanceLightNavigationBars = !oscuro
        }
    }

    private fun elegir(i: Intent): Uri? {
        val f = CompletableFuture<Uri?>()
        eleccion?.complete(null)
        eleccion = f
        enUi {
            try { @Suppress("DEPRECATION") startActivityForResult(i, 1) }
            catch (e: ActivityNotFoundException) { throw Aviso("Este teléfono no tiene un selector de archivos.") }
        }
        return f.get()
    }

    @Deprecated("API clásica, sin dependencias extra")
    override fun onActivityResult(pedido: Int, resultado: Int, datos: Intent?) {
        eleccion?.complete(if (resultado == RESULT_OK) datos?.data else null)
        eleccion = null
    }

    private fun leer(uri: Uri): Pair<String, String> {
        val nombre = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: uri.lastPathSegment ?: "importado.py"
        val datos = contentResolver.openInputStream(uri)?.use { flujo ->
            val s = java.io.ByteArrayOutputStream()
            val b = ByteArray(16384)
            while (true) {
                val n = flujo.read(b)
                if (n < 0) break
                s.write(b, 0, n)
                if (s.size() > 2_000_000) throw Aviso("El archivo supera 2 MB.")
            }
            s.toByteArray()
        } ?: throw Aviso("No se pudo leer el archivo.")
        val texto = try { Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(datos)).toString() }
        catch (e: java.nio.charset.CharacterCodingException) { throw Aviso("Ese archivo no es de texto.") }
        return nombre to texto.removePrefix("\uFEFF")
    }

    private fun exportar(f: File): Boolean {
        val tipo = if (f.extension == "zip") "application/zip" else "application/octet-stream"
        val uri = elegir(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo).putExtra(Intent.EXTRA_TITLE, f.name)) ?: return false
        contentResolver.openOutputStream(uri, "wt")?.use { s -> f.inputStream().use { it.copyTo(s) } } ?: throw Aviso("No se pudo guardar.")
        return true
    }

    private fun compartir(f: File): Boolean {
        val uri = FileProvider.getUriForFile(this, "$packageName.archivos", f)
        val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        i.clipData = android.content.ClipData.newRawUri(f.name, uri)
        enUi { startActivity(Intent.createChooser(i, f.name)) }
        return true
    }
}

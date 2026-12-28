# Fase 3 · Arquitectura

```
┌ proceso principal ───────────────────────┐   ┌ proceso :ejecutor ─────┐
│ WebView (web/src)                        │   │ ServicioEjecutor.kt    │
│   editor · teclas · consola · main       │   │   motor/ejecutor.py    │
│        │ PyHost.llamar / __puente        │   │   tu programa + bdb    │
│ ActividadPrincipal.kt ── Corredor.kt ◄───┼AIDL┼─►                     │
│        │                                 │   └────────────────────────┘
│ motor/api.py                             │
│   archivos · lenguaje (Jedi) · paquetes  │
└──────────────────────────────────────────┘
```

| Carpeta | Contenido |
|---|---|
| `web/src` | Interfaz en JavaScript, compilada con esbuild a `app/src/main/assets/www` |
| `app/src/main/python/motor` | Motor en Python, sin nada específico de Android |
| `app/src/main/java` | Puente, procesos, teclado e integración con Android |
| `tools` | Servidor que sustituye a Android durante el desarrollo |

## Detalles que conviene conocer
- **Detener** mata el proceso del programa. Siempre queda otro preparado para que la siguiente ejecución sea inmediata.
- **Salida masiva.** Se agrupa en lotes, y cada lote espera a que la interfaz lo dibuje: un `while True: print()` no bloquea la app.
- **Posiciones.** Python cuenta caracteres y JavaScript unidades UTF-16; `aLineaCol` y `aPos` convierten entre ambos.
- **Cambio de pestaña.** Se crea un `EditorView` nuevo. `setState()` falla en Android porque no reinicia `EditContext`.
- **Seguridad.** Toda ruta se valida contra la carpeta de proyectos y cada paquete se comprueba con su SHA-256.
- **Segundo plano.** `ServicioGuardia` es un servicio en primer plano que vive solo mientras corre un programa. Mantiene despierto el procesador una hora como máximo.

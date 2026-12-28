# Fase 4 · Pruebas

| Nivel | Qué comprueba | Orden |
|---|---|---|
| Motor | Archivos, autocompletado, errores, ejecución, depurador y paquetes | `python -m pytest tests` |
| Interfaz | Teléfono emulado con pantalla táctil contra el motor real | `node tests/interfaz.cjs` |
| Dispositivo | La app instalada en Android: arranque, Jedi, teclado, procesos y depurador | `ADB=ruta/a/adb node tests/dispositivo.mjs` |

La prueba de interfaz necesita Playwright y la variable `PYTHON` apuntando a un Python 3.11 con `requirements.txt` instalado. La de dispositivo necesita la versión `debug` recién instalada y abierta.

## Fallos encontrados y corregidos
- No se podía escribir en un archivo recién abierto: CodeMirror conservaba posiciones del anterior en Android.
- «Renombrar» aceptaba nombres de Python como `print`.
- La documentación de las sugerencias se salía de la pantalla en teléfonos.
- `==` y `!=` se veían como un solo signo por las ligaduras de la letra.
- En teléfonos con WebView sin actualizar (Chrome 83) la app no arrancaba: `web/src/compat.js` añade lo que falta. Se puede repetir con `ANTIGUO=1 node tests/interfaz.cjs`.
- La primera pantalla esperaba a que cargara Jedi: ahora se carga en segundo plano.
- «import js…» no sugería módulos en Android porque la biblioteca estándar va comprimida.
- Un programa que imprime sin parar podía dejar sin respuesta el botón Detener en equipos lentos.

### 1.0.1, tras probarla en un teléfono real (Motorola Edge 60 Neo, Android 16, Gboard)
- «Entrar en la función» se metía en la biblioteca de Python: en Android sus rutas son relativas y parecían del proyecto.
- En horizontal, el teclado dejaba el editor sin altura.
- En el interactivo, Enter con la sangría automática no cerraba el bloque.
- Android congelaba el programa unos 10 s después de salir de la app: `ServicioGuardia.kt` lo mantiene en primer plano.
- Los errores mostraban líneas del importador de Chaquopy, y salían avisos `ResourceWarning`.
- Atrás salía de la app con el buscador abierto; el teclado seguía escribiendo detrás de los paneles; `random.randint` no recibía `()`; al renombrar saltaba el cursor; «Instalar» perdía su marco.

## Sin comprobar todavía
- Otros teclados (SwiftKey) y exportar, compartir y copia de seguridad en un teléfono físico.

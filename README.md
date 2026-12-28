# PyBoceto

Editor de Python para Android con aspecto de plano técnico dibujado a mano. Incluye Python 3.11 real dentro del teléfono: escribe, autocompleta, ejecuta y depura sin internet.

<p>
  <img src="docs/capturas/autocompletado.png" width="24%" alt="Sugerencias con documentación al escribir math.sq">
  <img src="docs/capturas/error.png" width="24%" alt="Error de división entre cero con una pista en español">
  <img src="docs/capturas/depurador.png" width="24%" alt="Depurador en pausa mostrando las variables">
  <img src="docs/capturas/claro.png" width="24%" alt="El editor con el tema claro">
</p>

## Qué hace

- **Escribir:** autocompletado con documentación, ayuda de parámetros, errores en español y una barra con símbolos y plantillas según el contexto.
- **Ejecutar:** consola con `input()` y colores, y un botón Detener que funciona incluso con bucles infinitos. El programa sigue al salir de la app.
- **Depurar:** puntos de pausa, avance paso a paso, variables y evaluación de expresiones.
- **Organizar:** carpetas, búsqueda en todos los archivos, renombrado de variables, formato automático y copia de seguridad en `.zip`.
- **Paquetes:** instala desde PyPI los que están escritos en Python puro, como `rich` o `requests`.

## Instalar

Descarga la APK desde [Releases](../../releases/latest) y ábrela en el teléfono. Requiere Android 7 o superior. Android te pedirá permiso para instalar apps de ese origen.

## Limitaciones

- Los paquetes con código compilado, como `numpy` o `pandas`, no se pueden instalar.
- No hay ventanas gráficas: `tkinter` y `pygame` no funcionan.
- La interfaz está solo en español.

## Compilar

Necesitas JDK 17 o superior, Node 20, Python 3.11 y el SDK de Android 36 (`ANDROID_HOME`).

```bash
cd web && npm ci && npm run build && cd ..
./gradlew assembleRelease
```

El APK queda en `app/build/outputs/apk/release/`. Para un emulador añade `-Pabis=x86_64`.

Sin la carpeta `firma/`, que no está en el repositorio, la APK se firma con la clave de depuración de tu equipo y no puede actualizar una instalada desde Releases. Para usar tu propia clave, crea `firma/pyboceto.jks` con el alias `pyboceto` y `firma/firma.properties` con `clave=…`, y guárdalas en privado.

## Desarrollar sin teléfono

El mismo motor y la misma interfaz funcionan en el navegador del ordenador:

```bash
python3.11 -m pip install -r requirements.txt
python3.11 tools/servidor.py
```

## Documentación

| Documento | Contenido |
|---|---|
| [docs/1-planeacion.md](docs/1-planeacion.md) | Problema, alcance y decisiones |
| [docs/2-diseno.md](docs/2-diseno.md) | Interfaz y estética |
| [docs/3-arquitectura.md](docs/3-arquitectura.md) | Cómo está construida |
| [docs/4-pruebas.md](docs/4-pruebas.md) | Qué se probó y cómo repetirlo |

## Licencia

[MIT](LICENSE). Las letras Architects Daughter, Patrick Hand y JetBrains Mono tienen licencia [SIL OFL 1.1](docs/licencias). PyBoceto se apoya en [Chaquopy](https://chaquo.com/chaquopy/), [CodeMirror](https://codemirror.net), [Jedi](https://github.com/davidhalter/jedi), [Pyflakes](https://github.com/PyCQA/pyflakes), [autopep8](https://github.com/hhatto/autopep8) y [Rough.js](https://roughjs.com), cada uno con su propia licencia.

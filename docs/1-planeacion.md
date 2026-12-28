# Fase 1 · Planeación

## Problema
Escribir Python en un teléfono cuesta por cuatro motivos: los símbolos (`: ( ) [ ] _ =`) están escondidos en el teclado, la sangría se hace a mano, colocar el cursor con el dedo es impreciso y el corrector cambia las palabras.

## Qué debe hacer
| Necesidad | Solución |
|---|---|
| Escribir menos | Autocompletado con Jedi, plantillas y fichas que cambian según el contexto |
| Símbolos a mano | Barra propia: tocar para uno, deslizar arriba para el otro |
| Mover el cursor | Tecla de mando que se arrastra como un panel táctil |
| Entender errores | Avisos en español al escribir y pistas al ejecutar |
| Ejecutar | CPython 3.11 local, con `input()`, consola y Python interactivo |
| Investigar fallos | Depurador con pausas, pasos y variables |
| Organizarse | Carpetas, pestañas, búsqueda global, importar, exportar, compartir |
| Ampliar | Instalador de paquetes de PyPI |

## Decisiones
- **Kotlin + WebView + Python.** CodeMirror 6 es el editor web mejor adaptado al tacto. Python tiene que estar dentro para ejecutar programas, así que también aporta el autocompletado.
- **Python 3.11** y no una versión posterior: es la última con soporte para teléfonos de 32 bits.
- **Un proceso por programa.** Es la única forma fiable de detener un bucle infinito.

## Fuera de alcance
- Paquetes con código compilado (numpy, pandas) instalados desde la app. Se pueden incluir al compilar, en `requirements.txt`, si Chaquopy los ofrece.
- `tkinter`, `turtle` y `multiprocessing`: Android no los admite.

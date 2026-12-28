"""Puerta de entrada única: la interfaz llama a métodos por nombre con JSON."""
import json
import platform
import threading
import traceback
from pathlib import Path

from .archivos import Archivos, ErrorUsuario

_metodos = {}
_archivos = None


class Diferido:
    """Crea un componente pesado una sola vez, la primera vez que hace falta."""

    def __init__(self, crear):
        self._crear, self._candado, self._valor = crear, threading.Lock(), None

    def __call__(self):
        with self._candado:
            if self._valor is None:
                self._valor = self._crear()
            return self._valor

    def metodo(self, nombre):
        return lambda *a: getattr(self(), nombre)(*a)


def iniciar(datos, cache):
    """Rápido a propósito: Jedi se carga en segundo plano para que el editor abra ya."""
    global _archivos
    datos, cache = Path(datos), Path(cache)
    cache.mkdir(parents=True, exist_ok=True)
    archivos = _archivos = Archivos(datos / "proyectos")
    dir_paquetes = datos / "paquetes"

    def crear_lenguaje():
        import jedi
        jedi.settings.cache_directory = str(cache / "jedi")
        from .lenguaje import Lenguaje
        return Lenguaje(archivos, dir_paquetes)

    def crear_paquetes():
        from .paquetes import Paquetes
        return Paquetes(dir_paquetes)

    lenguaje, paquetes = Diferido(crear_lenguaje), Diferido(crear_paquetes)
    _metodos.update({
        "info": lambda: {"python": platform.python_version(), "raiz": str(archivos.raiz),
                         "paquetes": str(dir_paquetes)},
        "arbol": archivos.arbol, "leer": archivos.leer, "escribir": archivos.escribir,
        "crear": archivos.crear, "carpeta": archivos.carpeta, "importar": archivos.importar,
        "mover": archivos.renombrar, "duplicar": archivos.duplicar, "borrar": archivos.borrar,
        "buscar": archivos.buscar, "restaurarEjemplos": archivos.restaurar_ejemplos,
        "comprimir": lambda: archivos.comprimir(cache / "pyboceto-proyectos.zip"),
        "paquetes": paquetes.metodo("listar"), "instalar": paquetes.metodo("instalar"),
        "quitar": paquetes.metodo("quitar"),
        **{m: lenguaje.metodo(m) for m in (
            "completar", "detalle", "es_funcion", "firma", "ayuda", "definicion", "usos", "renombrar",
            "esquema", "revisar", "formatear")},
    })
    threading.Thread(target=lambda: lenguaje().precalentar(), daemon=True).start()


def ruta_abs(ruta):
    """Para que Android exporte o comparta un archivo ya validado."""
    return str(_archivos.abs(ruta))


def llamar(metodo, args_json):
    try:
        valor = _metodos[metodo](*json.loads(args_json))
        return json.dumps({"ok": True, "v": valor})
    except ErrorUsuario as e:
        return json.dumps({"ok": False, "e": str(e)})
    except Exception as e:
        traceback.print_exc()
        return json.dumps({"ok": False, "e": f"Error interno ({type(e).__name__}): {e}"})

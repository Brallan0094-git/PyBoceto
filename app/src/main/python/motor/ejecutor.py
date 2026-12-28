"""Ejecuta el programa del usuario en un proceso aparte.

El anfitrión (servicio Android o servidor de desarrollo) pasa `emitir(json)` para
recibir eventos y llama a `recibir(json)` para enviar teclado y órdenes del depurador.
"""
import atexit
import bdb
import builtins
import code
import codecs
import io
import json
import linecache
import os
import queue
import reprlib
import sys
import threading
import traceback
import types
import warnings

_teclado = queue.Queue()
_ordenes = queue.Queue()


def recibir(texto):
    m = json.loads(texto)
    (_teclado if m["t"] == "teclado" else _ordenes).put(m)


class Salida:
    """Agrupa la salida en lotes para no saturar la interfaz con print() masivos."""
    LOTE = 32_768
    TOPE = 262_144

    def __init__(self, emitir):
        self._emitir = emitir
        self.cond = threading.Condition()
        self.turno = threading.RLock()
        self.cola, self.pend = [], 0
        self.deco = {c: codecs.getincrementaldecoder("utf-8")("replace") for c in ("out", "err")}
        threading.Thread(target=self._bombear, daemon=True).start()

    def escribir(self, canal, datos):
        with self.cond:
            while self.pend > self.TOPE:
                self.cond.wait()
            self.cola.append((canal, datos))
            self.pend += len(datos)
            self.cond.notify_all()

    def _bombear(self):
        while True:
            with self.cond:
                while not self.cola:
                    self.cond.wait()
            threading.Event().wait(0.02)
            self.vaciar()

    def vaciar(self):
        with self.turno:
            with self.cond:
                cola, self.cola, self.pend = self.cola, [], 0
                self.cond.notify_all()
            i = 0
            while i < len(cola):
                canal, partes, n = cola[i][0], [], 0
                while i < len(cola) and cola[i][0] == canal and n < self.LOTE:
                    partes.append(cola[i][1])
                    n += len(cola[i][1])
                    i += 1
                bloque = b"".join(partes)
                for k in range(0, len(bloque), self.LOTE):
                    texto = self.deco[canal].decode(bloque[k:k + self.LOTE])
                    if texto:
                        self._emitir(json.dumps({"t": canal, "s": texto}))

    def evento(self, t, **datos):
        with self.turno:
            self.vaciar()
            self._emitir(json.dumps({"t": t, **datos}))


class Canal(io.RawIOBase):
    def __init__(self, salida, nombre):
        self.salida, self.canal = salida, nombre

    def writable(self):
        return True

    def write(self, b):
        datos = bytes(b)
        if datos:
            self.salida.escribir(self.canal, datos)
        return len(datos)


class Teclado(io.TextIOBase):
    encoding = "utf-8"

    def __init__(self, salida):
        self.salida, self.resto = salida, ""

    def readable(self):
        return True

    def readline(self, n=-1):
        if not self.resto:
            self.salida.evento("pide")
            m = _teclado.get()
            self.resto = "" if m.get("eof") else m["s"] + "\n"
        n = len(self.resto) if n is None or n < 0 else n
        linea, self.resto = self.resto[:n], self.resto[n:]
        return linea

    def read(self, n=-1):
        if n is not None and n >= 0:
            return self.readline(n)
        return "".join(iter(self.readline, ""))


class Depurador(bdb.Bdb):
    def __init__(self, salida, raiz, pausas):
        super().__init__()
        self.salida, self.raiz = salida, os.path.join(self.canonic(raiz), "")
        self.primera = True
        self._poner(pausas)

    def _poner(self, pausas):
        self.clear_all_breaks()
        for archivo, lineas in pausas.items():
            for n in lineas:
                self.set_break(archivo, n)

    def _mio(self, frame):
        # En Android la biblioteca estándar lleva rutas relativas («stdlib/random.py»), que
        # canonic() situaría dentro de los proyectos porque es la carpeta de trabajo.
        archivo = frame.f_code.co_filename
        return os.path.isabs(archivo) and self.canonic(archivo).startswith(self.raiz)

    def dispatch_call(self, frame, arg):
        # No se rastrean las librerías: es más rápido y evita pausas confusas.
        return super().dispatch_call(frame, arg) if self._mio(frame) else None

    def user_line(self, frame):
        if self.primera:
            self.primera = False
            if self.breaks and not self.break_here(frame):
                return self.set_continue()
        self._pausar(frame)

    def _pausar(self, frame):
        pila, f = [], frame
        while f:
            if self._mio(f):
                pila.append({"archivo": f.f_code.co_filename, "linea": f.f_lineno,
                             "nombre": f.f_code.co_name})
            f = f.f_back
        self.salida.evento("pausa", pila=pila, variables=self._variables(frame))
        while True:
            m = _ordenes.get()
            orden = m["orden"]
            if orden == "evaluar":
                self.salida.evento("valor", expr=m["expr"], **self._evaluar(m["expr"], frame))
                continue
            if orden == "pausas":
                self._poner(m["pausas"])
                continue
            {"seguir": self.set_continue, "entrar": self.set_step,
             "saltar": lambda: self.set_next(frame),
             "salir": lambda: self.set_return(frame)}[orden]()
            self.salida.evento("reanuda")
            return

    @staticmethod
    def _variables(frame):
        res = []
        for n, v in list(frame.f_locals.items()):
            if n.startswith("__") or isinstance(v, types.ModuleType):
                continue
            res.append({"n": n, "v": _corto(v), "t": type(v).__name__})
        return res[:200]

    @staticmethod
    def _evaluar(expr, frame):
        try:
            return {"v": _corto(eval(expr, frame.f_globals, frame.f_locals)), "error": False}
        except BaseException as e:
            return {"v": f"{type(e).__name__}: {e}", "error": True}


_repr = reprlib.Repr()
_repr.maxstring = _repr.maxother = 200
_repr.maxlist = _repr.maxtuple = _repr.maxdict = _repr.maxset = 20


def _corto(v):
    try:
        return _repr.repr(v)
    except Exception as e:
        return f"<sin representación: {type(e).__name__}>"


PISTAS = {
    "NameError": "Usaste un nombre que Python no conoce. Revisa que esté bien escrito y definido antes.",
    "TypeError": "Combinaste tipos que no encajan, o llamaste a algo con argumentos incorrectos.",
    "ValueError": "El tipo es correcto pero el valor no. Por ejemplo, int(\"hola\").",
    "IndexError": "Pediste una posición que no existe. Las listas empiezan en 0.",
    "KeyError": "Esa clave no está en el diccionario. Prueba con .get().",
    "AttributeError": "Ese objeto no tiene ese atributo o método. Revisa el nombre y el tipo.",
    "ZeroDivisionError": "Dividiste entre cero. Comprueba el divisor antes.",
    "ModuleNotFoundError": "Ese módulo no está instalado. Búscalo en Herramientas → Paquetes.",
    "FileNotFoundError": "No existe ese archivo. Las rutas parten de la carpeta del programa.",
    "IndentationError": "Revisa los espacios al principio de la línea.",
    "SyntaxError": "Hay algo mal escrito en esa línea o en la anterior.",
    "RecursionError": "Una función se llama a sí misma sin parar. Falta un caso final.",
    "UnboundLocalError": "Usas una variable dentro de la función antes de darle valor.",
    "EOFError": "El programa pidió un dato y la entrada se cerró.",
}


def _texto_error(e, tb):
    """Como traceback.format_exception, sin las líneas del importador de Chaquopy (*.pxi)."""
    informe = traceback.TracebackException(type(e), e, tb, compact=True)
    pendientes = [informe]
    while pendientes:
        x = pendientes.pop()
        x.stack = traceback.StackSummary.from_list(
            [f for f in x.stack if not f.filename.endswith(".pxi")])
        pendientes += [y for y in (x.__cause__, x.__context__, *(x.exceptions or ())) if y]
    return "".join(informe.format())


def _informar_error(e, salida):
    """Muestra el error sin las líneas internas del ejecutor."""
    # Se miran los objetos de código y no __file__: en Android ambos difieren.
    propios = {f.__code__.co_filename for f in (_programa, bdb.Bdb.run, code.interact)}
    tb = e.__traceback__
    while tb and tb.tb_frame.f_code.co_filename in propios:
        tb = tb.tb_next
    sys.stderr.write(_texto_error(e, tb))
    sys.stderr.flush()
    pista = next((PISTAS[c.__name__] for c in type(e).__mro__ if c.__name__ in PISTAS), None)
    if pista:
        salida.evento("pista", s=pista)


def _programa(cfg, salida):
    ruta = cfg["archivo"]
    os.chdir(os.path.dirname(ruta))
    sys.path.insert(0, os.path.dirname(ruta))
    sys.argv = [ruta, *cfg.get("args", [])]
    principal = types.ModuleType("__main__")
    principal.__dict__.update(__file__=ruta, __builtins__=builtins)
    sys.modules["__main__"] = principal
    with open(ruta, "rb") as f:
        fuente = f.read()
    objeto = compile(fuente, ruta, "exec", dont_inherit=True)
    if cfg.get("depurar"):
        Depurador(salida, cfg["raiz"], cfg.get("pausas", {})).run(objeto, principal.__dict__)
    else:
        exec(objeto, principal.__dict__)


class Interprete(code.InteractiveConsole):
    def showtraceback(self):
        e = sys.exc_info()[1]
        sys.last_type, sys.last_value, sys.last_traceback = type(e), e, e.__traceback__
        self.write(_texto_error(e, e.__traceback__.tb_next))


def _avisos_normales():
    """Los filtros habituales de Python, que en Android no vienen puestos."""
    warnings.resetwarnings()
    for tipo in (ResourceWarning, ImportWarning, PendingDeprecationWarning, DeprecationWarning):
        warnings.simplefilter("ignore", tipo)
    warnings.filterwarnings("default", category=DeprecationWarning, module="__main__")


def _interactivo(cfg):
    os.chdir(cfg["raiz"])
    sys.path.insert(0, cfg["raiz"])
    print(f"Python {sys.version.split()[0]} · escribe código y pulsa Enter")
    Interprete({"__name__": "__main__"}).interact(banner="", exitmsg="")


def ejecutar(cfg_json, emitir):
    cfg = json.loads(cfg_json)
    salida = Salida(emitir)
    for nombre, canal in (("stdout", "out"), ("stderr", "err")):
        flujo = io.TextIOWrapper(Canal(salida, canal), encoding="utf-8",
                                 errors="backslashreplace", write_through=True)
        setattr(sys, nombre, flujo)
        setattr(sys, f"__{nombre}__", flujo)
    sys.stdin = sys.__stdin__ = Teclado(salida)
    if cfg.get("paquetes"):
        sys.path.append(cfg["paquetes"])
    linecache.clearcache()
    _avisos_normales()
    salida.evento("inicio")
    estado = 0
    try:
        if cfg.get("modo") == "interactivo":
            _interactivo(cfg)
        else:
            _programa(cfg, salida)
    except SystemExit as e:
        if isinstance(e.code, int):
            estado = e.code
        elif e.code is not None:
            print(e.code, file=sys.stderr)
            estado = 1
    except BaseException as e:
        _informar_error(e, salida)
        estado = 1
    finally:
        sys.settrace(None)
    for h in threading.enumerate():
        if not h.daemon and h not in (threading.current_thread(), threading.main_thread()):
            h.join()
    atexit._run_exitfuncs()
    salida.evento("fin", codigo=estado)


def ejecutar_android(cfg_json, anfitrion):
    ejecutar(cfg_json, anfitrion.evento)

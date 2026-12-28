"""Inteligencia del editor: autocompletado, firmas, definiciones, errores y formato."""
import ast
import builtins
import keyword
import re
import sys
import threading
import warnings

import jedi
from jedi.api.environment import InterpreterEnvironment
from jedi.inference.compiled.subprocess import functions as _jedi_interno
from pyflakes import checker, messages as pm

from .archivos import ErrorUsuario

LIMITE = 250

# En Android la biblioteca estándar va comprimida y Jedi no puede listarla:
# se le da la lista oficial para que «import js…» sugiera json.
_jedi_interno.get_builtin_module_names = lambda _: (
    sys.stdlib_module_names | set(sys.builtin_module_names))


class Lenguaje:
    def __init__(self, archivos, paquetes_dir):
        self.archivos = archivos
        self.paquetes_dir = str(paquetes_dir)
        # Jedi no es seguro entre hilos: todas sus llamadas pasan por este candado.
        self.candado = threading.RLock()
        self.entorno = InterpreterEnvironment()
        self.ultimas = []
        self.ficha = 0

    def _script(self, ruta, codigo):
        p = self.archivos.abs(ruta)
        proyecto = jedi.Project(
            self.archivos.raiz, added_sys_path=[str(p.parent), self.paquetes_dir],
            smart_sys_path=False)
        return jedi.Script(codigo, path=p, environment=self.entorno, project=proyecto)

    def precalentar(self):
        """Carga en memoria lo más usado para que el primer autocompletado sea ágil."""
        for codigo in ("pri", "import os\nos.pa", "''.jo", "[].ap"):
            try:
                self.completar("_.py", codigo, codigo.count("\n") + 1,
                               len(codigo.rsplit("\n", 1)[-1]))
            except Exception:
                pass

    # ---- autocompletado -------------------------------------------------
    def completar(self, ruta, codigo, linea, col):
        with self.candado:
            res = self._script(ruta, codigo).complete(linea, col)[:LIMITE]
            self.ultimas = res
            self.ficha += 1
            prefijo = res[0].get_completion_prefix_length() if res else 0
            return {"ficha": self.ficha, "prefijo": prefijo,
                    "opciones": [{"n": c.name_with_symbols, "t": self._tipo(c)} for c in res]}

    @staticmethod
    def _tipo(c):
        try:
            return c.type
        except Exception:
            return "statement"

    def detalle(self, ficha, indice):
        """Documentación de una sugerencia (se pide solo al resaltarla)."""
        with self.candado:
            if ficha != self.ficha or not 0 <= indice < len(self.ultimas):
                return None
            return self._describir(self.ultimas[indice])

    def es_funcion(self, ficha, indice):
        """Para nombres como random.randint, que Jedi da como variables. Averiguarlo es
        lento, así que se pregunta solo por la sugerencia elegida."""
        with self.candado:
            if ficha != self.ficha or not 0 <= indice < len(self.ultimas):
                return False
            try:
                return any(d.type == "function" for d in self.ultimas[indice].infer())
            except Exception:
                return False

    @staticmethod
    def _describir(n):
        try:
            firmas = [s.to_string() for s in n.get_signatures()][:3]
        except Exception:
            firmas = []
        try:
            doc = n.docstring(raw=True)
        except Exception:
            doc = ""
        if not doc and not firmas:
            doc = n.description
        return {"nombre": n.name, "tipo": n.type, "firmas": firmas, "doc": doc[:4000],
                "modulo": n.module_name or ""}

    def firma(self, ruta, codigo, linea, col):
        with self.candado:
            firmas = self._script(ruta, codigo).get_signatures(linea, col)
            if not firmas:
                return None
            f = firmas[0]
            return {"nombre": f.name, "indice": f.index,
                    "params": [p.to_string() for p in f.params]}

    # ---- navegación -----------------------------------------------------
    def ayuda(self, ruta, codigo, linea, col):
        with self.candado:
            res = self._script(ruta, codigo).help(linea, col)
            return self._describir(res[0]) if res else None

    def definicion(self, ruta, codigo, linea, col):
        with self.candado:
            for n in self._script(ruta, codigo).goto(linea, col, follow_imports=True):
                if n.module_path and n.line:
                    rel = self.archivos.rel(n.module_path)
                    if rel:
                        return {"ruta": rel, "linea": n.line, "col": n.column}
            return None

    def usos(self, ruta, codigo, linea, col):
        with self.candado:
            res = []
            for n in self._script(ruta, codigo).get_references(linea, col, include_builtins=False):
                rel = n.module_path and self.archivos.rel(n.module_path)
                if rel:
                    res.append({"ruta": rel, "linea": n.line, "col": n.column,
                                "texto": n.get_line_code().strip()[:160]})
            return res

    def renombrar(self, ruta, codigo, linea, col, nuevo):
        if not nuevo.isidentifier() or keyword.iskeyword(nuevo):
            raise ErrorUsuario("Ese nombre no es válido en Python.")
        with self.candado:
            script = self._script(ruta, codigo)
            for n in script.goto(linea, col, follow_imports=True):
                if not n.module_path or self.archivos.rel(n.module_path) is None:
                    raise ErrorUsuario("Ese nombre pertenece a Python o a una librería: "
                                       "no se puede cambiar.")
            try:
                ref = script.rename(linea, col, new_name=nuevo)
                cambios = ref.get_changed_files()
            except jedi.RefactoringError:
                raise ErrorUsuario("Coloca el cursor sobre un nombre de tu código.")
            pares = {self.archivos.rel(p): c.get_new_code() for p, c in cambios.items()}
            if None in pares or not pares:
                raise ErrorUsuario("No se puede renombrar desde aquí.")
            for otra, texto in pares.items():
                if otra != ruta:
                    self.archivos.escribir(otra, texto)
            return pares

    def esquema(self, ruta, codigo):
        with self.candado:
            nombres = self._script(ruta, codigo).get_names(all_scopes=True)
            res = []
            for n in nombres:
                if n.type not in ("function", "class"):
                    continue
                nivel, padre = 0, n.parent()
                while padre and padre.type != "module":
                    nivel, padre = nivel + 1, padre.parent()
                res.append({"n": n.name, "t": n.type, "linea": n.line, "col": n.column,
                            "nivel": nivel})
            return res

    # ---- errores y formato ----------------------------------------------
    def revisar(self, codigo):
        lineas = codigo.split("\n")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                arbol = ast.parse(codigo)
        except SyntaxError as e:
            linea = min(max(e.lineno or 1, 1), len(lineas))
            fin = e.end_offset if e.end_lineno == e.lineno and e.end_offset else 0
            col = max((e.offset or 1) - 1, 0)
            return [{"linea": linea, "col": col, "fin": max(fin - 1, col + 1),
                     "nivel": "error", "msg": traducir_sintaxis(e.msg)}]
        except (ValueError, RecursionError) as e:
            return [{"linea": 1, "col": 0, "fin": 1, "nivel": "error", "msg": str(e)}]
        res = []
        for m in checker.Checker(arbol, builtins=set(dir(builtins))).messages:
            linea = min(max(m.lineno, 1), len(lineas))
            crudo = lineas[linea - 1].encode("utf-8", "surrogatepass")
            col = len(crudo[:m.col].decode("utf-8", "ignore"))
            palabra = re.match(r"\w+", lineas[linea - 1][col:])
            res.append({"linea": linea, "col": col,
                        "fin": col + (len(palabra.group()) if palabra else 1),
                        "nivel": "error" if isinstance(m, GRAVES) else "aviso",
                        "msg": traducir_aviso(m)})
        return sorted(res, key=lambda d: (d["linea"], d["col"]))

    def formatear(self, codigo):
        import autopep8
        try:
            ast.parse(codigo)
        except SyntaxError as e:
            raise ErrorUsuario(f"Corrige primero la línea {e.lineno}: {traducir_sintaxis(e.msg)}")
        return autopep8.fix_code(codigo, options={"max_line_length": 100, "aggressive": 1})


GRAVES = (pm.UndefinedName, pm.UndefinedLocal, pm.UndefinedExport, pm.ReturnOutsideFunction,
          pm.YieldOutsideFunction, pm.ContinueOutsideLoop, pm.BreakOutsideLoop,
          pm.DuplicateArgument)

AVISOS = {
    pm.UndefinedName: "«{0}» no está definido. ¿Está bien escrito o falta crearlo?",
    pm.UndefinedLocal: "«{0}» se usa antes de darle un valor.",
    pm.UnusedImport: "Importas «{0}» pero no lo usas.",
    pm.UnusedVariable: "La variable «{0}» no se usa.",
    pm.RedefinedWhileUnused: "«{0}» se vuelve a definir sin haberse usado.",
    pm.ImportStarUsed: "«from {0} import *» impide detectar nombres sin definir.",
    pm.DuplicateArgument: "El parámetro «{0}» está repetido.",
    pm.ReturnOutsideFunction: "«return» solo puede ir dentro de una función.",
    pm.YieldOutsideFunction: "«yield» solo puede ir dentro de una función.",
    pm.ContinueOutsideLoop: "«continue» solo puede ir dentro de un bucle.",
    pm.BreakOutsideLoop: "«break» solo puede ir dentro de un bucle.",
    pm.FStringMissingPlaceholders: "Este f-string no tiene ninguna {{variable}}.",
    pm.IsLiteral: "Para comparar valores usa == en lugar de «is».",
    pm.IfTuple: "Esta condición es una tupla: siempre será verdadera.",
}

SINTAXIS = [
    (r"expected ':'", "Falta «:» al final de la línea."),
    (r"'(.)' was never closed", "Falta cerrar «{0}»."),
    (r"unmatched '(.)'", "Sobra «{0}»: no hay nada que cerrar."),
    (r"closing parenthesis '(.)' does not match opening parenthesis '(.)'.*",
     "Cierras con «{0}» pero abriste con «{1}»."),
    (r"unterminated (?:f-)?string literal.*", "Falta cerrar las comillas del texto."),
    (r"unterminated triple-quoted.*", "Falta cerrar las comillas triples."),
    (r"expected an indented block after (.*) on line (\d+)",
     "Falta código con sangría después de la línea {1}."),
    (r"unexpected indent", "Esta línea tiene sangría de más."),
    (r"unindent does not match.*", "La sangría no coincide con ningún bloque anterior."),
    (r"invalid syntax\. Maybe you meant '==' .*", "Para comparar usa «==», no «=»."),
    (r"invalid syntax\. Perhaps you forgot a comma\?", "Sintaxis no válida. ¿Falta una coma?"),
    (r"Missing parentheses in call to '(\w+)'.*", "«{0}» necesita paréntesis: {0}(...)."),
    (r"cannot assign to (.*?)(?: here.*)?", "No se puede asignar un valor a esto ({0})."),
    (r"invalid character '(.)'.*", "El carácter «{0}» no se puede usar aquí."),
    (r"inconsistent use of tabs.*", "Mezclas tabuladores y espacios en la sangría."),
    (r"invalid decimal literal", "Número mal escrito, o un nombre que empieza con una cifra."),
    (r"'(\w+)' outside (?:function|loop)", "«{0}» está fuera de lugar aquí."),
    (r"invalid syntax", "Sintaxis no válida."),
]


def traducir_sintaxis(msg):
    for patron, texto in SINTAXIS:
        m = re.fullmatch(patron, msg)
        if m:
            return texto.format(*m.groups())
    return msg


def traducir_aviso(m):
    plantilla = AVISOS.get(type(m))
    if plantilla:
        return plantilla.format(*(m.message_args or ("",)))
    return m.message % m.message_args

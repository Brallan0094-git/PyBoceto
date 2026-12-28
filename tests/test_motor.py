import json
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

BASE = Path(__file__).parents[1]
sys.path.insert(0, str(BASE / "app/src/main/python"))
from motor.archivos import Archivos, ErrorUsuario
from motor.lenguaje import Lenguaje
from motor.paquetes import Paquetes


@pytest.fixture
def arch(tmp_path):
    return Archivos(tmp_path / "p")


@pytest.fixture
def leng(arch, tmp_path):
    return Lenguaje(arch, tmp_path / "paq")


# ---------- archivos ----------
def test_ejemplos_y_arbol(arch):
    nombres = [x["nombre"] for x in arch.arbol()]
    assert nombres == ["ejemplos", "hola.py"]


@pytest.mark.parametrize("ruta", ["../x.py", "a/../../x.py", "/etc/passwd"])
def test_no_sale_de_la_raiz(arch, ruta):
    for f in (arch.leer, arch.crear, arch.borrar, lambda r: arch.escribir(r, "x")):
        with pytest.raises(ErrorUsuario):
            f(ruta)
    with pytest.raises(ErrorUsuario):
        arch.borrar("")


def test_ciclo_de_archivo(arch):
    assert arch.crear("nuevo/a.py", "x") == "nuevo/a.py"
    arch.escribir("nuevo/a.py", "ñ = '🎨'\n")
    assert arch.leer("nuevo/a.py") == "ñ = '🎨'\n"
    assert arch.duplicar("nuevo/a.py") == "nuevo/a_copia.py"
    assert arch.renombrar("nuevo/a.py", "b.py") == "b.py"
    with pytest.raises(ErrorUsuario):
        arch.crear("b.py")
    with pytest.raises(ErrorUsuario):
        arch.renombrar("nuevo", "nuevo/dentro")
    assert arch.importar("b.py", "z") == "b_2.py"
    assert {r["ruta"] for r in arch.buscar("🎨")} == {"b.py", "nuevo/a_copia.py"}
    arch.borrar("nuevo")
    assert not (arch.raiz / "nuevo").exists()


# ---------- lenguaje ----------
def comp(leng, codigo):
    lineas = codigo.split("\n")
    r = leng.completar("t.py", codigo, len(lineas), len(lineas[-1]))
    return [o["n"] for o in r["opciones"]], r


@pytest.mark.parametrize("codigo,esperado", [
    ("pri", "print"), ("import os\nos.pat", "path"), ("'hola'.upp", "upper"),
    ("import ma", "math"), ("import json\nx = json.loa", "loads"),
    ("class A:\n    def saluda(self): ...\na = A()\na.sal", "saluda"),
    ("from pathlib import Path\nPath('a').read_t", "read_text"),
    ("def f(ancho=1): ...\nf(anc", "ancho="),
    ("x = [1]\nfor i in x:\n    i.bit_l", "bit_length"),
])
def test_autocompletado(leng, codigo, esperado):
    assert esperado in comp(leng, codigo)[0]


def test_importa_estandar_sin_poder_listarla(leng, monkeypatch):
    """Como en Android, donde la biblioteca estándar está comprimida."""
    from jedi.inference.compiled.subprocess import functions
    monkeypatch.setattr(functions, "iter_module_names", lambda *a: [])
    assert "json" in comp(leng, "import js")[0]
    assert "dataclasses" in comp(leng, "from datac")[0]


def test_completa_entre_archivos(leng, arch):
    arch.crear("util.py", "def dibujar_linea(): ...\n")
    assert "dibujar_linea" in comp(leng, "import util\nutil.dib")[0]


def test_detalle_y_ficha_vieja(leng):
    _, r = comp(leng, "import math\nmath.sqr")
    d = leng.detalle(r["ficha"], 0)
    assert "square root" in d["doc"] and d["firmas"]
    assert leng.detalle(r["ficha"] - 1, 0) is None


def test_es_funcion(leng):
    for cod, si in (("import random\nrandom.randin", True), ("import sys\nsys.maxsiz", False)):
        _, r = comp(leng, cod)
        assert leng.es_funcion(r["ficha"], 0) is si
    assert leng.es_funcion(r["ficha"] - 1, 0) is False


def test_firma(leng):
    f = leng.firma("t.py", "def g(a, b=2): ...\ng(1, ", 2, 5)
    assert f == {"nombre": "g", "indice": 1, "params": ["a", "b=2"]}


def test_definicion_usos_renombrar(leng, arch):
    arch.crear("m.py", "def vieja():\n    pass\n")
    cod = "from m import vieja\nvieja()\n"
    arch.crear("t.py", cod)
    assert leng.definicion("t.py", cod, 2, 1) == {"ruta": "m.py", "linea": 1, "col": 4}
    assert len(leng.usos("t.py", cod, 2, 1)) == 3
    r = leng.renombrar("t.py", cod, 2, 1, "nueva")
    assert r["t.py"] == "from m import nueva\nnueva()\n"
    assert arch.leer("m.py").startswith("def nueva")
    with pytest.raises(ErrorUsuario):
        leng.renombrar("t.py", cod, 2, 1, "class")
    with pytest.raises(ErrorUsuario):
        leng.renombrar("t.py", "print()", 1, 2, "otra")


def test_esquema(leng):
    r = leng.esquema("t.py", "class A:\n    def f(self): ...\ndef g(): ...\n")
    assert [(x["n"], x["nivel"]) for x in r] == [("A", 0), ("f", 1), ("g", 0)]


@pytest.mark.parametrize("codigo,texto,linea", [
    ("if True\n    pass", "Falta «:»", 1), ("print('a'", "Falta cerrar «(»", 1),
    ("x = 'abc", "comillas", 1), ("print(y)", "«y» no está definido", 1),
    ("import os", "Importas «os»", 1), ("def f():\nx=1", "sangría después de la línea 1", 2),
    ("print 'a'", "necesita paréntesis", 1), ("f'hola'", "f-string", 1),
    ("return 1", "«return»", 1), ("from os import *\nprint(a)", "os", 1),
])
def test_revision(leng, codigo, texto, linea):
    r = leng.revisar(codigo)
    assert texto in r[0]["msg"] and r[0]["linea"] == linea


def test_columna_con_acentos_y_emoji(leng):
    r = leng.revisar("print('ñ🎨', zz)")[0]
    assert (r["col"], r["fin"]) == (12, 14)


def test_ejemplos_sin_avisos(leng):
    from motor.ejemplos import EJEMPLOS
    for ruta, texto in EJEMPLOS.items():
        assert leng.revisar(texto) == [], ruta


def test_formato(leng):
    assert leng.formatear("x=1\ndef f( a ):\n  return a\n") == \
        "x = 1\n\n\ndef f(a):\n    return a\n"
    with pytest.raises(ErrorUsuario, match="línea 1"):
        leng.formatear("if x\n")


# ---------- ejecución ----------
class Corrida:
    def __init__(self, tmp, codigo, **cfg):
        f = tmp / "prog.py"
        f.write_text(codigo, encoding="utf-8")
        self.f = str(f)
        if "pausas" in cfg:
            cfg["pausas"] = {self.f: cfg["pausas"]}
        self.p = subprocess.Popen([sys.executable, str(BASE / "tools/proceso.py")], text=True,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8")
        self.q = queue.Queue()
        threading.Thread(target=lambda: [self.q.put(json.loads(x)) for x in self.p.stdout],
                         daemon=True).start()
        self.envia(archivo=self.f, raiz=str(tmp), **cfg)
        self.texto = ""

    def envia(self, **m):
        self.p.stdin.write(json.dumps(m) + "\n")
        self.p.stdin.flush()

    def hasta(self, t):
        while True:
            e = self.q.get(timeout=20)
            if e["t"] in ("out", "err"):
                self.texto += e["s"]
            elif e["t"] == t:
                return e
            else:
                assert e["t"] in ("inicio", "pista", "reanuda"), e


def test_entrada_y_salida(tmp_path):
    c = Corrida(tmp_path, "n = input('¿Quién? ')\nprint(f'¡Hola, {n}! 🎨')")
    c.hasta("pide")
    assert c.texto == "¿Quién? "
    c.envia(t="teclado", s="Ñandú")
    assert c.hasta("fin")["codigo"] == 0
    assert c.texto == "¿Quién? ¡Hola, Ñandú! 🎨\n"


def test_error_limpio(tmp_path):
    c = Corrida(tmp_path, "def f():\n    return 1/0\nf()\n")
    assert "Dividiste" in c.hasta("pista")["s"]
    assert c.hasta("fin")["codigo"] == 1
    assert "line 2, in f" in c.texto and "ejecutor.py" not in c.texto


def test_error_sin_lineas_de_chaquopy(tmp_path):
    interno = "exec(compile('def f(): import no_existe', 'import.pxi', 'exec'))\n"
    c = Corrida(tmp_path, interno + "try:\n    f()\nexcept ImportError as e:\n    raise ValueError('x') from e\n")
    c.hasta("fin")
    assert "pxi" not in c.texto and "No module named 'no_existe'" in c.texto
    assert c.texto.count("prog.py") == 2 and "ValueError: x" in c.texto
    c = Corrida(tmp_path, "", modo="interactivo")
    for linea in (interno.strip(), "f()"):
        c.hasta("pide")
        c.envia(t="teclado", s=linea)
    c.hasta("pide")
    assert "pxi" not in c.texto and "ModuleNotFoundError" in c.texto


def test_sin_avisos_de_recursos(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONWARNINGS", "default")  # así arranca Python en Android
    c = Corrida(tmp_path, "print(len(open(__file__).read()) > 0)\nimport warnings\nwarnings.warn('mío')\n")
    c.hasta("fin")
    assert "ResourceWarning" not in c.texto and "UserWarning: mío" in c.texto


@pytest.mark.parametrize("codigo,salida,estado", [
    ("import sys; sys.exit(3)", "", 3), ("raise SystemExit('adiós')", "adiós\n", 1),
    ("if __name__ == '__main__': print(__file__[-7:])", "prog.py\n", 0),
    ("import threading,time\nthreading.Thread(target=lambda:(time.sleep(.2),print('h'))).start()",
     "h\n", 0),
    ("import atexit; atexit.register(print,'x')", "x\n", 0),
    ("import asyncio\nasync def f(): print('a')\nasyncio.run(f())", "a\n", 0),
    ("from dataclasses import dataclass\n@dataclass\nclass A:\n  x:int\nprint(A(1))", "A(x=1)\n", 0),
    ("import sys; sys.stdout.buffer.write(b'b\\n')", "b\n", 0),
])
def test_programas(tmp_path, codigo, salida, estado):
    c = Corrida(tmp_path, codigo)
    assert c.hasta("fin")["codigo"] == estado
    assert c.texto == salida


def test_salida_masiva_completa(tmp_path):
    c = Corrida(tmp_path, "for i in range(100000): print(i)")
    c.hasta("fin")
    assert c.texto.split() == [str(i) for i in range(100000)]


def test_bucle_infinito_se_detiene(tmp_path):
    c = Corrida(tmp_path, "while True: pass")
    c.hasta("inicio")
    time.sleep(.3)
    c.p.kill()
    assert c.p.wait(5) != 0


def test_interactivo(tmp_path):
    c = Corrida(tmp_path, "", modo="interactivo")
    for linea in ("x = 20", "x + 1"):
        c.hasta("pide")
        c.envia(t="teclado", s=linea)
    c.hasta("pide")
    assert "21\n>>> " in c.texto
    c.envia(t="teclado", eof=True)
    c.hasta("fin")


COD = "def doble(n):\n    r = n * 2\n    return r\n\na = doble(4)\nprint(a)\n"


def test_depurador(tmp_path):
    c = Corrida(tmp_path, COD, depurar=True, pausas=[2])
    p = c.hasta("pausa")
    assert [(x["nombre"], x["linea"]) for x in p["pila"]] == [("doble", 2), ("<module>", 5)]
    assert p["variables"] == [{"n": "n", "v": "4", "t": "int"}]
    c.envia(t="orden", orden="evaluar", expr="n + 1")
    assert c.hasta("valor")["v"] == "5"
    c.envia(t="orden", orden="saltar")
    p = c.hasta("pausa")
    assert p["pila"][0]["linea"] == 3 and p["variables"][1]["v"] == "8"
    c.envia(t="orden", orden="evaluar", expr="nada")
    assert c.hasta("valor")["error"]
    c.envia(t="orden", orden="seguir")
    assert c.hasta("fin")["codigo"] == 0 and c.texto == "8\n"


def test_depurador_paso_a_paso(tmp_path):
    c = Corrida(tmp_path, COD, depurar=True)
    lineas = [c.hasta("pausa")["pila"][0]["linea"]]
    for orden in ("saltar", "entrar", "entrar", "salir"):
        c.envia(t="orden", orden=orden)
        lineas.append(c.hasta("pausa")["pila"][0]["linea"])
    assert lineas[:3] == [1, 5, 1] or lineas[:4] == [1, 5, 2, 3], lineas


def test_depurador_no_entra_en_librerias(tmp_path):
    """En Android la biblioteca estándar tiene rutas relativas a la carpeta de trabajo."""
    cod = ("exec(compile('def g():\\n    x = 1\\n    return x\\n', 'stdlib/lib.py', 'exec'))\n"
           "a = g()\nb = a\n")
    c = Corrida(tmp_path, cod, depurar=True)
    lineas = []
    for _ in range(3):
        p = c.hasta("pausa")
        assert [x["nombre"] for x in p["pila"]] == ["<module>"]
        lineas.append(p["pila"][0]["linea"])
        c.envia(t="orden", orden="entrar")
    assert lineas == [1, 2, 3]


# ---------- paquetes (requiere internet) ----------
def test_paquetes(tmp_path):
    p = Paquetes(tmp_path / "paq")
    try:
        r = p.instalar("rich")
    except ErrorUsuario as e:
        if "conexión" in str(e):
            pytest.skip("sin internet")
        raise
    assert any(x.startswith("rich ") for x in r) and any("pygments" in x for x in r)
    assert {"rich", "Pygments"} <= {x["nombre"] for x in p.listar()}
    subprocess.run([sys.executable, "-c", "import rich.table"], check=True,
                   env={"PYTHONPATH": str(p.dir)})
    assert p.instalar("rich") == []
    assert p.quitar("rich") and not (p.dir / "rich").exists()
    with pytest.raises(ErrorUsuario, match="código compilado"):
        p.instalar("numpy")
    with pytest.raises(ErrorUsuario, match="No existe"):
        p.instalar("paquete-que-no-existe-zzzq")
    with pytest.raises(ErrorUsuario):
        p.instalar("../malo")

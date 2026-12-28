"""Servidor de desarrollo: la misma interfaz y el mismo motor, en un navegador.

Uso: python tools/servidor.py [--puerto 8000] [--datos carpeta]
"""
import argparse
import json
import subprocess
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(__file__).parents[1]
sys.path.insert(0, str(BASE / "app/src/main/python"))
from motor import api

eventos, cond = [], threading.Condition()
proceso = None


def publicar(texto):
    with cond:
        eventos.append(json.loads(texto))
        cond.notify_all()


def correr(cfg):
    global proceso
    parar()
    proceso = p = subprocess.Popen([sys.executable, str(BASE / "tools/proceso.py")],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   text=True, encoding="utf-8")
    enviar(cfg)
    corrida = json.loads(cfg)["corrida"]

    def bombear():
        for linea in p.stdout:
            if not linea.endswith("\n"):
                break  # línea a medias: el proceso se detuvo
            publicar(json.dumps({**json.loads(linea), "corrida": corrida}))
        p.wait()
        publicar(json.dumps({"t": "muerto", "corrida": corrida}))
    threading.Thread(target=bombear, daemon=True).start()
    return True


def enviar(texto):
    if proceso and proceso.poll() is None:
        proceso.stdin.write(texto + "\n")
        proceso.stdin.flush()
    return True


def parar():
    if proceso and proceso.poll() is None:
        proceso.kill()
    return True


HOST = {"correr": correr, "enviar": enviar, "parar": parar, "tema": lambda *_: True,
        "teclado": lambda *_: True}


class Pedido(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, datos):
        cuerpo = json.dumps(datos).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        try:
            self.wfile.write(cuerpo)
        except BrokenPipeError:
            pass  # la página se recargó mientras esperaba

    def do_POST(self):
        m = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        nombre, args = m["m"], m["a"]
        if nombre == "eventos":
            desde, limite = args[0], time.time() + 20
            with cond:
                while len(eventos) <= desde and time.time() < limite:
                    cond.wait(1)
                return self._json({"ok": True, "v": eventos[desde:]})
        if nombre.startswith("host."):
            f = HOST.get(nombre[5:])
            if not f:
                return self._json({"ok": False, "e": "Esta función solo está en la app Android."})
            return self._json({"ok": True, "v": f(*args)})
        self._json(json.loads(api.llamar(nombre, json.dumps(args))))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=8000)
    ap.add_argument("--datos", default=str(BASE / ".datos"))
    op = ap.parse_args()
    api.iniciar(op.datos, op.datos + "/cache")
    print(f"PyBoceto en http://localhost:{op.puerto}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", op.puerto), partial(
        Pedido, directory=str(BASE / "app/src/main/assets/www"))).serve_forever()

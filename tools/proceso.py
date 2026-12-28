"""Lado escritorio del ejecutor: habla JSON por líneas en stdin/stdout."""
import os
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "app/src/main/python"))
from motor import ejecutor

salida = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
entrada = os.fdopen(os.dup(0), encoding="utf-8")
cfg = entrada.readline()


def leer():
    for linea in entrada:
        ejecutor.recibir(linea)


threading.Thread(target=leer, daemon=True).start()
ejecutor.ejecutar(cfg, lambda s: salida.write(s + "\n"))
salida.flush()
os._exit(0)

"""Archivos del espacio de trabajo. Todas las rutas son relativas a la raíz."""
import os
import shutil
import tempfile
import zipfile
from pathlib import Path

from . import ejemplos


class ErrorUsuario(Exception):
    """Error con un mensaje pensado para mostrarse tal cual en la interfaz."""


class Archivos:
    def __init__(self, raiz):
        self.raiz = Path(raiz).resolve()
        nuevo = not self.raiz.exists()
        self.raiz.mkdir(parents=True, exist_ok=True)
        if nuevo:
            self.restaurar_ejemplos()

    def restaurar_ejemplos(self):
        for ruta, texto in ejemplos.EJEMPLOS.items():
            destino = self.raiz / ruta
            if not destino.exists():
                destino.parent.mkdir(parents=True, exist_ok=True)
                destino.write_text(texto, encoding="utf-8")
        return True

    def abs(self, ruta):
        p = (self.raiz / ruta).resolve()
        if p != self.raiz and self.raiz not in p.parents:
            raise ErrorUsuario("Esa ruta está fuera de tus proyectos.")
        return p

    def rel(self, p):
        try:
            return Path(p).resolve().relative_to(self.raiz).as_posix()
        except ValueError:
            return None

    def _nueva(self, ruta):
        partes = [x.strip() for x in ruta.split("/")]
        if any(x in ("", ".", "..") or "\0" in x or "\\" in x for x in partes):
            raise ErrorUsuario("Ese nombre no es válido.")
        p = self.abs("/".join(partes))
        if p.exists():
            raise ErrorUsuario(f"Ya existe «{p.name}».")
        return p

    def arbol(self):
        def listar(d):
            hijos = [x for x in d.iterdir()
                     if x.name != "__pycache__" and not x.name.startswith(".")]
            hijos.sort(key=lambda x: (x.is_file(), x.name.lower()))
            return [
                {"nombre": x.name, "ruta": self.rel(x), "hijos": listar(x)} if x.is_dir()
                else {"nombre": x.name, "ruta": self.rel(x), "bytes": x.stat().st_size}
                for x in hijos if not x.is_symlink()
            ]
        return listar(self.raiz)

    def leer(self, ruta):
        p = self.abs(ruta)
        if not p.is_file():
            raise ErrorUsuario(f"No encuentro «{ruta}».")
        if p.stat().st_size > 2_000_000:
            raise ErrorUsuario("El archivo supera 2 MB: es demasiado grande para el editor.")
        try:
            texto = p.read_bytes().decode("utf-8-sig")
        except UnicodeDecodeError:
            raise ErrorUsuario("Este archivo no es de texto UTF-8, no se puede editar.")
        return texto.replace("\r\n", "\n").replace("\r", "\n")

    def escribir(self, ruta, texto):
        """Escritura atómica: si la app se cierra a mitad, no se pierde lo anterior."""
        p = self.abs(ruta)
        if not p.parent.is_dir():
            raise ErrorUsuario("La carpeta de este archivo ya no existe.")
        fd, tmp = tempfile.mkstemp(dir=p.parent, prefix=".guardando-")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(texto.encode("utf-8", "surrogatepass"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, p)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return True

    def crear(self, ruta, texto=""):
        p = self._nueva(ruta)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(texto, encoding="utf-8")
        return self.rel(p)

    def carpeta(self, ruta):
        p = self._nueva(ruta)
        p.mkdir(parents=True)
        return self.rel(p)

    def _libre(self, p):
        base, ext, n = p.stem, p.suffix, 2
        while p.exists():
            p = p.with_name(f"{base}_{n}{ext}")
            n += 1
        return p

    def importar(self, nombre, texto):
        """Guarda un archivo que llega de fuera sin pisar los existentes."""
        nombre = Path(nombre.replace("\\", "/")).name or "importado.py"
        p = self._libre(self.abs(nombre))
        self.escribir(self.rel(p), texto)
        return self.rel(p)

    def renombrar(self, ruta, nueva):
        origen = self.abs(ruta)
        if origen == self.raiz or not origen.exists():
            raise ErrorUsuario("Ese archivo ya no existe.")
        destino = self._nueva(nueva)
        if origen in destino.parents:
            raise ErrorUsuario("No se puede mover una carpeta dentro de sí misma.")
        destino.parent.mkdir(parents=True, exist_ok=True)
        origen.rename(destino)
        return self.rel(destino)

    def duplicar(self, ruta):
        p = self.abs(ruta)
        if not p.is_file():
            raise ErrorUsuario("Solo se pueden duplicar archivos.")
        destino = self._libre(p.with_name(f"{p.stem}_copia{p.suffix}"))
        shutil.copyfile(p, destino)
        return self.rel(destino)

    def borrar(self, ruta):
        p = self.abs(ruta)
        if p == self.raiz:
            raise ErrorUsuario("No se puede borrar la carpeta principal.")
        shutil.rmtree(p) if p.is_dir() else p.unlink()
        return True

    def buscar(self, texto, limite=200):
        """Busca texto (sin distinguir mayúsculas) en todos los archivos."""
        res, aguja = [], texto.lower()
        if not aguja:
            return res
        for p in sorted(self.raiz.rglob("*")):
            if not p.is_file() or "__pycache__" in p.parts or p.stat().st_size > 1_000_000:
                continue
            try:
                lineas = p.read_text("utf-8").splitlines()
            except UnicodeDecodeError:
                continue
            for i, linea in enumerate(lineas, 1):
                col = linea.lower().find(aguja)
                if col >= 0:
                    res.append({"ruta": self.rel(p), "linea": i, "col": col,
                                "texto": linea.strip()[:160]})
                    if len(res) >= limite:
                        return res
        return res

    def comprimir(self, destino):
        """Copia de seguridad de todos los proyectos en un .zip."""
        with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
            for p in sorted(self.raiz.rglob("*")):
                if p.is_file() and "__pycache__" not in p.parts:
                    z.write(p, self.rel(p))
        return str(destino)

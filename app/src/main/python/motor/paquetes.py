"""Instalador de paquetes de PyPI escritos en Python puro."""
import base64
import csv
import hashlib
import io
import json
import re
import shutil
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from importlib.metadata import distributions
from pathlib import Path

from packaging.requirements import InvalidRequirement, Requirement
from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.utils import canonicalize_name
from packaging.version import InvalidVersion, Version

from .archivos import ErrorUsuario

INDICE = "https://pypi.org/pypi"
MAX_BYTES = 60_000_000
PYTHON = Version(".".join(map(str, sys.version_info[:3])))


def _bajar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": "PyBoceto/1.0"})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        datos = r.read(MAX_BYTES + 1)
    if len(datos) > MAX_BYTES:
        raise ErrorUsuario("El paquete es demasiado grande.")
    return datos


class Paquetes:
    def __init__(self, carpeta):
        self.dir = Path(carpeta)
        self.dir.mkdir(parents=True, exist_ok=True)

    def _instalados(self):
        return {canonicalize_name(d.metadata["Name"]): d
                for d in distributions(path=[str(self.dir)]) if d.metadata["Name"]}

    def listar(self):
        return sorted(({"nombre": d.metadata["Name"], "version": d.version,
                        "resumen": d.metadata["Summary"] or ""}
                       for d in self._instalados().values()), key=lambda x: x["nombre"].lower())

    def instalar(self, texto):
        try:
            req = Requirement(texto.strip())
        except InvalidRequirement:
            raise ErrorUsuario("Escribe el nombre del paquete, por ejemplo: rich")
        if req.url:
            raise ErrorUsuario("Solo se pueden instalar paquetes de PyPI.")
        # Primero se resuelve y descarga todo; solo entonces se toca la carpeta.
        plan = {}
        try:
            self._resolver(req, plan, self._instalados())
        except urllib.error.URLError:
            raise ErrorUsuario("No hay conexión con PyPI. Revisa tu internet.")
        for nombre, (_, rueda) in plan.items():
            self.quitar(nombre)
            self._extraer(rueda)
        return [f"{n} {v}" for n, (v, _) in plan.items()]

    def _resolver(self, req, plan, hay):
        nombre = canonicalize_name(req.name)
        if nombre in plan:
            if not req.specifier.contains(plan[nombre][0], prereleases=True):
                raise ErrorUsuario(f"Hay versiones incompatibles de «{req.name}».")
            return
        if nombre in hay and req.specifier.contains(hay[nombre].version, prereleases=True) \
                and not req.extras:
            return
        version, archivo = self._elegir(req)
        rueda = _bajar(archivo["url"])
        if hashlib.sha256(rueda).hexdigest() != archivo["digests"]["sha256"]:
            raise ErrorUsuario(f"La descarga de «{req.name}» llegó dañada. Inténtalo otra vez.")
        plan[nombre] = (version, rueda)
        for dep in self._dependencias(rueda):
            if dep.marker is None or any(dep.marker.evaluate({"extra": e})
                                         for e in (req.extras or {""})):
                self._resolver(dep, plan, hay)

    @staticmethod
    def _elegir(req):
        try:
            datos = json.loads(_bajar(f"{INDICE}/{urllib.parse.quote(req.name)}/json"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise ErrorUsuario(f"No existe el paquete «{req.name}» en PyPI.")
            raise
        candidatas, hay_nativas = [], False
        for texto, archivos in datos["releases"].items():
            try:
                version = Version(texto)
            except InvalidVersion:
                continue
            if not req.specifier.contains(version, prereleases=None):
                continue
            if version.is_prerelease and not req.specifier.prereleases:
                continue
            for a in archivos:
                if a["yanked"] or a["packagetype"] != "bdist_wheel":
                    continue
                try:
                    if a["requires_python"] and PYTHON not in SpecifierSet(a["requires_python"]):
                        continue
                except InvalidSpecifier:
                    continue
                if re.search(r"-(py3|py2\.py3|py3\d*)-none-any\.whl$", a["filename"]):
                    candidatas.append((version, a))
                else:
                    hay_nativas = True
        if candidatas:
            return max(candidatas, key=lambda x: x[0])
        if hay_nativas:
            raise ErrorUsuario(f"«{req.name}» contiene código compilado y no se puede instalar "
                               "desde el teléfono. Solo funcionan paquetes de Python puro.")
        raise ErrorUsuario(f"No hay ninguna versión de «{req.name}» compatible.")

    @staticmethod
    def _dependencias(rueda):
        with zipfile.ZipFile(io.BytesIO(rueda)) as z:
            meta = next(n for n in z.namelist()
                        if n.endswith(".dist-info/METADATA") and n.count("/") == 1)
            texto = z.read(meta).decode("utf-8")
        cabecera = texto.split("\n\n", 1)[0]
        return [Requirement(x.split(":", 1)[1].strip())
                for x in cabecera.splitlines() if x.startswith("Requires-Dist:")]

    def _extraer(self, rueda):
        """Extrae en una carpeta temporal, valida las rutas y luego mueve."""
        with tempfile.TemporaryDirectory(dir=self.dir.parent) as tmp:
            base, puestos = Path(tmp).resolve(), []
            with zipfile.ZipFile(io.BytesIO(rueda)) as z:
                info = next(n for n in z.namelist() if n.endswith(".dist-info/METADATA")).split("/")[0]
                for n in z.namelist():
                    if n.endswith("/"):
                        continue
                    m = re.match(r"[^/]+\.data/(\w+)/(.+)", n)
                    if m and m[1] not in ("purelib", "platlib"):
                        continue
                    rel = m[2] if m else n
                    destino = (base / rel).resolve()
                    if base not in destino.parents:
                        raise ErrorUsuario("El paquete contiene rutas no permitidas.")
                    destino.parent.mkdir(parents=True, exist_ok=True)
                    destino.write_bytes(z.read(n))
                    if not rel.endswith(".dist-info/RECORD"):
                        puestos.append(rel)
            filas = io.StringIO()
            w = csv.writer(filas, lineterminator="\n")
            for rel in puestos:
                h = base64.urlsafe_b64encode(hashlib.sha256((base / rel).read_bytes()).digest())
                w.writerow([rel, "sha256=" + h.rstrip(b"=").decode(), (base / rel).stat().st_size])
            w.writerow([f"{info}/RECORD", "", ""])
            (base / info / "RECORD").write_text(filas.getvalue())
            for rel in [*puestos, f"{info}/RECORD"]:
                destino = self.dir / rel
                destino.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(base / rel, destino)

    def quitar(self, nombre):
        d = self._instalados().get(canonicalize_name(nombre))
        if not d:
            return False
        raiz = self.dir.resolve()
        carpetas = set()
        for f in d.files or []:
            p = Path(d.locate_file(f)).resolve()
            if raiz in p.parents:
                p.unlink(missing_ok=True)
                carpetas.update(x for x in p.parents if raiz in x.parents)
        for c in sorted(carpetas, key=lambda x: -len(x.parts)):
            shutil.rmtree(c / "__pycache__", ignore_errors=True)
            if c.is_dir() and not any(c.iterdir()):
                c.rmdir()
        return True

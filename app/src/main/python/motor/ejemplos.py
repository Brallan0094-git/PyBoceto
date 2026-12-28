"""Programas de muestra que se copian la primera vez que se abre la app."""
EJEMPLOS = {
    "hola.py": '''# ¡Bienvenida, bienvenido a PyBoceto!
# Pulsa el botón ▶ de arriba para ejecutar este programa.

nombre = input("¿Cómo te llamas? ")
print(f"¡Hola, {nombre}! Tu nombre tiene {len(nombre)} letras.")

for numero in range(1, 4):
    print("Trazo", numero, "~" * numero * 4)
''',
    "ejemplos/adivina.py": '''"""Juego: adivina el número secreto."""
import random


def jugar(maximo=50):
    secreto = random.randint(1, maximo)
    intentos = 0
    print(f"Estoy pensando un número del 1 al {maximo}.")
    while True:
        texto = input("Tu número: ")
        if not texto.isdigit():
            print("Escribe solo cifras, por favor.")
            continue
        intentos += 1
        numero = int(texto)
        if numero < secreto:
            print("Más alto.")
        elif numero > secreto:
            print("Más bajo.")
        else:
            print(f"¡Correcto! Lo lograste en {intentos} intentos.")
            return


if __name__ == "__main__":
    jugar()
''',
    "ejemplos/tareas.py": '''"""Lista de tareas que se guarda en un archivo JSON."""
import json
from dataclasses import asdict, dataclass
from pathlib import Path

ARCHIVO = Path("tareas.json")


@dataclass
class Tarea:
    texto: str
    hecha: bool = False


def cargar():
    if not ARCHIVO.exists():
        return []
    return [Tarea(**d) for d in json.loads(ARCHIVO.read_text())]


def guardar(tareas):
    ARCHIVO.write_text(json.dumps([asdict(t) for t in tareas], indent=2))


tareas = cargar()
while True:
    for i, tarea in enumerate(tareas, 1):
        print(i, "[x]" if tarea.hecha else "[ ]", tarea.texto)
    orden = input("\\nNueva tarea, número para marcar, o salir: ").strip()
    if orden == "salir":
        break
    if orden.isdigit() and 1 <= int(orden) <= len(tareas):
        tareas[int(orden) - 1].hecha ^= True
    elif orden:
        tareas.append(Tarea(orden))
    guardar(tareas)
''',
    "ejemplos/depurar.py": '''"""Practica con el depurador.

1. Toca el número de una línea para poner un punto de pausa.
2. Pulsa el botón del insecto.
3. Avanza paso a paso y mira cómo cambian las variables.
"""


def factorial(n):
    resultado = 1
    for i in range(2, n + 1):
        resultado *= i
    return resultado


valores = [factorial(n) for n in range(1, 6)]
print(valores)
''',
}

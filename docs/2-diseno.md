# Fase 2 · Diseño

**Idea:** un plano de ingeniería (cianotipo) trazado a mano. La cuadrícula aporta lo tecnológico; el lápiz, lo cercano.

## Lenguaje visual
- **Color.** Tema «Plano azul» (tiza sobre `#0c2c5e`) y «Hoja blanca» (tinta azul sobre papel). El coral se reserva para errores y detener; el ámbar, para avisos y clases.
- **Trazo.** Iconos, botón Ejecutar y diálogos se dibujan con rough.js, con semilla fija para que no tiemblen.
- **Letra.** Architects Daughter en rótulos, Patrick Hand en la interfaz y JetBrains Mono en el código, sin ligaduras para que `==` se vea como dos signos.

## Pantalla
```
┌ ☰  hola.py ×            >_  🐞  ▶ ┐  archivos, consola, depurar, ejecutar
│ 1 │ código sobre cuadrícula        │  tocar un número = punto de pausa
├ ✓ Sin errores                 4:12 ┤  explica el error de la línea actual
│ ↶ ↷ │ print()  if  for …       │ 📐 │  fichas por contexto · herramientas
│ ⇤ ⇥ │ (  :  .  =  "  '  …      │ ✥  │  símbolos · mando de cursor
└────────────────────────────────────┘
```

## Reglas
- Botones de navegación de 44 px; la barra de teclas nunca quita el foco ni cierra el teclado.
- El botón Atrás cierra siempre la capa de encima.
- En tabletas la consola aparece junto al código.
- Todo se guarda solo.

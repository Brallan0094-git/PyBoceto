// Iconos y marcos con trazo de lápiz, generados con rough.js.
import rough from "roughjs";

const gen = rough.generator();
const TRAZOS = {
  menu: "M4 6H20M4 12H17M4 18H20", cerrar: "M6 6 18 18M18 6 6 18", mas: "M12 5V19M5 12H19",
  puntos: "M12 5v.6M12 12v.6M12 19v.6", correr: "M8 5 19 12 8 19Z", parar: "M7 7H17V17H7Z",
  insecto: "M8 10a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0ZM8 12H4M8 16 5 19M16 12h4M16 16l3 3M9 7 7 4M15 7l2-3M12 9v9",
  buscar: "M10.5 5a5.5 5.5 0 1 0 .1 0ZM15 15l5 5", deshacer: "M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H9",
  rehacer: "M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h5", formato: "M4 6H20M8 11H20M8 16H16M4 20H12",
  esquema: "M5 5H10V9H5ZM14 11H19V15H14ZM14 17H19V21H14ZM7 9V19H14M7 13H14",
  archivo: "M7 3h7l4 4v14H7ZM14 3v4h4", carpeta: "M3 7h6l2 2h10v10H3Z",
  carpetaMas: "M3 7h6l2 2h10v10H3ZM12 11v6M9 14h6", archivoMas: "M7 3h7l4 4v14H7ZM12 10v6M9 13h6",
  borrar: "M5 7H19M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5", editar: "M5 19l1-4L16 5l3 3L9 18Z",
  copiar: "M9 9H19V20H9ZM5 15V4H15", compartir: "M12 15V4M8 8l4-4 4 4M6 12v8h12v-8",
  importar: "M12 4v11M8 11l4 4 4-4M5 16v4h14v-4", exportar: "M12 15V4M8 8l4-4 4 4M5 16v4h14v-4",
  ajustes: "M4 7H11M15 7H20M4 17H8M12 17H20M13 5a2 2 0 1 0 .1 0M10 15a2 2 0 1 0 .1 0",
  libro: "M4 5h6l2 2 2-2h6v13h-6l-2 2-2-2H4ZM12 7v12", paquete: "M12 3l8 4v10l-8 4-8-4V7ZM4 7l8 4 8-4M12 11v10",
  terminal: "M3 5H21V19H3ZM7 9l3 3-3 3M12 15h5", consola: "M7 7l5 5-5 5M13 17h6",
  saltar: "M4 13a8 7 0 0 1 15-2M20 6l-1 5-5-1M11 18h2", entrar: "M12 4v10M8 10l4 4 4-4M11 19h2",
  salir: "M12 15V4M8 8l4-4 4 4M11 19h2", seguir: "M6 5V19M10 5l9 7-9 7Z",
  bien: "M5 13l4 5L19 6", aviso: "M12 4 21 20H3ZM12 10v5M12 17.4v.4", comentar: "M9 4 7 20M17 4l-2 16M4 9H20M3 15H19",
  ir: "M4 12H19M13 6l6 6-6 6", ayuda: "M9 9a3 3 0 1 1 3.5 3v2.5M12.3 18v.4", pegar: "M8 5H6v15h12V5h-2M9 3h6v4H9Z",
  mover: "M12 4v16M4 12h16M9 7l3-3 3 3M9 17l3 3 3-3M7 9l-3 3 3 3M17 9l3 3-3 3", tab: "M4 12H17M12 7l5 5-5 5M20 6V18",
  destab: "M20 12H7M12 7l-5 5 5 5M4 6V18", regla: "M4 15 15 4l5 5L9 20ZM8 11l2 2M11 8l2 2M14 5l2 2",
};
const cache = {};

export function icono(nombre, tam = 24) {
  if (!cache[nombre]) {
    const d = gen.path(TRAZOS[nombre], { roughness: 0.55, bowing: 1, seed: 7, disableMultiStroke: true, preserveVertices: true });
    cache[nombre] = d.sets.map((s) => gen.opsToPath(s, 2)).join("");
  }
  return `<svg class="ic" viewBox="0 0 24 24" width="${tam}" height="${tam}" aria-hidden="true"><path d="${cache[nombre]}"/></svg>`;
}

/** Dibuja un marco a mano alrededor de `el` y lo redibuja si cambia de tamaño. */
export function marco(el, { relleno = false, semilla = 3 } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "marco");
  svg.setAttribute("aria-hidden", "true");
  el.prepend(svg);
  el.classList.add("con-marco");
  const pintar = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (w < 8 || h < 8) return;
    const d = gen.rectangle(2.5, 2.5, w - 5, h - 5, {
      roughness: 1.1, bowing: 0.8, seed: semilla,
      ...(relleno ? { fill: "x", fillStyle: "hachure", hachureGap: 5, hachureAngle: -52, fillWeight: 1 } : {}),
    });
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = d.sets.map((s) => `<path class="${s.type === "path" ? "borde" : "rayado"}" d="${gen.opsToPath(s, 1)}"/>`).join("");
  };
  new ResizeObserver(pintar).observe(el);
  pintar();
  return el;
}

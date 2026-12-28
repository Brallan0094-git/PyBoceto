// Piezas de interfaz: elementos, avisos, diálogos y paneles deslizantes.
import { icono, marco } from "./boceto.js";

export const $ = (s, r = document) => r.querySelector(s);

export function h(etiqueta, props = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...hijos.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

export function boton(ic, titulo, onclick, clase = "bi") {
  return h("button", { class: clase, "aria-label": titulo, title: titulo, onclick, html: icono(ic), type: "button" });
}

export function filaIcono(ic, texto, onclick, extra = {}) {
  return h("button", { class: `fila ${extra.clase || ""}`, type: "button", onclick },
    h("span", { html: icono(ic) }), h("span", { class: "fila-t" }, texto,
      extra.sub ? h("small", {}, extra.sub) : null), extra.fin || null);
}

// ---- pila de capas: el botón Atrás de Android cierra la de arriba ----
const capas = [];
export function abrirCapa(cerrar) {
  const c = { cerrar };
  capas.push(c);
  return () => { const i = capas.indexOf(c); if (i >= 0) capas.splice(i, 1); };
}
export function atras() {
  const c = capas[capas.length - 1];
  if (!c) return false;
  c.cerrar();
  return true;
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && atras()) e.preventDefault();
});

let relojAviso;
export function aviso(texto, tipo = "") {
  let el = $("#aviso");
  if (!el) document.body.append(el = h("div", { id: "aviso", role: "status" }));
  el.textContent = texto;
  el.className = `visible ${tipo}`;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => (el.className = ""), Math.max(2600, texto.length * 60));
}

/** Ejecuta una acción y muestra su error, si lo hay. */
export async function intentar(f) {
  try { return await f(); } catch (e) { aviso(e.message, "error"); return undefined; }
}

/** Quita el foco del código para que el teclado no siga escribiendo detrás de un panel. */
export const soltarFoco = () => document.activeElement?.blur?.();

function velo(clase, contenido, alCerrar) {
  soltarFoco();
  const v = h("div", { class: `velo ${clase}` }, contenido);
  let abierta = true;
  const cerrar = (valor) => {
    if (!abierta) return;
    abierta = false;
    soltar();
    v.classList.add("sale");
    setTimeout(() => v.remove(), 180);
    alCerrar?.(valor);
  };
  const soltar = abrirCapa(() => cerrar());
  v.addEventListener("click", (e) => { if (e.target === v) cerrar(); });
  document.body.append(v);
  return cerrar;
}

export function dialogo({ titulo, texto, valor, ayuda, si = "Aceptar", peligro }) {
  const pide = valor !== undefined;
  return new Promise((listo) => {
    const campo = pide && h("input", { type: "text", value: valor, autocapitalize: "off", autocorrect: "off", autocomplete: "off", spellcheck: "false", "aria-label": titulo });
    const form = h("form", { class: "dialogo", role: "dialog", "aria-label": titulo, onsubmit: (e) => {
      e.preventDefault();
      if (!pide || campo.value.trim()) cerrar(pide ? campo.value.trim() : true);
    } },
    h("h2", {}, titulo), texto && h("p", {}, texto), campo, ayuda && h("small", {}, ayuda),
    h("div", { class: "acciones" },
      h("button", { type: "button", class: "plano", onclick: () => cerrar() }, "Cancelar"),
      marco(h("button", { type: "submit", class: `principal ${peligro ? "peligro" : ""}` }, si))));
    marco(form, { semilla: 9 });
    const cerrar = velo("centro", form, (v) => listo(v ?? null));
    if (campo) {
      campo.focus();
      const punto = valor.lastIndexOf("."), barra = valor.lastIndexOf("/") + 1;
      campo.setSelectionRange(barra, punto > barra ? punto : valor.length);
    }
  });
}

/** Panel que sube desde abajo. Devuelve {cuerpo, cerrar}. */
export function hoja(titulo, contenido, { alCerrar } = {}) {
  const cuerpo = h("div", { class: "hoja-cuerpo" }, contenido);
  const panel = h("section", { class: "hoja", role: "dialog", "aria-label": titulo },
    h("header", {}, h("h2", {}, titulo), boton("cerrar", "Cerrar", () => cerrar())), cuerpo);
  const cerrar = velo("abajo", panel, alCerrar);
  return { cuerpo, cerrar };
}

export function menu(titulo, opciones) {
  const s = hoja(titulo, opciones.filter(Boolean).map(([ic, texto, f, extra]) =>
    filaIcono(ic, texto, () => { s.cerrar(); f(); }, extra)));
  return s;
}

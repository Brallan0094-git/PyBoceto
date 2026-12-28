// Consola: salida con colores ANSI, entrada de teclado y enlaces a los errores.
import { h, boton, aviso } from "./ui.js";

const MAX = 2000;            // líneas visibles
const MAX_COLA = 400_000;    // caracteres en espera de dibujarse
const COLORES = ["", "rojo", "verde", "amarillo", "azul", "violeta", "cian", "blanco"];

export class Consola {
  constructor({ enviar, parar, cerrar, irA, repetir }) {
    Object.assign(this, { enviar, irA });
    this.historial = [];
    this.pos = 0;
    this.lienzo = h("div", { class: "salida", role: "log", tabindex: "0" });
    this.titulo = h("h2", {}, "Consola");
    this.estado = h("span", { class: "estado" });
    this.campo = h("input", { type: "text", autocapitalize: "off", autocorrect: "off", autocomplete: "off", spellcheck: "false", "aria-label": "Entrada del programa", enterkeyhint: "send" });
    this.entrada = h("form", { class: "entrada", onsubmit: (e) => { e.preventDefault(); this.mandar(); } },
      boton("deshacer", "Entrada anterior", () => this.recordar(-1)), this.campo, h("button", { type: "submit", class: "mandar" }, "Enviar"));
    this.campo.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); this.recordar(e.key === "ArrowUp" ? -1 : 1); }
    });
    this.bParar = boton("parar", "Detener", parar, "bi peligro");
    this.bRepetir = boton("correr", "Ejecutar otra vez", repetir);
    this.el = h("section", { id: "consola", "aria-label": "Consola" },
      h("header", {}, boton("cerrar", "Volver al editor", cerrar, "bi volver"), h("div", { class: "titulo" }, this.titulo, this.estado),
        this.bParar, this.bRepetir,
        boton("copiar", "Copiar salida", () => navigator.clipboard.writeText(this.lienzo.innerText).then(() => aviso("Salida copiada"), () => aviso("No se pudo copiar", "error"))),
        boton("borrar", "Limpiar", () => this.limpiar())),
      this.lienzo, this.entrada);
    this.limpiar();
    this.marcha(false);
  }

  limpiar() {
    this.cola = [];
    this.enCola = 0;
    this.lienzo.replaceChildren();
    this.clase = "";
    this.linea = null;
    this.escape = "";
  }
  empezar(titulo, raiz) {
    this.limpiar();
    this.titulo.textContent = titulo;
    this.raiz = raiz;
    this.sangria = "";
    this.marcha(true);
  }
  marcha(si, texto) {
    this.el.classList.toggle("corriendo", si);
    this.el.classList.remove("pide");
    this.estado.textContent = texto ?? (si ? "en marcha…" : "");
  }

  nueva(clase = "") {
    this.linea = h("div", { class: `ln ${clase}` });
    this.lienzo.append(this.linea);
    return this.linea;
  }
  /** Encola la salida. Se dibuja por tandas y con descansos para que los botones siempre respondan. */
  escribir(texto, canal) {
    const ult = this.cola[this.cola.length - 1];
    if (ult && ult[1] === canal && ult[0].length < 32768) ult[0] += texto; else this.cola.push([texto, canal]);
    this.enCola += texto.length;
    while (this.enCola > MAX_COLA && this.cola.length > 1) this.enCola -= this.cola.shift()[0].length;
    this.reloj ||= setTimeout(() => {
      const t = performance.now();
      this.vaciar();
      this.descanso = Math.min(500, Math.max(16, (performance.now() - t) * 3));
    }, this.descanso || 16);
  }
  vaciar() {
    clearTimeout(this.reloj);
    this.reloj = null;
    const cola = this.cola;
    this.cola = [];
    this.enCola = 0;
    if (!cola.length) return;
    // Lo que se iría de la pantalla no llega a dibujarse.
    let i = cola.length, lineas = 0;
    while (i > 0 && lineas < MAX) lineas += cola[--i][0].split("\n").length - 1;
    if (i > 0) { this.lienzo.replaceChildren(); this.linea = null; }
    for (const [texto, canal] of cola.slice(i)) this.dibujar(texto, canal);
  }
  dibujar(texto, canal) {
    const abajo = this.lienzo.scrollHeight - this.lienzo.scrollTop - this.lienzo.clientHeight < 60;
    texto = this.escape + texto;
    this.escape = "";
    const corte = texto.match(/\x1b(\[[\d;?]*)?$/);
    if (corte) { this.escape = corte[0]; texto = texto.slice(0, corte.index); }
    let trozos = texto.split("\n");
    if (trozos.length > MAX) { this.lienzo.replaceChildren(); this.linea = null; trozos = trozos.slice(-MAX); }
    trozos.forEach((s, i) => {
      if (!this.linea) this.nueva();
      this.trozo(s, canal);
      if (i < trozos.length - 1) { this.enlazar(this.linea); if (!this.linea.childNodes.length) this.linea.append("\u200b"); this.linea = null; }
    });
    while (this.lienzo.childElementCount > MAX) this.lienzo.firstChild.remove();
    if (abajo) this.lienzo.scrollTop = this.lienzo.scrollHeight;
  }
  trozo(s, canal) {
    s = s.replace(/\r$/, "");
    const partes = s.split(/(\x1b\[[\d;?]*[A-Za-z]|\r)/);
    for (const p of partes) {
      if (!p) continue;
      if (p === "\r") { this.linea.replaceChildren(); continue; }
      const m = p.match(/^\x1b\[([\d;?]*)([A-Za-z])$/);
      if (!m) { this.linea.append(h("span", { class: `${canal} ${this.clase}` }, p)); continue; }
      if (m[2] === "m") for (const n of (m[1] || "0").split(";").map(Number)) {
        if (n === 0) this.clase = "";
        else if (n === 1) this.clase += " negrita";
        else if ((n >= 31 && n <= 37) || (n >= 91 && n <= 97)) this.clase = this.clase.replace(/ a-\w+/g, "") + " a-" + COLORES[n % 10];
      } else if (m[2] === "J") { this.lienzo.replaceChildren(); this.nueva(); }
    }
  }
  enlazar(linea) {
    const m = linea.textContent.match(/^\s*File "(.+)", line (\d+)/);
    if (!m || !this.raiz || !m[1].startsWith(this.raiz + "/")) return;
    const ruta = m[1].slice(this.raiz.length + 1);
    linea.replaceChildren(h("button", { type: "button", class: "enlace", onclick: () => this.irA(ruta, +m[2]) }, `→ ${ruta}, línea ${m[2]}`), linea.textContent.slice(m[0].length));
  }
  nota(texto, clase) {
    this.vaciar();
    this.linea = null;
    this.nueva(clase).append(texto);
    this.linea = null;
    this.lienzo.scrollTop = this.lienzo.scrollHeight;
  }

  pedir() {
    this.vaciar();
    this.el.classList.add("pide");
    this.campo.value = this.sangria || "";
    this.campo.focus({ preventScroll: true });
    this.lienzo.scrollTop = this.lienzo.scrollHeight;
  }
  mandar() {
    let s = this.campo.value;
    // La sangría que se pone sola no cuenta: Enter en una línea vacía cierra el bloque.
    if (this.interactivo && !s.trim()) s = "";
    if (!this.el.classList.contains("pide")) return;
    this.el.classList.remove("pide");
    this.escribir(s + "\n", "eco");
    this.vaciar();
    if (s.trim()) this.historial.push(s);
    this.pos = this.historial.length;
    if (this.interactivo) this.sangria = s.trim() ? s.match(/^\s*/)[0] + (/:\s*$/.test(s) ? "    " : "") : "";
    this.campo.value = "";
    this.enviar(s);
  }
  recordar(d) {
    const n = Math.min(Math.max(this.pos + d, 0), this.historial.length);
    this.pos = n;
    this.campo.value = this.historial[n] ?? "";
    this.campo.focus();
  }
}

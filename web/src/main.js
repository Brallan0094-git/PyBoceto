// Pantalla principal: une archivos, editor, consola, depurador y herramientas.
import "./compat.js";
import "@fontsource/architects-daughter/400.css";
import "@fontsource/patrick-hand/400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-ext-400.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "./estilo.css";
import { llamar, alEvento, esAndroid } from "./puente.js";
import { ajustes, guardarAjustes } from "./ajustes.js";
import { $, h, boton, filaIcono, aviso, intentar, dialogo, hoja, menu, atras, abrirCapa, soltarFoco } from "./ui.js";
import { icono, marco } from "./boceto.js";
import { Editor, verDoc } from "./editor.js";
import { crearTeclas } from "./teclas.js";
import { Consola } from "./consola.js";

let info, ed, consola, teclas, arbol = [];
let abiertos = [];                 // rutas con pestaña
const sucios = new Map();          // ruta -> temporizador de guardado
const problemas = new Map();
const corrida = { id: Date.now(), viva: false, depura: false, pausada: false };
let ultima = null;

// ---------------------------------------------------------------- estructura
const nomBase = (r) => r.split("/").pop();
const tabs = h("nav", { class: "tabs desliza", "aria-label": "Archivos abiertos" });
const bCorrer = h("button", { type: "button", class: "correr", "aria-label": "Ejecutar", onclick: () => corrida.viva ? detener() : ejecutar(false) });
const bDepurar = boton("insecto", "Depurar paso a paso", () => ejecutar(true));
const bConsola = boton("consola", "Ver consola", () => verConsola(true));
const estado = h("button", { type: "button", id: "estado", onclick: verProblemas });
const panelDep = h("section", { id: "depurador", hidden: true, "aria-label": "Depurador" });
const vacio = h("div", { id: "vacio", hidden: true });
const zonaEd = h("div", { id: "editor" });

function montar() {
  ed = new Editor(zonaEd, {
    alCambiar: programarGuardado, alCursor: () => { teclas?.actualizar(); pintarEstado(); },
    alRevisar: (ruta, lista) => { problemas.set(ruta, lista); setTimeout(pintarEstado); },
    alPausas: (ruta, l) => { guardarAjustes({ pausas: { ...ajustes.pausas, [ruta]: l } }); if (corrida.pausada) orden({ orden: "pausas", pausas: todasLasPausas() }); },
  });
  ed.alLetra = (n) => { guardarAjustes({ letra: n }); aplicarAjustes(); };
  teclas = crearTeclas(ed, verHerramientas);
  consola = new Consola({
    enviar: (s) => llamar("host.enviar", JSON.stringify({ t: "teclado", s })), parar: detener,
    cerrar: () => verConsola(false), irA: (r, l) => { verConsola(false); abrir(r, l); }, repetir: () => ultima && ultima(),
  });
  marco(bCorrer, { relleno: true, semilla: 5 });
  bCorrer.append(h("span", { class: "correr-ic" }));
  $("#app").append(
    h("header", { id: "barra" }, boton("menu", "Archivos", verArchivos), tabs, bConsola, bDepurar, bCorrer),
    h("main", {}, zonaEd, vacio), estado, panelDep, teclas.barra, consola.el);
  marco(vacio.appendChild(h("div", { class: "tarjeta" }, h("h2", {}, "Hoja en blanco"), h("p", {}, "Abre un archivo o crea uno nuevo para empezar."),
    h("button", { type: "button", class: "plano", onclick: verArchivos }, "Ver archivos"), h("button", { type: "button", class: "plano", onclick: () => nuevoArchivo() }, "Archivo nuevo"))));
  pintarCorrer();
}

function aplicarAjustes() {
  document.documentElement.dataset.tema = ajustes.tema;
  document.documentElement.style.setProperty("--letra", ajustes.letra + "px");
  ed.view.requestMeasure();
  llamar("host.tema", ajustes.tema === "plano").catch(() => {});
  llamar("host.teclado", ajustes.tecladoCodigo).catch(() => {});
}

function pintarEstado() {
  if (!ed.ruta) { estado.replaceChildren(); return; }
  const lista = problemas.get(ed.ruta) || [], aqui = ed.problemaEnCursor();
  const errores = lista.filter((p) => p.nivel === "error").length;
  const [l, c] = ed.cursor();
  estado.className = errores ? "con-errores" : lista.length ? "con-avisos" : "";
  estado.innerHTML = icono(lista.length ? "aviso" : "bien", 18);
  estado.append(h("span", { class: "estado-msg" }, aqui ? aqui.message
    : lista.length ? `${lista.length} ${lista.length === 1 ? "aviso" : "avisos"} · toca para ver` : "Sin errores"), h("span", { class: "lc" }, `${l}:${c + 1}`));
}

// ---------------------------------------------------------------- archivos
function programarGuardado(ruta) {
  clearTimeout(sucios.get(ruta));
  sucios.set(ruta, setTimeout(() => intentar(() => guardar(ruta)), 700));
}
async function guardar(ruta) {
  if (!sucios.has(ruta)) return;
  clearTimeout(sucios.get(ruta));
  const texto = ed.texto(ruta);
  sucios.delete(ruta);
  if (texto === undefined) return;
  try { await llamar("escribir", ruta, texto); } catch (e) { if (!sucios.has(ruta)) sucios.set(ruta, 0); throw e; }
}
const guardarTodo = () => Promise.all([...sucios.keys()].map(guardar));

function recordarSesion() { guardarAjustes({ tabs: abiertos, activa: ed.ruta }); }

async function abrir(ruta, linea, col) {
  await intentar(async () => {
    if (!abiertos.includes(ruta)) {
      ed.crear(ruta, await llamar("leer", ruta), ajustes.pausas[ruta]);
      if (!abiertos.includes(ruta)) abiertos.push(ruta);
    }
    if (ed.ruta !== ruta) ed.mostrar(ruta);
    if (linea) ed.ir(linea, col);
    pintarTabs();
    recordarSesion();
  });
}
async function cerrarTab(ruta, sinGuardar) {
  if (sinGuardar) { clearTimeout(sucios.get(ruta)); sucios.delete(ruta); }
  else if ((await intentar(() => guardar(ruta).then(() => true))) !== true) return;
  const i = abiertos.indexOf(ruta);
  if (i < 0) return;
  abiertos.splice(i, 1);
  const era = ed.ruta === ruta;
  ed.olvidar(ruta);
  problemas.delete(ruta);
  if (era && abiertos.length) ed.mostrar(abiertos[Math.max(0, i - 1)]);
  pintarTabs();
  pintarEstado();
  recordarSesion();
}
function pintarTabs() {
  tabs.replaceChildren(...abiertos.map((r) => {
    const activa = r === ed.ruta;
    return h("div", { class: `tab ${activa ? "activa" : ""}` },
      h("button", { type: "button", class: "tab-n", title: r, "aria-current": activa ? "page" : null, onclick: () => abrir(r) }, nomBase(r)),
      activa ? boton("cerrar", `Cerrar ${nomBase(r)}`, () => cerrarTab(r), "tab-x") : null);
  }));
  $(".activa", tabs)?.scrollIntoView({ inline: "nearest", block: "nearest" });
  vacio.hidden = !!ed.ruta;
  zonaEd.style.visibility = ed.ruta ? "" : "hidden";
  document.body.classList.toggle("sin-archivo", !ed.ruta);
}

async function verArchivos() {
  soltarFoco();
  const lista = h("div", { class: "arbol" });
  const capa = h("div", { class: "velo lado" }, h("aside", { class: "cajon", "aria-label": "Archivos" },
    h("header", {}, h("h1", {}, "PyBoceto"), boton("cerrar", "Cerrar", () => cerrar())),
    h("div", { class: "cajon-ac" },
      boton("archivoMas", "Archivo nuevo", () => { cerrar(); nuevoArchivo(); }), boton("carpetaMas", "Carpeta nueva", async () => {
        const n = await dialogo({ titulo: "Carpeta nueva", valor: "", si: "Crear" });
        if (n) { await intentar(() => llamar("carpeta", n)); pintar(); }
      }),
      boton("importar", "Importar un archivo", () => intentar(async () => { const r = await llamar("host.importar"); if (r) { cerrar(); abrir(await llamar("importar", r.nombre, r.texto)); } })),
      boton("buscar", "Buscar en todos los archivos", () => { cerrar(); buscarEnTodo(); }),
      boton("puntos", "Más", () => menu("Proyectos", [
        ["exportar", "Copia de seguridad (.zip)", () => intentar(async () => { await guardarTodo(); if (await llamar("host.exportar", await llamar("comprimir"), true)) aviso("Copia guardada"); })],
        ["libro", "Recuperar los ejemplos", () => intentar(async () => { await llamar("restaurarEjemplos"); pintar(); })],
      ]))), lista));
  let vivo = true;
  const soltar = abrirCapa(() => cerrar());
  const cerrar = () => { if (!vivo) return; vivo = false; soltar(); capa.classList.add("sale"); setTimeout(() => capa.remove(), 180); };
  capa.addEventListener("click", (e) => { if (e.target === capa) cerrar(); });
  document.body.append(capa);
  const plegadas = new Set();
  const nodo = (x, nivel) => {
    const opciones = boton("puntos", `Opciones de ${x.nombre}`, (e) => { e.stopPropagation(); opcionesDe(x, pintar); });
    const f = h("div", { class: `nodo ${x.ruta === ed.ruta ? "actual" : ""}`, style: `--nivel:${nivel}` },
      h("button", { type: "button", class: "nodo-b", onclick: () => {
        if (x.hijos) { plegadas.has(x.ruta) ? plegadas.delete(x.ruta) : plegadas.add(x.ruta); dibujar(); } else { cerrar(); abrir(x.ruta); }
      }, "aria-expanded": x.hijos ? String(!plegadas.has(x.ruta)) : null }, h("span", { html: icono(x.hijos ? "carpeta" : "archivo", 22) }), h("span", {}, x.nombre)), opciones);
    return [f, ...(x.hijos && !plegadas.has(x.ruta) ? x.hijos.flatMap((y) => nodo(y, nivel + 1)) : [])];
  };
  const dibujar = () => lista.replaceChildren(...(arbol.length ? arbol.flatMap((x) => nodo(x, 0)) : [h("p", { class: "nada" }, "Todavía no hay archivos.")]));
  const pintar = async () => { arbol = await llamar("arbol"); dibujar(); };
  await intentar(pintar);
}

function opcionesDe(x, refrescar) {
  const dentro = (r) => r === x.ruta || r.startsWith(x.ruta + "/");
  menu(x.nombre, [
    x.hijos && ["archivoMas", "Archivo nuevo aquí", async () => { if (await nuevoArchivo(x.ruta + "/")) atras(); }],
    ["editar", "Renombrar o mover", async () => {
      const n = await dialogo({ titulo: "Renombrar", valor: x.ruta, ayuda: "Usa / para mover a una carpeta." });
      if (!n || n === x.ruta) return;
      await intentar(async () => {
        await guardarTodo();
        const nueva = await llamar("mover", x.ruta, n);
        const afectadas = abiertos.filter(dentro), activa = ed.ruta, cambio = (r) => nueva + r.slice(x.ruta.length);
        const pausas = Object.fromEntries(Object.entries(ajustes.pausas).map(([k, v]) => [dentro(k) ? cambio(k) : k, v]));
        guardarAjustes({ pausas });
        for (const r of afectadas) await cerrarTab(r, true);
        for (const r of afectadas) await abrir(cambio(r));
        if (activa && !dentro(activa)) await abrir(activa);
        refrescar();
      });
    }],
    !x.hijos && ["copiar", "Duplicar", () => intentar(async () => { await guardarTodo(); await llamar("duplicar", x.ruta); refrescar(); })],
    !x.hijos && ["exportar", "Guardar en el teléfono", () => intentar(async () => { await guardarTodo(); if (await llamar("host.exportar", x.ruta, false)) aviso("Archivo guardado"); })],
    !x.hijos && ["compartir", "Compartir", () => intentar(async () => { await guardarTodo(); await llamar("host.compartir", x.ruta); })],
    ["borrar", "Borrar", async () => {
      const si = await dialogo({ titulo: `¿Borrar «${x.nombre}»?`, texto: x.hijos ? "Se borrará la carpeta con todo su contenido. No se puede deshacer." : "No se puede deshacer.", si: "Borrar", peligro: true });
      if (si) await intentar(async () => {
        await llamar("borrar", x.ruta);
        for (const r of abiertos.filter(dentro)) await cerrarTab(r, true);
        refrescar();
      });
    }, { clase: "peligro" }],
  ]);
}

async function nuevoArchivo(carpeta = "") {
  let n = await dialogo({ titulo: "Archivo nuevo", valor: carpeta + "programa.py", si: "Crear" });
  if (!n) return false;
  if (!/\.\w+$/.test(n)) n += ".py";
  const r = await intentar(() => llamar("crear", n));
  if (r) { await abrir(r); ed.view.focus(); }
  return !!r;
}

// ---------------------------------------------------------------- ejecutar
const todasLasPausas = () => {
  const r = {};
  for (const [ruta, l] of Object.entries({ ...ajustes.pausas, ...Object.fromEntries(abiertos.map((a) => [a, ed.pausas(a)])) })) if (l.length) r[`${info.raiz}/${ruta}`] = l;
  return r;
};
const orden = (m) => llamar("host.enviar", JSON.stringify({ t: "orden", ...m }));

function pintarCorrer() {
  $(".correr-ic", bCorrer).innerHTML = icono(corrida.viva ? "parar" : "correr", 26);
  bCorrer.classList.toggle("viva", corrida.viva);
  bCorrer.setAttribute("aria-label", corrida.viva ? "Detener" : "Ejecutar");
  bDepurar.disabled = corrida.viva;
}
function verConsola(si) {
  const ya = document.body.classList.contains("consola-abierta");
  if (si === ya) return;
  document.body.classList.toggle("consola-abierta", si);
  if (si) { verConsola.soltar = abrirCapa(() => verConsola(false)); bConsola.classList.remove("novedad"); if (!consola.el.classList.contains("pide")) document.activeElement?.blur?.(); }
  else { verConsola.soltar?.(); ed.view.requestMeasure(); }
}

async function lanzar(cfg, titulo) {
  await guardarTodo();
  Object.assign(corrida, { id: corrida.id + 1, viva: true, depura: !!cfg.depurar, pausada: false });
  cerrarDepurador();
  consola.interactivo = cfg.modo === "interactivo";
  consola.empezar(titulo, info.raiz);
  pintarCorrer();
  try {
    await llamar("host.correr", JSON.stringify({ corrida: corrida.id, raiz: info.raiz, paquetes: info.paquetes, ...cfg }));
  } catch (e) { terminar("no se pudo iniciar"); throw e; }
}
function ejecutar(depurar) {
  const ruta = ed.ruta;
  if (!ruta) return aviso("Abre primero un archivo de Python.");
  if (!/\.pyw?$/.test(ruta)) return aviso("Solo se pueden ejecutar archivos .py");
  ultima = () => abrir(ruta).then(() => ejecutar(false));
  return intentar(async () => {
    if (!depurar) verConsola(true);
    await lanzar({ archivo: `${info.raiz}/${ruta}`, depurar, pausas: depurar ? todasLasPausas() : {} }, nomBase(ruta));
  });
}
const interactivo = () => { ultima = interactivo; return intentar(async () => { verConsola(true); await lanzar({ modo: "interactivo" }, "Python interactivo"); }); };

function terminar(texto) {
  Object.assign(corrida, { viva: false, pausada: false });
  consola.marcha(false, texto);
  cerrarDepurador();
  pintarCorrer();
}
async function detener() {
  if (!corrida.viva) return;
  corrida.id++;
  await llamar("host.parar").catch(() => {});
  consola.nota("■ Detenido", "nota");
  terminar("detenido");
}

alEvento((e) => {
  if (e.corrida !== corrida.id) return;
  const abierta = document.body.classList.contains("consola-abierta");
  switch (e.t) {
    case "out": case "err": consola.escribir(e.s, e.t); if (!abierta) bConsola.classList.add("novedad"); break;
    case "pide": verConsola(true); consola.pedir(); break;
    case "pista": consola.nota("Pista: " + e.s, "pista"); break;
    case "pausa": pausar(e); break;
    case "reanuda": corrida.pausada = false; panelDep.classList.add("espera"); break;
    case "valor": pintarValor(e); break;
    case "fin":
      consola.nota(e.codigo ? `✗ Terminó con errores (código ${e.codigo})` : "✓ Programa terminado", "nota");
      if (corrida.depura) verConsola(true);
      terminar(e.codigo ? "con errores" : "terminado");
      break;
    case "muerto":
      if (corrida.viva) { consola.nota("■ El programa se cerró de forma inesperada", "nota"); terminar("cerrado"); }
  }
});

// ---------------------------------------------------------------- depurador
async function pausar(e) {
  corrida.pausada = true;
  verConsola(false);
  const [f] = e.pila, ruta = f.archivo.slice(info.raiz.length + 1);
  await abrir(ruta);
  ed.view.contentDOM.blur();
  document.body.classList.add("depurando");
  ed.marcarActual(f.linea);
  const b = (ic, t, o) => boton(ic, t, () => corrida.pausada && orden({ orden: o }));
  const campo = h("input", { type: "text", placeholder: "Evaluar una expresión…", autocapitalize: "off", autocorrect: "off", spellcheck: "false", "aria-label": "Evaluar una expresión" });
  panelDep.className = "";
  panelDep.hidden = false;
  panelDep.replaceChildren(
    h("div", { class: "dep-barra" }, h("span", { class: "dep-donde" }, `Línea ${f.linea}`, h("small", {}, e.pila.map((x) => x.nombre === "<module>" ? "programa" : x.nombre).reverse().join(" › "))),
      b("seguir", "Continuar", "seguir"), b("saltar", "Siguiente línea", "saltar"), b("entrar", "Entrar en la función", "entrar"), b("salir", "Salir de la función", "salir"), boton("parar", "Detener", detener, "bi peligro")),
    h("div", { class: "vars" }, e.variables.length ? e.variables.map((v) => h("div", { class: "var" }, h("b", {}, v.n), h("code", {}, v.v), h("small", {}, v.t))) : h("p", { class: "nada" }, "Todavía no hay variables.")),
    h("form", { class: "evaluar", onsubmit: (ev) => { ev.preventDefault(); if (campo.value.trim() && corrida.pausada) orden({ orden: "evaluar", expr: campo.value.trim() }); } }, campo, h("output", {})));
}
function pintarValor(e) {
  const o = $("output", panelDep);
  if (o) { o.textContent = e.v; o.className = e.error ? "mal" : ""; }
}
function cerrarDepurador() {
  if (panelDep.hidden) return;
  panelDep.hidden = true;
  document.body.classList.remove("depurando");
  if (ed.ruta) ed.marcarActual(null);
}

// ---------------------------------------------------------------- herramientas
const conCursor = (m, ...x) => llamar(m, ed.ruta, ed.texto(ed.ruta), ...ed.cursor(), ...x);

function verHerramientas() {
  const hay = !!ed.ruta, py = hay && /\.pyw?$/.test(ed.ruta);
  const grupo = (titulo, ...x) => [h("h3", {}, titulo), h("div", { class: "rejilla" }, x.filter(Boolean).map(([ic, t, f]) => {
    const b = h("button", { type: "button", class: "herr", onclick: () => { s.cerrar(); f(); }, html: icono(ic, 28) });
    b.append(h("span", {}, t));
    return b;
  }))];
  const s = hoja("Herramientas", [
    hay ? grupo("Este archivo", ["buscar", "Buscar y cambiar", () => ed.orden("openSearchPanel")], py && ["formato", "Ordenar código", formatear], py && ["comentar", "Comentar", () => ed.orden("toggleComment")], py && ["esquema", "Esquema", verEsquema], ["pegar", "Pegar", pegar]) : [],
    py ? grupo("Palabra bajo el cursor", ["ayuda", "¿Qué es esto?", verAyuda], ["ir", "Ir a su origen", irDefinicion], ["buscar", "Dónde se usa", verUsos], ["editar", "Renombrar", renombrar]) : [],
    grupo("Python", ["terminal", "Interactivo", interactivo], ["paquete", "Paquetes", verPaquetes]),
    grupo("La app", ["ajustes", "Ajustes", verAjustes], ["libro", "Guía", verGuia]),
  ].flat());
}

const pegar = () => intentar(async () => {
  const s = esAndroid ? await llamar("host.pegar") : await navigator.clipboard.readText();
  if (s) ed.view.dispatch(ed.view.state.replaceSelection(s.replace(/\r\n?/g, "\n")), { userEvent: "input.paste", scrollIntoView: true });
});
const formatear = () => intentar(async () => {
  const antes = ed.texto(ed.ruta), ruta = ed.ruta, r = await llamar("formatear", antes);
  if (ed.texto(ruta) !== antes) return;
  ed.reemplazar(ruta, r);
  aviso(r === antes ? "El código ya estaba ordenado" : "Código ordenado");
});
const verAyuda = () => intentar(async () => {
  const d = await conCursor("ayuda");
  if (!d) return aviso("Coloca el cursor sobre una palabra del código.");
  hoja(d.nombre, d.doc || d.firmas.length ? verDoc(d) : h("p", {}, "Sin documentación."));
});
const irDefinicion = () => intentar(async () => {
  const d = await conCursor("definicion");
  d ? abrir(d.ruta, d.linea, d.col) : aviso("Se define en Python o en una librería, no en tus archivos.");
});
function listaLugares(titulo, lista, nada) {
  if (!lista.length) return aviso(nada);
  const s = hoja(titulo, lista.map((x) => h("button", { type: "button", class: "lugar", onclick: () => { s.cerrar(); abrir(x.ruta, x.linea, x.col); } }, h("code", {}, x.texto), h("small", {}, `${x.ruta} · línea ${x.linea}`))));
}
const verUsos = () => intentar(async () => listaLugares("Dónde se usa", await (guardarTodo(), conCursor("usos")), "No hay usos en tus archivos."));
async function buscarEnTodo() {
  const q = await dialogo({ titulo: "Buscar en todo", valor: "", si: "Buscar" });
  if (q) intentar(async () => { await guardarTodo(); const r = await llamar("buscar", q); listaLugares(`${r.length} resultados`, r, `No se encontró «${q}».`); });
}
async function renombrar() {
  const { state } = ed.view, w = state.wordAt(state.selection.main.head);
  if (!w) return aviso("Coloca el cursor sobre un nombre de tu código.");
  const viejo = state.sliceDoc(w.from, w.to), ruta = ed.ruta;
  const n = await dialogo({ titulo: `Renombrar «${viejo}»`, valor: viejo, ayuda: "Se cambia en todos tus archivos." });
  if (!n || n === viejo) return;
  await intentar(async () => {
    await guardarTodo();
    const r = await llamar("renombrar", ruta, ed.texto(ruta), ...ed.cursor(), n);
    for (const [otra, texto] of Object.entries(r)) ed.reemplazar(otra, texto);
    const k = Object.keys(r).length;
    aviso(`Renombrado en ${k} ${k === 1 ? "archivo" : "archivos"}`);
  });
}
const verEsquema = () => intentar(async () => {
  const r = await llamar("esquema", ed.ruta, ed.texto(ed.ruta));
  if (!r.length) return aviso("Este archivo no tiene funciones ni clases.");
  const s = hoja("Esquema", r.map((x) => h("button", { type: "button", class: "lugar", style: `padding-left:${16 + x.nivel * 22}px`, onclick: () => { s.cerrar(); ed.ir(x.linea, x.col); } }, h("code", {}, (x.t === "class" ? "class " : "def ") + x.n), h("small", {}, `línea ${x.linea}`))));
});
function verProblemas() {
  const l = problemas.get(ed.ruta) || [];
  if (!l.length) return;
  const s = hoja("Avisos", l.map((p) => h("button", { type: "button", class: `lugar ${p.nivel}`, onclick: () => { s.cerrar(); ed.ir(p.linea, p.col); } }, h("span", {}, p.msg), h("small", {}, `línea ${p.linea}`))));
}

function verPaquetes() {
  const lista = h("div", {}), campo = h("input", { type: "text", placeholder: "rich, requests, sympy…", autocapitalize: "off", autocorrect: "off", spellcheck: "false", "aria-label": "Nombre del paquete" });
  const rotulo = h("span", {}, "Instalar"), b = h("button", { type: "submit", class: "principal" }, rotulo);
  const form = h("form", { class: "buscador", onsubmit: async (e) => {
    e.preventDefault();
    if (!campo.value.trim() || b.disabled) return;
    b.disabled = true; rotulo.textContent = "Instalando…";
    const r = await intentar(() => llamar("instalar", campo.value));
    b.disabled = false; rotulo.textContent = "Instalar";
    if (r) { aviso(r.length ? "Instalado: " + r.join(", ") : "Ya estaba instalado"); campo.value = ""; pintar(); }
  } }, campo, marco(b));
  const pintar = () => intentar(async () => {
    const r = await llamar("paquetes");
    lista.replaceChildren(...(r.length ? r.map((p) => h("div", { class: "paq" }, h("div", {}, h("b", {}, p.nombre), " " + p.version, h("small", {}, p.resumen)),
      boton("borrar", `Quitar ${p.nombre}`, async () => { if (await dialogo({ titulo: `¿Quitar «${p.nombre}»?`, si: "Quitar", peligro: true })) { await intentar(() => llamar("quitar", p.nombre)); pintar(); } })))
      : [h("p", { class: "nada" }, "Aún no has instalado ninguno.")]));
  });
  hoja("Paquetes de PyPI", [h("p", {}, "Funcionan los paquetes escritos en Python puro. Los que llevan código compilado, como numpy, no."), form, lista]);
  pintar();
}

function verAjustes() {
  const cambio = (c) => { guardarAjustes(c); aplicarAjustes(); if (ed.ruta) ed.configurar(); };
  const sw = (k, t, sub) => h("label", { class: "ajuste" }, h("span", {}, t, sub && h("small", {}, sub)), h("input", { type: "checkbox", role: "switch", ...(ajustes[k] ? { checked: true } : {}), onchange: (e) => cambio({ [k]: e.target.checked }) }));
  const muestra = h("output", {}, ajustes.letra + " px");
  hoja("Ajustes", [
    h("fieldset", { class: "temas" }, h("legend", {}, "Papel"), [["plano", "Plano azul"], ["papel", "Hoja blanca"]].map(([v, t]) =>
      h("label", { class: `tema-${v}` }, h("input", { type: "radio", name: "tema", value: v, ...(ajustes.tema === v ? { checked: true } : {}), onchange: () => cambio({ tema: v }) }), h("span", {}, t)))),
    h("label", { class: "ajuste" }, h("span", {}, "Tamaño de letra", h("small", {}, "También puedes pellizcar el código")), h("input", { type: "range", min: 10, max: 28, value: ajustes.letra, oninput: (e) => { muestra.textContent = e.target.value + " px"; cambio({ letra: +e.target.value }); } }), muestra),
    sw("ajustar", "Partir líneas largas"), sw("sugerir", "Sugerencias al escribir"), sw("parentesis", "Poner () al elegir una función"),
    sw("revisar", "Señalar errores al escribir"),
    esAndroid ? sw("tecladoCodigo", "Teclado para código", "Evita que el teclado corrija tus palabras. Desactívalo si quieres escribir deslizando o dictar.") : null,
    h("p", { class: "nada" }, `PyBoceto 1.0.1 · Python ${info.python}`)]);
}

function verGuia() {
  const paso = (ic, t, d) => h("div", { class: "paso" }, h("span", { html: icono(ic, 30) }), h("div", {}, h("b", {}, t), h("p", {}, d)));
  hoja("Guía rápida", [
    paso("correr", "Ejecutar", "Pulsa ▶. Si el programa usa input(), la consola te pedirá el dato."),
    paso("tab", "Aceptar una sugerencia", "Tócala, o pulsa la tecla de tabulador de la barra. Debajo de la lista verás su documentación."),
    paso("mover", "Mover el cursor", "Arrastra el dedo sobre esta tecla, como en un panel táctil."),
    paso("terminal", "Símbolos dobles", "Toca un símbolo para escribirlo. Deslízalo hacia arriba para el que se ve en pequeño: = se vuelve ==."),
    paso("formato", "Fichas inteligentes", "La fila de arriba cambia según dónde estés: ofrece else tras un if, o return dentro de una función."),
    paso("insecto", "Depurar", "Toca el número de una línea para poner una pausa y luego el insecto. Avanza paso a paso mirando las variables."),
    paso("regla", "Herramientas", "Buscar, ordenar código, renombrar, paquetes y ajustes están en la regla."),
    paso("bien", "Guardado", "Todo se guarda solo mientras escribes."),
  ]);
}

// ---------------------------------------------------------------- arranque
window.__atras = () => atras() || ed.cerrarBusqueda();
window.__detener = detener;
window.__abrirExterno = (nombre, texto) => intentar(async () => abrir(await llamar("importar", nombre, texto)));
document.addEventListener("visibilitychange", () => { if (document.hidden) intentar(guardarTodo); });
window.addEventListener("pagehide", () => { guardarTodo().catch(() => {}); });

(async () => {
  try {
    document.documentElement.dataset.tema = ajustes.tema;
    info = await llamar("info");
    montar();
    aplicarAjustes();
    $("#app").hidden = false;
    const previas = ajustes.visto ? [...ajustes.tabs] : ["hola.py"], activa = ajustes.activa;
    const existen = new Set();
    (function rec(l) { for (const x of l) x.hijos ? rec(x.hijos) : existen.add(x.ruta); })(arbol = await llamar("arbol"));
    for (const r of previas) if (existen.has(r)) await abrir(r);
    if (activa && existen.has(activa)) await abrir(activa);
    pintarTabs();
    $("#arranque").remove();
    if (!ajustes.visto) { guardarAjustes({ visto: true }); verGuia(); }
    window.__listo = true;
    llamar("host.listo").catch(() => {});
  } catch (e) {
    $("#arranque-texto").textContent = "No se pudo iniciar: " + e.message;
  }
})();

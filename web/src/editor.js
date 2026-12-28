// Editor: CodeMirror 6 conectado a Jedi y pyflakes.
import { EditorState, StateField, StateEffect, RangeSet, Compartment, Prec } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, gutterLineClass, GutterMarker, Decoration, showTooltip, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, indentMore, indentLess, toggleComment, cursorCharLeft, cursorCharRight, cursorLineUp, cursorLineDown } from "@codemirror/commands";
import { indentUnit, indentOnInput, bracketMatching, foldGutter, foldKeymap, syntaxHighlighting, HighlightStyle, syntaxTree } from "@codemirror/language";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { autocompletion, completionKeymap, acceptCompletion, closeBrackets, closeBracketsKeymap, insertBracket, snippetCompletion, snippet, startCompletion, completionStatus } from "@codemirror/autocomplete";
import { search, searchKeymap, openSearchPanel, closeSearchPanel, searchPanelOpen, highlightSelectionMatches } from "@codemirror/search";
import { linter, forEachDiagnostic, forceLinting } from "@codemirror/lint";
import { tags as t } from "@lezer/highlight";
import { llamar, soloUltima } from "./puente.js";
import { ajustes } from "./ajustes.js";
import { h } from "./ui.js";

// ---- posiciones: Python cuenta caracteres, JavaScript unidades UTF-16 ----
export function aLineaCol(doc, pos) {
  const l = doc.lineAt(pos);
  return [l.number, [...l.text.slice(0, pos - l.from)].length];
}
export function aPos(doc, linea, col = 0) {
  const l = doc.line(Math.min(Math.max(linea, 1), doc.lines));
  return l.from + [...l.text].slice(0, col).join("").length;
}

const resaltado = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--c-clave)", fontWeight: "700" },
  { tag: [t.string, t.special(t.string), t.docString], color: "var(--c-texto)" },
  { tag: [t.number, t.bool, t.null], color: "var(--c-numero)" },
  { tag: [t.comment, t.lineComment], color: "var(--c-nota)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "var(--c-funcion)" },
  { tag: [t.className, t.definition(t.className)], color: "var(--c-clase)", fontWeight: "700" },
  { tag: t.propertyName, color: "var(--c-atributo)" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "var(--c-signo)" },
  { tag: t.meta, color: "var(--c-clase)" },
]);

// ---- autocompletado ----
const completar = soloUltima("completar"), firma = soloUltima("firma"), revisar = soloUltima("revisar");
const TIPOS = { function: "function", class: "class", module: "namespace", instance: "variable", statement: "variable", param: "param", keyword: "keyword", property: "property", path: "text" };
const DUDOSOS = new Set(["statement", "instance"]); // pueden ser funciones: se pregunta al elegirlas
const PLANTILLAS = [
  ["def", "función", "def ${nombre}(${datos}):\n    ${pass}"],
  ["class", "clase", "class ${Nombre}:\n    def __init__(self${, datos}):\n        ${pass}"],
  ["for", "repetir", "for ${elemento} in ${lista}:\n    ${pass}"],
  ["forr", "for con range", "for ${i} in range(${10}):\n    ${pass}"],
  ["while", "mientras", "while ${condicion}:\n    ${pass}"],
  ["if", "si", "if ${condicion}:\n    ${pass}"],
  ["ife", "si / si no", "if ${condicion}:\n    ${pass}\nelse:\n    ${pass}"],
  ["try", "capturar error", "try:\n    ${pass}\nexcept ${Exception} as error:\n    print(error)"],
  ["with", "abrir archivo", "with open(\"${archivo.txt}\", encoding=\"utf-8\") as ${f}:\n    ${datos} = f.read()"],
  ["main", "punto de entrada", "if __name__ == \"__main__\":\n    ${main()}"],
  ["input", "pedir un número", "${numero} = int(input(\"${Número: }\"))"],
];
const plantillas = PLANTILLAS.map(([label, detail, cuerpo]) => snippetCompletion(cuerpo, { label, detail, type: "plantilla", boost: -1 }));

export function verDoc(d) {
  return h("div", { class: "doc" },
    d.firmas.length ? h("code", {}, d.firmas.join("\n")) : null,
    d.doc ? h("p", {}, d.doc) : null);
}

/** La documentación va siempre debajo (o encima) de la lista y dentro de la pantalla. */
function colocarDoc(view, lista, opcion, doc, espacio) {
  const ancho = doc.right - doc.left, alto = doc.bottom - doc.top;
  const izq = Math.max(8, Math.min(lista.left, window.innerWidth - ancho - 8)) - lista.left;
  const debajo = espacio.bottom - lista.bottom > Math.min(alto, 90) || lista.top - espacio.top < alto;
  const v = debajo ? `top: ${lista.bottom - lista.top + 3}px; max-height: ${Math.max(60, espacio.bottom - lista.bottom - 8)}px` : `bottom: ${lista.bottom - lista.top + 3}px`;
  return { style: `left: ${izq}px; ${v}` };
}

function dentroDe(state, pos, re) {
  for (let n = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) if (re.test(n.name)) return n;
  return null;
}
function enTexto(state, pos) {
  const n = dentroDe(state, pos, /^(Comment|String|FormatString|FormatReplacement)$/);
  return n && n.name !== "FormatReplacement";
}

function aplicarFuncion(view, c, desde, hasta) {
  const linea = view.state.doc.lineAt(desde).text.trimStart();
  view.dispatch({ changes: { from: desde, to: hasta, insert: c.label }, selection: { anchor: desde + c.label.length }, userEvent: "input.complete" });
  const sigue = view.state.sliceDoc(desde + c.label.length, desde + c.label.length + 1);
  if (!ajustes.parentesis || sigue === "(" || /^(from|import|@)/.test(linea)) return;
  const abrir = () => { const tr = insertBracket(view.state, "("); if (tr) view.dispatch(tr); };
  if (!c.dudosa) return abrir();
  const { doc, selection } = view.state;
  c.dudosa().then((si) => { if (si && view.state.doc === doc && view.state.selection.eq(selection)) abrir(); }, () => {});
}

const fuente = (ruta) => async (ctx) => {
  if (!ajustes.sugerir && !ctx.explicit) return null;
  const palabra = ctx.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u);
  const desde = palabra ? palabra.from : ctx.pos;
  const linea = ctx.state.doc.lineAt(ctx.pos);
  const antes = linea.text.slice(0, desde - linea.from);
  const punto = /[\p{L}\p{N}_)\]}"']\s*\.$/u.test(antes);
  if (!ctx.explicit) {
    if (enTexto(ctx.state, ctx.pos)) return null;
    if (!palabra && !punto && !/^\s*(from|import|from\s+\S+\s+import)\s+$/.test(antes)) return null;
    if (/\b(def|class|as|for)\s+$/.test(antes)) return null; // se está inventando un nombre
  }
  let r;
  try { r = await completar(ruta, ctx.state.doc.toString(), ...aLineaCol(ctx.state.doc, ctx.pos)); } catch { return null; }
  if (!r || ctx.aborted) return null;
  const opciones = r.opciones.map((o, i) => ({
    label: o.n, type: TIPOS[o.t] || "variable",
    boost: o.n.startsWith("__") ? -60 : o.n.startsWith("_") ? -40 : o.n.endsWith("=") ? 20 : 0,
    apply: o.t === "function" || DUDOSOS.has(o.t) ? aplicarFuncion : undefined,
    dudosa: DUDOSOS.has(o.t) ? () => llamar("es_funcion", r.ficha, i) : undefined,
    info: async () => {
      const d = await llamar("detalle", r.ficha, i).catch(() => null);
      return d && (d.doc || d.firmas.length) ? verDoc(d) : null;
    },
  }));
  if (palabra && !antes.trim()) opciones.push(...plantillas);
  if (!opciones.length) return null;
  return { from: desde, options: opciones, validFor: r.opciones.length < 250 ? /^[\p{L}\p{N}_]*$/u : undefined };
};

// ---- ayuda de parámetros ----
const ponerFirma = StateEffect.define();
const campoFirma = StateField.define({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(ponerFirma)) return e.value;
    return v && tr.docChanged ? { ...v, pos: tr.changes.mapPos(v.pos) } : v;
  },
  provide: (f) => showTooltip.from(f, (v) => v && {
    pos: v.pos, above: true, create: () => ({
      dom: h("div", { class: "firma" }, v.nombre + "(",
        ...v.params.flatMap((p, i) => [i ? ", " : "", i === v.indice ? h("b", {}, p) : p]), ")"),
    }),
  }),
});
let relojFirma;
const pedirFirma = (ruta) => EditorView.updateListener.of((u) => {
  if (!u.docChanged && !u.selectionSet) return;
  clearTimeout(relojFirma);
  relojFirma = setTimeout(async () => {
    const { state } = u.view, pos = state.selection.main.head;
    const args = dentroDe(state, pos, /^(ArgList|Body|ParamList)$/);
    let v = null;
    if (args?.name === "ArgList" && pos > args.from) {
      const r = await firma(ruta, state.doc.toString(), ...aLineaCol(state.doc, pos)).catch(() => null);
      if (r === undefined || u.view.state.doc !== state.doc) return;
      if (r && r.params.length) v = { ...r, pos: args.from };
    }
    if (v || u.view.state.field(campoFirma, false)) u.view.dispatch({ effects: ponerFirma.of(v) });
  }, 180);
});

// ---- puntos de pausa y línea del depurador ----
const marcaPausa = new (class extends GutterMarker { elementClass = "con-pausa"; })();
const cambiarPausa = StateEffect.define({ map: (p, c) => c.mapPos(p) });
const campoPausas = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(cambiarPausa)) {
      let hay = false;
      set.between(e.value, e.value, (f) => { if (f === e.value) hay = true; });
      set = hay ? set.update({ filter: (f) => f !== e.value }) : set.update({ add: [marcaPausa.range(e.value)] });
    }
    return set;
  },
  provide: (f) => gutterLineClass.from(f),
});
const ponerActual = StateEffect.define();
const campoActual = StateField.define({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(ponerActual)) return e.value == null ? Decoration.none : Decoration.set([Decoration.line({ class: "linea-pausada" }).range(e.value)]);
    return v.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function lineasPausa(state) {
  const r = new Set();
  state.field(campoPausas).between(0, state.doc.length, (p) => { r.add(state.doc.lineAt(p).number); });
  return [...r];
}

const ESPANOL = EditorState.phrases.of({
  Find: "Buscar", Replace: "Reemplazar por", next: "siguiente", previous: "anterior", all: "todos",
  "match case": "Aa", regexp: ".*", "by word": "palabra", replace: "cambiar", "replace all": "cambiar todo",
  close: "cerrar", "current match": "coincidencia actual", "on line": "en la línea",
  "replaced $ matches": "$ cambios hechos", "replaced match on line $": "cambio hecho en la línea $",
  Completions: "Sugerencias", "Fold line": "Plegar", "Unfold line": "Desplegar", "folded code": "código plegado", unfold: "desplegar",
});

export class Editor {
  constructor(padre, { alCambiar, alCursor, alRevisar, alPausas }) {
    Object.assign(this, { alCambiar, alCursor, alRevisar, alPausas });
    this.estados = new Map();
    this.scrolls = new Map();
    this.ruta = null;
    this.envolver = new Compartment();
    this.padre = padre;
    this.view = new EditorView({ parent: padre });
    this.pellizco(padre);
    // Al abrirse el teclado queda menos sitio: que no tape la línea que se escribe.
    window.addEventListener("resize", () => {
      if (this.view.hasFocus) this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.selection.main.head) });
    });
  }

  crear(ruta, texto, pausas = []) {
    const py = /\.pyw?$/.test(ruta);
    let state = EditorState.create({ doc: texto, extensions: [
      ESPANOL, highlightSpecialChars(), history(), indentUnit.of("    "), EditorState.tabSize.of(4),
      campoPausas, campoActual,
      lineNumbers({ domEventHandlers: { click: (view, l) => {
        if (!py) return false;
        view.dispatch({ effects: cambiarPausa.of(l.from) });
        this.alPausas(ruta, lineasPausa(view.state));
        return true;
      } } }),
      highlightActiveLine(), highlightActiveLineGutter(), bracketMatching(), closeBrackets(), indentOnInput(),
      syntaxHighlighting(resaltado), highlightSelectionMatches(), search({ top: true }),
      this.envolver.of(ajustes.ajustar ? EditorView.lineWrapping : []),
      EditorView.contentAttributes.of({ "aria-label": `Código de ${ruta}` }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) this.alCambiar(this.ruta);
        if (u.docChanged || u.selectionSet || u.focusChanged) this.alCursor();
      }),
      py ? [
        python(), foldGutter(), campoFirma, pedirFirma(ruta), placeholder("Escribe tu código aquí…"),
        pythonLanguage.data.of({ closeBrackets: { brackets: ["(", "[", "{", "'", '"', "'''", '"""'] } }),
        autocompletion({ override: [fuente(ruta)], activateOnTypingDelay: 60, maxRenderedOptions: 60, icons: true, positionInfo: colocarDoc }),
        linter(async (view) => {
          if (!ajustes.revisar) { this.alRevisar(ruta, []); return []; }
          const doc = view.state.doc;
          const r = await revisar(doc.toString()).catch(() => []);
          if (!r || view.state.doc !== doc) return [];
          this.alRevisar(ruta, r);
          return r.map((d) => {
            const l = doc.line(Math.min(d.linea, doc.lines));
            const from = Math.min(aPos(doc, d.linea, d.col), l.to);
            return { from, to: Math.max(from, Math.min(aPos(doc, d.linea, d.fin), l.to)), severity: d.nivel === "error" ? "error" : "warning", message: d.msg };
          });
        }, { delay: 500 }),
      ] : [],
      Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
      keymap.of([...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...foldKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
    ] });
    const validas = pausas.filter((n) => n >= 1 && n <= state.doc.lines);
    if (validas.length) state = state.update({ effects: validas.map((n) => cambiarPausa.of(state.doc.line(n).from)) }).state;
    this.estados.set(ruta, state);
  }

  mostrar(ruta) {
    this.guardarEstado();
    this.ruta = ruta;
    // Vista nueva en lugar de setState(): en Android, CodeMirror escribe a través de
    // EditContext y setState() lo deja apuntando a posiciones del documento anterior.
    const enfocado = this.view.hasFocus;
    this.view.destroy();
    this.view = new EditorView({ parent: this.padre, state: this.estados.get(ruta) });
    if (enfocado) this.view.focus();
    this.configurar();
    const { view } = this, y = this.scrolls.get(ruta) || 0;
    requestAnimationFrame(() => { if (y) view.scrollDOM.scrollTop = y; });
    this.alCursor();
  }
  guardarEstado() {
    if (!this.ruta) return;
    this.estados.set(this.ruta, this.view.state);
    this.scrolls.set(this.ruta, this.view.scrollDOM.scrollTop);
  }
  olvidar(ruta) { if (this.ruta === ruta) this.ruta = null; this.estados.delete(ruta); this.scrolls.delete(ruta); }
  estado(ruta) { return ruta === this.ruta ? this.view.state : this.estados.get(ruta); }
  texto(ruta) { return this.estado(ruta)?.doc.toString(); }
  pausas(ruta) { const e = this.estado(ruta); return e ? lineasPausa(e) : []; }

  configurar() {
    this.view.dispatch({ effects: this.envolver.reconfigure(ajustes.ajustar ? EditorView.lineWrapping : []) });
    forceLinting(this.view);
  }

  /** Sustituye el texto cambiando solo la parte distinta, para conservar cursor y deshacer. */
  reemplazar(ruta, nuevo) {
    const e = this.estado(ruta);
    if (!e) return;
    const viejo = e.doc.toString();
    if (viejo === nuevo) return;
    const distinto = (x, y, en) => {
      let a = 0, b = 0;
      const tope = Math.min(x.length, y.length);
      while (a < tope && x[a] === y[a]) a++;
      while (b < tope - a && x[x.length - 1 - b] === y[y.length - 1 - b]) b++;
      return { from: en + a, to: en + x.length - b, insert: y.slice(a, y.length - b) };
    };
    // Con las mismas líneas (al renombrar) se cambia cada una por separado y el cursor no salta.
    const l1 = viejo.split("\n"), l2 = nuevo.split("\n");
    let en = 0;
    const changes = l1.length !== l2.length ? distinto(viejo, nuevo, 0)
      : l1.flatMap((x, i) => { const de = en; en += x.length + 1; return x === l2[i] ? [] : [distinto(x, l2[i], de)]; });
    const cambio = { changes };
    if (ruta === this.ruta) this.view.dispatch(cambio);
    else this.estados.set(ruta, e.update(cambio).state);
  }

  ir(linea, col = 0) {
    const pos = aPos(this.view.state.doc, linea, col);
    this.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  }
  marcarActual(linea) {
    const doc = this.view.state.doc;
    const from = linea && linea <= doc.lines ? doc.line(linea).from : null;
    this.view.dispatch({ effects: [ponerActual.of(from), ...(from != null ? [EditorView.scrollIntoView(from, { y: "center" })] : [])] });
  }
  cursor() { return aLineaCol(this.view.state.doc, this.view.state.selection.main.head); }
  problemaEnCursor() {
    const l = this.view.state.doc.lineAt(this.view.state.selection.main.head);
    let r = null;
    forEachDiagnostic(this.view.state, (d, from) => { if (!r && from >= l.from && from <= l.to) r = d; });
    return r;
  }

  cerrarBusqueda() { return searchPanelOpen(this.view.state) && closeSearchPanel(this.view); }

  // ---- órdenes para la barra de teclas ----
  escribir(texto) {
    const { view } = this;
    const tr = texto.length === 1 && insertBracket(view.state, texto);
    view.dispatch(tr || view.state.update(view.state.replaceSelection(texto), { userEvent: "input.type", scrollIntoView: true }));
    view.focus();
  }
  plantilla(cuerpo) {
    const { from, to } = this.view.state.selection.main;
    snippet(cuerpo)(this.view, null, from, to);
    this.view.focus();
  }
  orden(nombre) {
    const f = { undo, redo, indentMore, indentLess, toggleComment, startCompletion, openSearchPanel,
      izquierda: cursorCharLeft, derecha: cursorCharRight, arriba: cursorLineUp, abajo: cursorLineDown }[nombre];
    if (nombre !== "openSearchPanel") this.view.focus();
    f(this.view);
  }
  tab() {
    if (completionStatus(this.view.state) === "active" && acceptCompletion(this.view)) return;
    const s = this.view.state.selection.main;
    const linea = this.view.state.doc.lineAt(s.head);
    if (!s.empty || !linea.text.slice(0, s.head - linea.from).trim()) this.orden("indentMore");
    else this.escribir("    ");
  }

  pellizco(padre) {
    let base = 0, letra = 0;
    const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    padre.addEventListener("touchstart", (e) => { if (e.touches.length === 2) { base = dist(e); letra = ajustes.letra; } }, { passive: true });
    padre.addEventListener("touchmove", (e) => {
      if (e.touches.length !== 2 || !base) return;
      e.preventDefault();
      this.alLetra?.(Math.round(Math.min(28, Math.max(10, letra * dist(e) / base))));
    }, { passive: false });
    padre.addEventListener("touchend", () => { base = 0; });
  }
}

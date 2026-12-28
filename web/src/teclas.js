// Barra de teclas para Python: fichas según el contexto, símbolos y mando de cursor.
import { h, boton } from "./ui.js";
import { icono } from "./boceto.js";

// [toque, deslizar hacia arriba]
const SIMBOLOS = [["(", ")"], [":", ";"], [".", "..."], ["=", "=="], ['"', '"""'], ["'", "'''"], [",", "\\"], ["_", "__"], ["[", "]"], ["{", "}"], ["#", "@"], ["+", "+="], ["-", "-="], ["*", "**"], ["/", "//"], ["%", "->"], ["<", "<="], [">", ">="], ["!", "!="], ["&", "|"]];

const B = "\n    ";
const F = {
  print: ["print()", "print(${})"], if: ["if", `if \${condicion}:${B}\${}`], for: ["for", `for \${i} in \${range(10)}:${B}\${}`],
  while: ["while", `while \${condicion}:${B}\${}`], def: ["def", `def \${nombre}(\${}):${B}\${}`], class: ["class", `class \${Nombre}:${B}\${}`],
  import: ["import", "import ${}"], from: ["from", "from ${modulo} import ${}"], try: ["try", `try:${B}\${}\nexcept \${Exception} as error:${B}print(error)`],
  return: ["return", "return ${}"], break: ["break", "break"], continue: ["continue", "continue"], self: ["self.", "self."],
  elif: ["elif", `elif \${condicion}:${B}\${}`], else: ["else", `else:${B}\${}`], except: ["except", `except \${Exception} as error:${B}\${}`],
  bloque: [":⏎", `:${B}\${}`], input: ["input()", 'input("${}")'], int: ["int()", "int(${})"], len: ["len()", "len(${})"], range: ["range()", "range(${})"],
  fstr: ['f""', 'f"${}"'], lista: ["[ ]", "[${}]"], dic: ["{ }", "{${}}"], True: ["True", "True"], False: ["False", "False"], None: ["None", "None"],
  y: ["and", " and "], o: ["or", " or "], no: ["not", "not "], en: ["in", " in "], igual: ["==", " == "], dist: ["!=", " != "], menor: ["<", " < "], mayor: [">", " > "], mas: ["+", " + "], asigna: ["=", " = "],
};

export function fichasPara(doc, pos) {
  const l = doc.lineAt(pos), antes = l.text.slice(0, pos - l.from), t = antes.trimStart();
  const sangria = antes.length - t.length;
  if (!t) {
    // Se recorren los bloques que contienen esta línea para ofrecer lo que encaja.
    const abiertos = [], hermano = { v: null };
    let nivel = sangria;
    for (let n = l.number - 1; n > 0 && n > l.number - 400; n--) {
      const s = doc.line(n).text;
      if (!s.trim()) continue;
      const k = s.length - s.trimStart().length, p = s.trim().match(/^\w+/)?.[0];
      if (k === sangria && hermano.v === null && nivel === sangria) hermano.v = p || "";
      if (k < nivel) { abiertos.push(p); nivel = k; }
      if (!nivel && hermano.v !== null) break;
    }
    const r = [];
    if (hermano.v === "if" || hermano.v === "elif") r.push("elif", "else");
    if (hermano.v === "try") r.push("except");
    if (abiertos.includes("def")) r.push("return");
    if (abiertos.includes("class") && abiertos.includes("def")) r.push("self");
    if (abiertos.includes("for") || abiertos.includes("while")) r.push("break", "continue");
    r.push("print", "if", "for", "while", "def");
    if (!sangria) r.push("import", "from");
    return [...r, "class", "try"];
  }
  if (/^(if|elif|while)\b/.test(t)) return ["bloque", "igual", "dist", "menor", "mayor", "y", "o", "no", "en", "len", "True", "False"];
  if (/^for\b/.test(t)) return /\bin\b/.test(t) ? ["bloque", "range", "len", "lista"] : ["en"];
  if (/^(def|class|else|try|except|with)\b/.test(t)) return ["bloque", "self", "None", "True", "False"];
  if (/[=(,[{:]\s*$/.test(t)) return ["input", "int", "fstr", "len", "range", "lista", "dic", "True", "False", "None"];
  if (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(t)) return ["asigna", "mas", "igual", "en"];
  return ["mas", "igual", "dist", "y", "o", "en", "no", "fstr", "len", "None"];
}

export function crearTeclas(ed, alHerramientas) {
  const noRobarFoco = (e) => e.preventDefault();
  const fichas = h("div", { class: "desliza fichas" });
  const simbolos = h("div", { class: "desliza" }, SIMBOLOS.map(([a, b]) => tecla(a, b)));

  function tecla(a, b) {
    const el = h("button", { type: "button", class: "tecla", "aria-label": `${a}, desliza arriba para ${b}` }, a, h("sup", {}, b));
    let y0 = null, x0 = 0;
    el.addEventListener("pointerdown", (e) => { y0 = e.clientY; x0 = e.clientX; el.classList.add("pulsada"); el.setPointerCapture(e.pointerId); });
    el.addEventListener("pointermove", (e) => { if (y0 !== null) el.classList.toggle("arriba", y0 - e.clientY > 14); });
    el.addEventListener("pointerup", (e) => {
      if (y0 === null) return;
      const sube = y0 - e.clientY > 14, lado = Math.abs(e.clientX - x0) > 14;
      fin();
      if (sube) ed.escribir(b); else if (!lado) ed.escribir(a);
    });
    const fin = () => { y0 = null; el.classList.remove("pulsada", "arriba"); };
    el.addEventListener("pointercancel", fin);
    return el;
  }

  // Mando: arrastrar mueve el cursor; tocar un borde lo mueve un paso.
  const mando = h("button", { type: "button", class: "tecla mando", "aria-label": "Arrastra para mover el cursor", html: icono("mover", 26) });
  let p = null;
  mando.addEventListener("pointerdown", (e) => { p = { x: e.clientX, y: e.clientY }; mando.setPointerCapture(e.pointerId); mando.classList.add("pulsada"); });
  mando.addEventListener("pointermove", (e) => {
    if (!p) return;
    for (const [eje, paso, menos, mas] of [["x", 9, "izquierda", "derecha"], ["y", 18, "arriba", "abajo"]]) {
      const v = eje === "x" ? e.clientX : e.clientY;
      while (Math.abs(v - p[eje]) >= paso) {
        const d = Math.sign(v - p[eje]);
        p[eje] += d * paso;
        ed.orden(d < 0 ? menos : mas);
      }
    }
  });
  const suelta = () => { p = null; mando.classList.remove("pulsada"); };
  mando.addEventListener("pointerup", suelta);
  mando.addEventListener("pointercancel", suelta);

  const barra = h("div", { id: "teclas", onmousedown: noRobarFoco },
    h("div", { class: "fila-teclas" },
      boton("deshacer", "Deshacer", () => ed.orden("undo"), "tecla"), boton("rehacer", "Rehacer", () => ed.orden("redo"), "tecla"),
      fichas, boton("regla", "Herramientas", alHerramientas, "tecla destacada")),
    h("div", { class: "fila-teclas" },
      boton("destab", "Quitar sangría", () => ed.orden("indentLess"), "tecla"), boton("tab", "Tabulador", () => ed.tab(), "tecla"),
      simbolos, mando));

  let previas = "";
  return {
    barra,
    actualizar() {
      const s = ed.view.state, lista = fichasPara(s.doc, s.selection.main.head);
      if (lista.join() === previas) return;
      previas = lista.join();
      fichas.replaceChildren(...lista.map((k) => h("button", { type: "button", class: "ficha", onclick: () => poner(F[k][1]) }, F[k][0])));
      fichas.scrollLeft = 0;
    },
  };

  function poner(cuerpo) {
    const s = ed.view.state, pos = s.selection.main.from;
    const previo = s.sliceDoc(Math.max(0, pos - 1), pos);
    if (/^[ \t]/.test(cuerpo) && /\s/.test(previo)) cuerpo = cuerpo.trimStart();
    else if (/^\w/.test(cuerpo) && /[\p{L}\p{N}_=,:]/u.test(previo)) cuerpo = " " + cuerpo;
    if (cuerpo.startsWith(":") && s.selection.main.empty) {
      // El bloque se abre al final de la línea aunque el cursor esté antes.
      const l = s.doc.lineAt(pos);
      if (/^[)\]\s]*$/.test(s.sliceDoc(pos, l.to))) ed.view.dispatch({ selection: { anchor: l.to } });
    }
    ed.plantilla(cuerpo);
  }
}

// Pruebas de extremo a extremo de la interfaz en un teléfono emulado.
// Uso: node tests/interfaz.cjs [parte/total]   (PYTHON=ruta/al/python con requirements.txt; CAPTURAS=carpeta opcional)
const { chromium, devices } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const base = path.join(__dirname, ".."), datos = fs.mkdtempSync(path.join(os.tmpdir(), "pyboceto-"));
const [parte, total] = (process.argv[2] || "1/1").split("/").map(Number);
const puerto = 8122 + parte, py = process.env.PYTHON || "python3", dirCap = process.env.CAPTURAS;
const srv = spawn(py, [path.join(base, "tools/servidor.py"), "--puerto", puerto, "--datos", datos], { stdio: ["ignore", "pipe", "inherit"] });
let mal = 0, turno = 0;

(async () => {
  await new Promise((r) => srv.stdout.once("data", r));
  const nav = await chromium.launch();
  const ctx = await nav.newContext({ ...devices["Pixel 7"], permissions: ["clipboard-read", "clipboard-write"] });
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.stack)); p.on("console", (m) => m.type() === "error" && errores.push(m.text()));
  const cap = (n) => dirCap && p.screenshot({ path: `${dirCap}/${n}.png` });
  const prueba = async (n, f) => {
    if (n !== "sin errores de JavaScript" && Math.floor(turno++ / (23 / total)) !== parte - 1) return;
    try { await f(); console.log("  ✓", n); } catch (e) { mal++; console.log("  ✗", n, "\n     ", e.message.split("\n").slice(0, 8).join("\n      ")); await cap("FALLO-" + n.replace(/\W+/g, "_")); }
  };
  const texto = () => p.evaluate(() => [...document.querySelectorAll(".cm-line")].map((l) => l.querySelector(".cm-placeholder") ? "" : l.textContent).join("\n"));
  const poner = async (s) => { await p.locator(".cm-content").focus(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete"); if (s) await p.evaluate((t) => { const d = new DataTransfer(); d.setData("text/plain", t); document.querySelector(".cm-content").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, s); };
  const toca = (n) => p.getByRole("button", { name: n, exact: true }).first().tap();
  const cierra = async () => { while (await p.evaluate(() => window.__atras())) await p.waitForTimeout(220); };
  const herr = async (n) => { await toca("Herramientas"); await p.locator(".herr", { hasText: n }).first().tap(); };
  const sug = p.locator(".cm-tooltip-autocomplete");
  const salida = p.locator(".salida");
  const arrastra = async (l, dx, dy) => { const b = await l.boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 12 }); await p.mouse.up(); };

  // Simula un WebView antiguo (Android 11 sin actualizar): la app debe funcionar igual.
  if (process.env.ANTIGUO) await p.addInitScript(() => { delete Element.prototype.replaceChildren; delete Array.prototype.at; delete String.prototype.at; delete Object.hasOwn; delete String.prototype.replaceAll; delete window.EditContext; });
  await p.goto(`http://localhost:${puerto}`);
  await p.waitForFunction(() => window.__listo);
  if (parte > 1) await cierra();

  await prueba("primer inicio: guía y ejemplo abierto", async () => {
    await p.getByText("Guía rápida").waitFor(); await cap("01-guia"); await cierra();
    assert.match(await texto(), /input\("¿Cómo te llamas/); await p.waitForTimeout(800); await cap("02-editor");
  });
  await prueba("ejecutar con input()", async () => {
    await toca("Ejecutar"); await p.locator(".pide").waitFor();
    await p.getByLabel("Entrada del programa").fill("Ñandú"); await p.keyboard.press("Enter");
    await salida.getByText("Programa terminado").waitFor();
    assert.match(await salida.innerText(), /¡Hola, Ñandú! Tu nombre tiene 5 letras/); await cap("03-consola"); await cierra();
  });
  await prueba("autocompletado con Jedi y paréntesis automáticos", async () => {
    await poner(""); await p.keyboard.type("import math\nx = math.sq", { delay: 25 });
    await sug.getByText("sqrt", { exact: true }).waitFor(); await p.locator(".cm-completionInfo").waitFor(); await cap("04-autocompletado");
    await sug.getByText("sqrt", { exact: true }).tap(); await p.keyboard.type("16)");
    assert.equal(await texto(), "import math\nx = math.sqrt(16)");
  });
  await prueba("tecla Tab de la barra acepta la sugerencia", async () => {
    await poner(""); await p.keyboard.type("nombre_largo = 1\nnomb", { delay: 25 }); await sug.waitFor(); await p.waitForTimeout(120);
    await toca("Tabulador"); assert.equal(await texto(), "nombre_largo = 1\nnombre_largo");
  });
  await prueba("paréntesis en funciones que parecen variables", async () => {
    await poner(""); await p.keyboard.type("import random\nrandom.randin", { delay: 25 }); await sug.getByText("randint", { exact: true }).tap();
    await p.waitForFunction(() => document.querySelector(".cm-content").textContent.endsWith("randint()"));
  });
  await prueba("horizontal con teclado: se ve lo que se escribe", async () => {
    await poner("a = 1\n".repeat(30)); const antes = p.viewportSize(); await p.setViewportSize({ width: 870, height: 130 }); await p.waitForTimeout(250);
    const [ed, cur] = await p.evaluate(() => [".cm-scroller", ".cm-activeLine"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom]; }));
    await cap("18-horizontal-teclado"); await p.setViewportSize(antes);
    assert.ok(ed[1] - ed[0] > 70, "alto " + (ed[1] - ed[0])); assert.ok(cur[0] >= ed[0] - 1 && cur[1] <= ed[1] + 1, "cursor visible " + cur + " en " + ed);
  });
  await prueba("ayuda de parámetros", async () => {
    await poner(""); await p.keyboard.type("def area(ancho, alto=2):\n    return ancho * alto", { delay: 5 });
    await poner("def area(ancho, alto=2):\n    return ancho * alto\n\narea"); await p.keyboard.type("(5, ", { delay: 30 });
    await p.locator(".firma b", { hasText: "alto=2" }).waitFor(); await cap("05-firma");
  });
  await prueba("sin sugerencias dentro de textos y comentarios", async () => {
    await poner(""); await p.keyboard.type("# pri", { delay: 30 }); await p.waitForTimeout(500); assert.equal(await sug.count(), 0);
  });
  await prueba("fichas según contexto y plantillas", async () => {
    await poner(""); await p.locator(".ficha", { hasText: /^for$/ }).tap(); assert.match(await texto(), /^for i in range\(10\):\n {4}$/);
    await poner("if a:\n    pass\n"); await p.locator(".ficha", { hasText: /^else$/ }).tap(); assert.equal(await texto(), "if a:\n    pass\nelse:\n    ");
    await poner("x"); await p.locator(".ficha", { hasText: /^=$/ }).tap(); assert.equal(await texto(), "x = ");
    await poner("while x"); await p.locator(".ficha", { hasText: /^:⏎$/ }).tap(); assert.equal(await texto(), "while x:\n    ");
  });
  await prueba("símbolos: tocar y deslizar", async () => {
    await poner("a"); const igual = p.locator(".tecla", { hasText: /^===$/ });
    await igual.tap(); assert.equal(await texto(), "a="); await arrastra(igual, 0, -30); assert.equal(await texto(), "a===");
    await poner("f"); await p.getByRole("button", { name: /^\(, desliza/ }).tap(); assert.equal(await texto(), "f()");
    assert.ok(await p.evaluate(() => document.activeElement.classList.contains("cm-content")), "conserva el foco");
  });
  await prueba("mando de cursor, deshacer y sangría", async () => {
    await poner("abcdef"); await arrastra(p.locator(".mando"), -29, 0); await p.keyboard.type("|"); assert.equal(await texto(), "abc|def");
    await toca("Deshacer"); assert.equal(await texto(), "abcdef"); await toca("Rehacer"); assert.equal(await texto(), "abc|def");
    await p.keyboard.press("Home"); await toca("Tabulador"); assert.equal(await texto(), "    abc|def"); await toca("Quitar sangría"); assert.equal(await texto(), "abc|def");
  });
  await prueba("errores en español al escribir", async () => {
    await poner("def f()\n    return 1\n"); await p.locator("#estado", { hasText: "aviso" }).waitFor();
    await p.locator("#estado").tap(); await p.locator(".lugar", { hasText: "Falta «:»" }).tap(); await p.locator("#estado", { hasText: "Falta «:»" }).waitFor(); await cap("06-errores");
    await poner("print(1)\n"); await p.locator("#estado", { hasText: "Sin errores" }).waitFor();
  });
  await prueba("error al ejecutar: enlace a la línea y pista", async () => {
    await poner("def f():\n    return 1 / 0\n\nf()\n"); await toca("Ejecutar"); await salida.getByText("Dividiste entre cero").waitFor(); await cap("07-error");
    await p.locator(".enlace").last().tap(); assert.equal(await p.locator("#consola").isVisible(), false); assert.match(await p.locator(".lc").innerText(), /^2:/);
  });
  await prueba("detener un bucle infinito que imprime", async () => {
    await poner("while True:\n    print('x' * 50)\n"); await toca("Ejecutar"); await p.waitForTimeout(1200);
    await p.locator("#consola").getByRole("button", { name: "Detener" }).tap(); await salida.getByText("Detenido").waitFor();
    assert.ok(await p.locator(".ln").count() <= 2001); await p.waitForTimeout(400); assert.equal(await p.locator("#consola .estado").innerText(), "detenido"); await cierra();
  });
  await prueba("depurador: pausa, variables, evaluar, continuar", async () => {
    await poner("def doble(n):\n    r = n * 2\n    return r\n\na = doble(4)\nprint(a)\n");
    await p.locator(".cm-lineNumbers .cm-gutterElement", { hasText: /^2$/ }).tap(); await toca("Depurar paso a paso");
    await p.locator(".dep-donde", { hasText: "Línea 2" }).waitFor(); await toca("Siguiente línea"); await p.locator(".var", { hasText: "8" }).waitFor();
    await p.getByLabel("Evaluar una expresión").fill("r + n"); await p.keyboard.press("Enter"); await p.locator(".evaluar output", { hasText: "12" }).waitFor(); await cap("08-depurador");
    await toca("Continuar"); await salida.getByText("Programa terminado").waitFor(); assert.match(await salida.innerText(), /^8\n/); await cierra(); assert.equal(await p.locator("#depurador").isVisible(), false);
    await p.locator(".cm-lineNumbers .con-pausa").tap();
  });
  await prueba("ordenar, renombrar, esquema, ayuda", async () => {
    await poner("def vieja( a ):\n  return a\nvieja(1)"); await herr("Ordenar código"); await p.getByText("Código ordenado").waitFor(); assert.match(await texto(), /^def vieja\(a\):\n {4}return a\n\n\nvieja\(1\)/);
    await p.locator(".cm-content").focus(); await p.keyboard.press("Control+Home"); for (let i = 0; i < 6; i++) await p.keyboard.press("ArrowRight");
    await herr("Renombrar"); await p.locator(".dialogo input").fill("nueva"); await cap("09-dialogo"); await p.locator(".dialogo .principal").tap(); await p.getByText("Renombrado en 1 archivo").waitFor(); assert.match(await texto(), /def nueva[^]*nueva\(1\)/); assert.match(await p.locator(".lc").innerText(), /^1:/);
    await poner("x = 1\ny = x\nz = x"); await herr("Renombrar"); await p.locator(".dialogo input").fill("total"); await p.keyboard.press("Enter"); await p.waitForFunction(() => /z = total/.test(document.querySelector(".cm-content").innerText)); assert.match(await p.locator(".lc").innerText(), /^3:/); await poner("def nueva(a):\n    return a");
    await herr("Esquema"); await p.locator(".lugar", { hasText: "def nueva" }).tap();
    await p.locator(".cm-content").focus(); await toca("Herramientas"); await cap("10-herramientas"); assert.equal(await p.evaluate(() => document.activeElement === document.body), true, "el código pierde el foco"); await cierra();
    await poner("print"); await p.keyboard.press("Escape"); await herr("¿Qué es esto?"); await p.locator(".hoja .doc").waitFor(); await cierra();
  });
  await prueba("buscar y reemplazar", async () => {
    await poner("uno = 1\nprint(uno)"); await herr("Buscar y cambiar"); await p.locator("[name=search]").fill("uno"); await p.locator("[name=replace]").first().fill("dos"); await cap("11-buscar");
    await p.locator("button[name=replaceAll]").tap(); await p.locator("[name=close]").tap(); assert.equal(await texto(), "dos = 1\nprint(dos)");
    await herr("Buscar y cambiar"); await p.locator(".cm-search").waitFor(); assert.equal(await p.evaluate(() => window.__atras()), true); assert.equal(await p.locator(".cm-search").count(), 0); assert.equal(await p.evaluate(() => window.__atras()), false);
  });
  await prueba("archivos: crear, renombrar, duplicar, borrar", async () => {
    await toca("Archivos"); await p.waitForTimeout(250); await cap("12-archivos"); await toca("Archivo nuevo"); await p.locator(".dialogo input").fill("juego/nave"); await p.locator(".dialogo .principal").tap(); await p.locator(".tab.activa", { hasText: "nave.py" }).waitFor();
    await p.locator(".cm-content").focus(); await p.keyboard.type("vida = 3"); await p.waitForTimeout(1000); assert.equal(fs.readFileSync(`${datos}/proyectos/juego/nave.py`, "utf8"), "vida = 3");
    await toca("Archivos"); await toca("Opciones de nave.py"); await p.locator(".velo:not(.sale) .fila", { hasText: "Renombrar o mover" }).tap(); await p.locator(".dialogo input").fill("juego/cohete.py"); await p.locator(".dialogo .principal").tap(); await p.locator(".tab.activa", { hasText: "cohete.py" }).waitFor(); assert.equal(await texto(), "vida = 3");
    await toca("Opciones de cohete.py"); await p.locator(".velo:not(.sale) .fila", { hasText: "Duplicar" }).tap(); await p.locator(".nodo", { hasText: "cohete_copia.py" }).waitFor();
    await toca("Opciones de juego"); await p.locator(".velo:not(.sale) .fila", { hasText: "Borrar" }).tap(); await p.locator(".dialogo .principal").tap(); await p.locator(".nodo", { hasText: "cohete.py" }).waitFor({ state: "detached" }); await p.waitForTimeout(300);
    await cierra(); assert.equal(await p.locator(".tab", { hasText: "cohete" }).count(), 0); assert.ok(!fs.existsSync(`${datos}/proyectos/juego`));
  });
  await prueba("Python interactivo", async () => {
    await herr("Interactivo"); for (const l of ["for i in range(2):", "    print('v', i)", null]) { await p.locator(".pide").waitFor(); if (l !== null) await p.getByLabel("Entrada del programa").fill(l); await p.keyboard.press("Enter"); await p.waitForTimeout(150); }
    await p.locator(".pide").waitFor(); assert.match(await salida.innerText(), /v 0\nv 1/); await cap("13-interactivo"); await p.locator("#consola").getByRole("button", { name: "Detener" }).tap(); await cierra();
  });
  await prueba("ajustes, tema claro y sesión restaurada", async () => {
    await poner("print('sesión')"); await herr("Ajustes"); await cap("14-ajustes"); await p.getByText("Hoja blanca").tap(); await cierra(); await cap("15-claro"); await p.waitForTimeout(800);
    await p.reload(); await p.waitForFunction(() => window.__listo); assert.equal(await p.locator("html").getAttribute("data-tema"), "papel"); assert.equal(await texto(), "print('sesión')");
  });
  await prueba("todo cabe en la pantalla (320 px y tableta)", async () => {
    for (const [w, a] of [[320, 560], [740, 360], [1200, 800]]) {
      await p.setViewportSize({ width: w, height: a }); await p.waitForTimeout(150);
      const fuera = await p.evaluate(() => [...document.querySelectorAll("#barra > *, .fila-teclas > *, #estado > *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1); }).map((e) => e.className));
      assert.deepEqual(fuera, []); await cap(`16-${w}`);
    }
    await toca("Ejecutar"); await salida.getByText("Programa terminado").waitFor(); await cap("17-tableta"); assert.ok(await p.locator("#editor").isVisible());
  });
  await prueba("sin errores de JavaScript", async () => assert.deepEqual(errores, []));
  await nav.close();
})().catch((e) => { console.error(e); mal++; }).finally(() => { srv.kill(); fs.rmSync(datos, { recursive: true, force: true }); console.log(mal ? `${mal} fallos` : "Todo correcto"); process.exit(mal ? 1 : 0); });

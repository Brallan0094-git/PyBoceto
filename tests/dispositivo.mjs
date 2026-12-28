// Prueba en un Android conectado (versión debug): node tests/dispositivo.mjs
import { execFileSync } from "node:child_process";
import assert from "node:assert";
const adb = (...a) => execFileSync(process.env.ADB || "adb", a, { encoding: "utf8" }).trim();
const seg = (n) => new Promise((r) => setTimeout(r, n * 1000));
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + "s", ...a);
const hasta = async (n, f, max = 900) => { const t = Date.now(); for (;;) { const v = await Promise.resolve().then(f).catch(() => 0); if (v) return log("✓", n), v; if ((Date.now() - t) / 1000 > max) throw new Error("Sin respuesta: " + n); await seg(1); } };

const pid = await hasta("app en marcha", () => adb("shell", "pidof", "com.pyboceto.app").split(" ")[0]);
adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
const ws = new WebSocket(await hasta("WebView", async () => (await (await fetch("http://localhost:9333/json")).json())[0]?.webSocketDebuggerUrl));
await new Promise((r) => (ws.onopen = r));
let id = 0; const esp = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) esp.get(d.id)?.(d); else if (d.method === "Runtime.exceptionThrown") log("ERROR JS", d.params.exceptionDetails.exception?.description); };
const cdp = (method, params = {}) => new Promise((r) => { esp.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (e) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
await cdp("Runtime.enable");
const arranque = await hasta("fin del arranque", () => js(`return window.__listo ? "ok" : (document.querySelector("#arranque-texto") || {}).textContent.replace("Afilando el lápiz…", "")`));
assert.equal(arranque, "ok");
log("  ", await js("return navigator.userAgent.match(/Chrome.\\S+/)[0]"));

// Llamadas directas al motor a través del puente nativo.
await js(`window.L=(m,...a)=>new Promise((si,no)=>{const id=1e6+(window.K=(window.K||0)+1),v=__puente.responder;window.R=window.R||{};R[id]=[si,no];if(!window.P){window.P=v;__puente.responder=(i,t)=>{if(R[i]){const r=JSON.parse(t);R[i][r.ok?0:1](r.ok?r.v:new Error(r.e))}else P.call(__puente,i,t)}}PyHost.llamar(id,m,JSON.stringify(a))});`);
const comp = async (c) => { const l = c.split("\n"); const t = Date.now(); const r = await js(`return (await L("completar","t.py",${JSON.stringify(c)},${l.length},${l.at(-1).length})).opciones.map(o=>o.n)`); return [r, Date.now() - t]; };
for (const [c, e] of [["import math\nmath.sq", "sqrt"], ["import os\nos.pat", "path"], ["'a'.upp", "upper"], ["import js", "json"], ["from pathlib import Path\nPath('a').read_t", "read_text"], ["import collections\ncollections.Cou", "Counter"]]) { const [r, ms] = await comp(c); assert.ok(r.includes(e), c + " → " + r); log("✓ completar", JSON.stringify(c), ms + " ms"); }
assert.match((await js(`return await L("revisar","if x\\n")`))[0].msg, /Falta/); log("✓ errores en español");
assert.equal(await js(`return await L("formatear","x=1\\n")`), "x = 1\n"); log("✓ formato");

// Interfaz real con toques y teclas del sistema Android.
await js("while(__atras());"); await seg(1);
const punto = async (sel) => JSON.parse(await js(`const e=${sel};const r=e.getBoundingClientRect(),k=devicePixelRatio;return JSON.stringify([(r.x+r.width/2)*k,(r.y+r.height/2)*k])`));
const barra = Number(process.env.BARRA ?? (adb("shell", "dumpsys", "window").match(/type=ITYPE_STATUS_BAR frame=\[0,0\]\[\d+,(\d+)\]/)?.[1] || 0));
const tocar = async (sel) => { const [x, y] = await punto(sel); adb("shell", "input", "tap", Math.round(x), Math.round(y + barra)); };
const q = (s) => `document.querySelector(${JSON.stringify(s)})`;
const salida = () => js(`return ${q(".salida")}.innerText`);
await tocar(q(".correr")); await hasta("el programa pide un dato", () => js(`return !!${q(".pide")}`)); await seg(2);
adb("shell", "input", "text", "Ada"); await hasta("texto del teclado en la consola", async () => (await js(`return ${q(".entrada input")}.value`)) === "Ada");
adb("shell", "input", "keyevent", "66"); await hasta("programa terminado", async () => /Hola, Ada! Tu nombre tiene 3[^]*terminado/.test(await salida()));
await js("while(__atras());"); await seg(1);
const correr = async (c) => { await js(`const e=${q(".cm-content")};e.focus();document.execCommand("selectAll")`); await seg(.5); await js(`const d=new DataTransfer();d.setData("text/plain",${JSON.stringify(c)});${q(".cm-content")}.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))`); await seg(.5); await js(`${q(".correr")}.click()`); };
await correr("while True:\n    print('x')\n"); await hasta("bucle infinito imprimiendo", async () => /x\nx/.test(await salida()));
await js(`${q("#consola .bi.peligro")}.click()`); await hasta("detenido", async () => (await js(`return ${q("#consola .estado")}.textContent`)) === "detenido"); await js("while(__atras());");
await correr("import sys, ssl, sqlite3, json, asyncio\ndef f(n):\n    return 1 if n == 0 else 1 + f(n - 1)\nprint(f(900), sys.version.split()[0])\n1/0\n");
await hasta("error con pista y sin líneas internas", async () => { const s = await salida(); return /901 3\.11/.test(s) && /Dividiste/.test(s) && !/ejecutor|chaquo/i.test(s); }).catch(async (e) => { console.log(await salida()); throw e; });
await js("while(__atras());"); await correr("def g(n):\n    r = n * 2\n    return r\ng(4)\n"); await hasta("vuelve a ejecutar", async () => /terminado/.test(await salida())); await js("while(__atras());");
await js(`document.querySelector('[aria-label^="Depurar"]').click()`); await hasta("depurador en pausa", () => js(`return !!${q("#depurador:not([hidden]) .dep-donde")}`));
await js(`document.querySelector('[aria-label="Continuar"]').click()`); await hasta("depuración terminada", async () => (await js(`return ${q("#depurador")}.hidden`)));
if (process.env.RED) { log("✓ paquete:", await js(`return (await L("instalar","${process.env.RED}")).join()`)); }
log("Todo correcto en el dispositivo"); process.exit(0);

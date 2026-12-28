// Comunicación con el motor Python: puente nativo en Android, HTTP en desarrollo.
const nativo = window.PyHost;
const pendientes = new Map();
const oyentes = new Set();
let secuencia = 0;

export const esAndroid = !!nativo;

window.__puente = {
  responder(id, texto) {
    const p = pendientes.get(id);
    if (!p) return;
    pendientes.delete(id);
    const r = JSON.parse(texto);
    r.ok ? p.si(r.v) : p.no(new Error(r.e));
  },
  evento(texto) {
    const e = JSON.parse(texto);
    oyentes.forEach((f) => f(e));
    return true;
  },
};

export async function llamar(m, ...a) {
  if (nativo) {
    return new Promise((si, no) => {
      pendientes.set(++secuencia, { si, no });
      nativo.llamar(secuencia, m, JSON.stringify(a));
    });
  }
  const r = await (await fetch("/", { method: "POST", body: JSON.stringify({ m, a }) })).json();
  if (!r.ok) throw new Error(r.e);
  return r.v;
}

export function alEvento(f) { oyentes.add(f); }

if (!nativo) {
  (async () => {
    let n = 0;
    for (;;) {
      try {
        for (const e of await llamar("eventos", n)) { n++; oyentes.forEach((f) => f(e)); }
      } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
  })();
}

/** Mientras una llamada está en curso solo se conserva la petición más reciente. */
export function soloUltima(m) {
  let ocupada = false, espera = null;
  const lanzar = async ({ a, si, no }) => {
    ocupada = true;
    try { si(await llamar(m, ...a)); } catch (e) { no(e); }
    ocupada = false;
    if (espera) { const s = espera; espera = null; lanzar(s); }
  };
  return (...a) => new Promise((si, no) => {
    if (!ocupada) return lanzar({ a, si, no });
    if (espera) espera.si(undefined);
    espera = { a, si, no };
  });
}

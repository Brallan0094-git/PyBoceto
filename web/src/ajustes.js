// Preferencias guardadas en el dispositivo.
const POR_DEFECTO = { tema: "plano", letra: 15, ajustar: false, sugerir: true, parentesis: true, revisar: true, tecladoCodigo: true, tabs: [], activa: null, pausas: {}, visto: false };
let datos;
try { datos = { ...POR_DEFECTO, ...JSON.parse(localStorage.getItem("pyboceto") || "{}") }; } catch { datos = { ...POR_DEFECTO }; }

export const ajustes = datos;
export function guardarAjustes(cambios) {
  Object.assign(datos, cambios);
  localStorage.setItem("pyboceto", JSON.stringify(datos));
}

// Funciones que faltan en WebViews antiguos (Chrome 80 a 91). Debe importarse lo primero.
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function (...n) { this.textContent = ""; this.append(...n); };
}
for (const C of [Array, String]) {
  if (!C.prototype.at) Object.defineProperty(C.prototype, "at", { configurable: true, writable: true, value(i) { return this[i < 0 ? this.length + i : i]; } });
}
if (!Object.hasOwn) Object.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
if (!String.prototype.replaceAll) {
  Object.defineProperty(String.prototype, "replaceAll", { configurable: true, writable: true, value(a, b) { return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(b); } });
}

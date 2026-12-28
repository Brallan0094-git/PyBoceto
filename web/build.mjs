import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
const dest = "../app/src/main/assets/www";
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
await build({
  entryPoints: ["src/main.js"], bundle: true, minify: true, format: "iife",
  target: ["chrome80"], outfile: `${dest}/app.js`,
  loader: { ".woff2": "file", ".woff": "empty" }, assetNames: "fuentes/[name]", logLevel: "info",
});
cpSync("public", dest, { recursive: true });

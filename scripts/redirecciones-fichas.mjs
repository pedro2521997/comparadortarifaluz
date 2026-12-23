// Después de construir la web: las fichas de tarifas y compañías que ya no existen redirigen a su compañía o al listado,
// y las que han vuelto dejan de redirigir (en Cloudflare una redirección gana a la página).
// data/fichas.json recuerda todas las fichas que ha habido; el resto de reglas sigue en apps/web/public/_redirects.
//
// Uso: node scripts/redirecciones-fichas.mjs [--guardar]
//   --guardar  apunta además en data/fichas.json las fichas de este build (lo hace el catálogo diario)

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Reglas finales. `hay` y `conocidas`: { tarifas: [slug], comercializadoras: [slug] }. */
export function redirecciones(reglas, hay, conocidas) {
  const existe = new Set([...hay.tarifas.map((s) => `/tarifas/${s}/`), ...hay.comercializadoras.map((s) => `/comercializadoras/${s}/`)]);
  const lineas = reglas.split("\n").filter((l) => !existe.has(l.trim().split(/\s+/)[0]));
  const yaRedirige = new Set(lineas.map((l) => l.trim().split(/\s+/)[0]));
  const nuevas = [];
  const poner = (de, a) => {
    if (!existe.has(de) && !yaRedirige.has(de)) nuevas.push(`${de} ${a} 301`);
  };
  // La compañía de una ficha es la marca más larga con la que empieza su dirección.
  const marcas = [...hay.comercializadoras].sort((a, b) => b.length - a.length);
  for (const s of conocidas.tarifas) {
    const m = marcas.find((x) => s.startsWith(`${x}-`));
    poner(`/tarifas/${s}/`, m ? `/comercializadoras/${m}/` : "/tarifas/");
  }
  for (const s of conocidas.comercializadoras) poner(`/comercializadoras/${s}/`, "/comercializadoras/");
  if (!nuevas.length) return lineas.join("\n");
  return `${lineas.join("\n").trimEnd()}\n\n# Fichas retiradas del catálogo (scripts/redirecciones-fichas.mjs)\n${nuevas.join("\n")}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const DIST = new URL("../apps/web/dist/", import.meta.url);
  const FICHAS = new URL("../data/fichas.json", import.meta.url);
  const carpetas = (d) => readdirSync(new URL(d, DIST), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const hay = { tarifas: carpetas("tarifas/"), comercializadoras: carpetas("comercializadoras/") };
  const conocidas = JSON.parse(readFileSync(FICHAS, "utf8"));
  const fichero = new URL("_redirects", DIST);
  const antes = readFileSync(fichero, "utf8");
  const despues = redirecciones(antes, hay, conocidas);
  if (despues !== antes) writeFileSync(fichero, despues);
  if (process.argv.includes("--guardar")) {
    const unir = (k) => [...new Set([...conocidas[k], ...hay[k]])].sort();
    writeFileSync(FICHAS, JSON.stringify({ tarifas: unir("tarifas"), comercializadoras: unir("comercializadoras") }, null, 1) + "\n");
  }
  const reglas = (t) => t.split("\n").filter((l) => l.startsWith("/")).length;
  console.log(`Fichas: ${hay.tarifas.length} tarifas y ${hay.comercializadoras.length} compañías · redirecciones: ${reglas(antes)} → ${reglas(despues)}`);
}

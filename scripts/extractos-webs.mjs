// Guarda en scripts/test/webs.json un extracto mínimo de cada página que leen los lectores, para los tests.
// Se recorta la página real por los dos lados mientras el lector dé lo mismo.
//
// Uso: node scripts/extractos-webs.mjs   (después de añadir o corregir un lector en scripts/lib/lectores.mjs)

import { readFileSync, writeFileSync } from "node:fs";
import { bajar } from "./leer-webs.mjs";
import { LECTORES } from "./lib/lectores.mjs";

const { tarifas } = JSON.parse(readFileSync(new URL("../data/tarifas-manuales.json", import.meta.url), "utf8"));
const paginas = new Map(), extractos = {};
for (const t of tarifas) {
  const leer = LECTORES[t.id];
  if (!leer) continue;
  if (!paginas.has(t.url_fuente)) paginas.set(t.url_fuente, await bajar(t.url_fuente));
  const pagina = paginas.get(t.url_fuente);
  const lee = JSON.stringify(leer(pagina));
  const vale = (a, b) => {
    try {
      return JSON.stringify(leer(pagina.slice(a, b))) === lee;
    } catch {
      return false;
    }
  };
  let a = 0, b = pagina.length;
  for (let paso = 1 << 16; paso; paso >>= 1) {
    while (b - paso > a && vale(a, b - paso)) b -= paso;
    while (a + paso < b && vale(a + paso, b)) a += paso;
  }
  extractos[t.id] = { texto: pagina.slice(a, b), lee: JSON.parse(lee) };
  console.log(`${t.id}: ${b - a} caracteres`);
}
writeFileSync(new URL("test/webs.json", import.meta.url), JSON.stringify(extractos, null, 1) + "\n");

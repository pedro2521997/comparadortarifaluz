// Guarda la foto del catálogo de tarifas (CNMC + tarifas a mano) en data/catalogos/AAAA-MM.json.
// De ahí salen el informe mensual (/informes/) y las descargas de datos abiertos (/datos/).
// Cada mes se queda con su última foto; los meses anteriores no se tocan, porque otros pueden haberlos citado.
//
// Uso: node scripts/archivar-catalogo.mjs [tarifas.json] [tarifas-manuales.json]
// Lo llama también scripts/importar-cnmc.mjs al terminar.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { haCaducado } from "./lib/cnmc.mjs";

const RAIZ = new URL("../data/", import.meta.url);

/** Lo necesario para recalcular y describir cada tarifa: fuera los textos largos de condiciones. */
function reducir(t) {
  const { notas, info, comision, url_contratar, ...resto } = t;
  if (!info) return resto;
  const { penalizacion, condiciones_revision, validez, url_contrato, contratacion, revision, ...util } = info;
  return { ...resto, info: util };
}

/**
 * La foto de un mes. Una tarifa a mano solo entra si su precio se comprobó ese mismo mes: con un precio de un mes
 * anterior, el informe diría «no ha cambiado» sin saberlo. Por lo mismo, no entran las de la CNMC que ya han caducado.
 */
export function fotoDe(tarifas, manuales) {
  const fecha = tarifas.actualizado.slice(0, 10);
  const clave = (t) => `${t.comercializadora}|${t.nombre}`;
  const enCnmc = new Set(tarifas.tarifas.map(clave));
  const delMes = manuales.tarifas.filter((t) => String(t.fecha_comprobacion).slice(0, 7) === fecha.slice(0, 7) && !enCnmc.has(clave(t)));
  return {
    _nota: "Foto del catálogo en esa fecha. Precios SIN impuestos. La genera scripts/archivar-catalogo.mjs; no editar a mano.",
    fecha,
    tarifas: [...tarifas.tarifas.filter((t) => !haCaducado(t, fecha)), ...delMes].map(reducir),
  };
}

export function archivarCatalogo(tarifas, manuales) {
  const salida = fotoDe(tarifas, manuales);
  const dir = new URL("catalogos/", RAIZ);
  mkdirSync(dir, { recursive: true });
  const fichero = new URL(`${salida.fecha.slice(0, 7)}.json`, dir);
  writeFileSync(fichero, JSON.stringify(salida, null, 1) + "\n");
  return { fichero: fileURLToPath(fichero), n: salida.tarifas.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const leer = (ruta, defecto) => JSON.parse(readFileSync(ruta ?? new URL(defecto, RAIZ), "utf8"));
  const r = archivarCatalogo(leer(process.argv[2], "tarifas.json"), leer(process.argv[3], "tarifas-manuales.json"));
  console.log(`${r.n} tarifas → ${r.fichero}`);
}

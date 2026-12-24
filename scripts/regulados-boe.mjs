// Busca en el BOE los precios regulados de 2027 (peajes de la CNMC, cargos y bono social del Ministerio) y, en cuanto se
// publican, los pone en data/cambios-2027.json y data/regulados.json. Sin esto, desde el 1 de enero la web seguiría
// calculando con los de 2026 hasta que alguien lo cambiara a mano.
// Seguro: solo acepta cifras a menos de un 15 % de las propuestas oficiales; si algo no cuadra, avisa y no toca nada.
// Uso: node scripts/regulados-boe.mjs   (lo lanza el build diario; sin nada pendiente termina sin conectarse)

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DATA = new URL("../data/", import.meta.url);
const ANIO = 2027;
const ANTES = String(ANIO - 1);

/** Qué norma es un título del BOE. La orden de cargos puede llevar también el bono social. */
export function normasDe(titulo, anio = ANIO) {
  if (!titulo.includes(String(anio)) || /corrección de errores|audiencia|información pública|\bgas\b/i.test(titulo)) return [];
  const n = [];
  if (/valores de los peajes de acceso a las redes de transporte y distribución de electricidad/i.test(titulo)) n.push("peajes");
  if (/precios de los cargos del sistema eléctrico/i.test(titulo)) n.push("cargos");
  if (/reparto de las cantidades a financiar relativas al bono social/i.test(titulo)) n.push("bono");
  return n;
}

const texto = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const N = "(\\d+,\\d{6})";
const cifras = (t, re, que) => {
  const m = t.match(re);
  if (!m) throw new Error(`No encuentro ${que}`);
  return m.slice(1).map((x) => Number(x.replace(",", ".")));
};

/** Valores 2.0TD de la resolución de peajes. */
export function leerPeajes(html) {
  const t = texto(html);
  const [a, b] = cifras(t, new RegExp(`potencia del peaje de transporte y distribución \\([^)]*\\)(?: Periodo \\d)+ 2\\.0 ?TD ${N} ${N}`, "i"), "los peajes de potencia");
  const [x, y, z] = cifras(t, new RegExp(`energía del peaje de transporte y distribución \\([^)]*\\)(?: Periodo \\d)+ 2\\.0 ?TD ${N} ${N} ${N}`, "i"), "los peajes de energía");
  return { potencia: { p1: a, p2: b }, energia: { p1: x, p2: y, p3: z } };
}
/** Valores del segmento 1 (hogares) de la orden de cargos. */
export function leerCargos(html) {
  const t = texto(html);
  const [a, b] = cifras(t, new RegExp(`Término de potencia de los cargos \\([^)]*\\)(?: Periodo \\d)+ 1 ${N} ${N}`, "i"), "los cargos de potencia");
  const [x, y, z] = cifras(t, new RegExp(`Término de energía de los cargos \\([^)]*\\)(?: Periodo \\d)+ 1 ${N} ${N} ${N}`, "i"), "los cargos de energía");
  return { potencia: { p1: a, p2: b }, energia: { p1: x, p2: y, p3: z } };
}
/** € al año por punto de suministro que ponen las comercializadoras. */
export function leerBono(html) {
  return cifras(texto(html), new RegExp(`actividad de comercialización será de ${N}`, "i"), "el valor del bono social")[0];
}

export function comprobar(nuevo, propuesto, que) {
  const pares = typeof nuevo === "number" ? [[nuevo, propuesto]] : Object.keys(nuevo).map((k) => [nuevo[k], propuesto[k]]);
  for (const [a, b] of pares) if (!(a > 0) || Math.abs(a / b - 1) > 0.15) throw new Error(`${que}: ${a} está lejos de lo propuesto (${b})`);
}

const redondo = (n) => Math.round(n * 1e6) / 1e6;
/** Añade a `lista` el valor de 2027 y cierra el anterior. Si ya está, lo cambia. */
function poner(lista, valor) {
  const desde = `${ANIO}-01-01`;
  const i = lista.findIndex((v) => v.vigente_desde === desde);
  if (i >= 0) lista.splice(i, 1);
  for (const v of lista) if (v.vigente_hasta === null) v.vigente_hasta = `${ANTES}-12-31`;
  lista.push({ ...valor, vigente_desde: desde, vigente_hasta: null });
}

/** Lleva los valores ya aprobados de `cambios` a `regulados`. Peajes y cargos van juntos: el precio es la suma. */
export function aplicar(cambios, regulados) {
  const { aprobado: ok, potencia_eur_kw_anio: pot, energia_eur_kwh: ene } = cambios;
  const boe = (id) => `https://www.boe.es/diario_boe/txt.php?id=${id}`;
  const suma = (x, k) => x.peaje[k] + x.cargo[k];
  if (ok.peajes && ok.cargos) {
    const fuente = boe(ok.peajes), nota = `Peajes ${ok.peajes} + cargos ${ok.cargos} (scripts/regulados-boe.mjs).`;
    const ult = regulados.pvpc_potencia_eur_kw_dia.findLast((v) => v.vigente_desde < `${ANIO}-01-01`);
    // El margen de comercialización de la PVPC no cambia con estas normas: es lo que ya había por encima de peajes y cargos.
    const dia = (k) => redondo(ult[k] + (suma(pot[ANIO], k) - suma(pot[ANTES], k)) / 365);
    poner(regulados.pvpc_potencia_eur_kw_dia, { p1: dia("p1"), p2: dia("p2"), fuente, verificar: false, nota });
    poner(regulados.peajes_cargos_energia_eur_kwh, { p1: redondo(suma(ene[ANIO], "p1")), p2: redondo(suma(ene[ANIO], "p2")), p3: redondo(suma(ene[ANIO], "p3")), fuente, verificar: false, nota });
  }
  if (ok.bono) poner(regulados.bono_social_eur_dia, { valor: redondo(cambios.bono_social_eur_anio[ANIO] / 365), fuente: boe(ok.bono), verificar: false, nota: "Lo que pone cada comercializadora por punto de suministro." });
}

async function pedir(url, tipo) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { Accept: tipo, "User-Agent": "Mozilla/5.0 (compatible; comparador-luz)" }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (r?.ok) return r;
    if (r?.status === 404) return null; // domingo, o aún no ha salido
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
  throw new Error(`El BOE no responde: ${url}`);
}

/** Normas de un día: [{ id, normas }] */
export async function buscarDia(fecha, anio = ANIO) {
  const r = await pedir(`https://www.boe.es/datosabiertos/api/boe/sumario/${fecha.replaceAll("-", "")}`, "application/json");
  const lista = [];
  const ver = (o) => {
    if (!o || typeof o !== "object") return;
    if (typeof o.titulo === "string" && o.identificador?.startsWith("BOE-A")) {
      const normas = normasDe(o.titulo, anio);
      if (normas.length) lista.push({ id: o.identificador, normas });
    }
    for (const k in o) ver(o[k]);
  };
  if (r) ver(await r.json());
  return lista;
}
export const leerNorma = async (id) => (await pedir(`https://www.boe.es/diario_boe/txt.php?id=${id}`, "text/html")).text();

async function main() {
  const fc = new URL(`cambios-${ANIO}.json`, DATA), fr = new URL("regulados.json", DATA);
  const cambios = JSON.parse(readFileSync(fc, "utf8"));
  const falta = (n) => !cambios.aprobado[n];
  const hoy = new Date().toISOString().slice(0, 10);
  if (!Object.keys(cambios.aprobado).some(falta) || hoy > `${ANIO}-03-31`) return console.log("Precios regulados: nada pendiente.");

  // Desde la última revisión (con dos días de margen); así no se pide cada vez un mes entero.
  let cambiado = false;
  for (let t = Date.parse(cambios.revisado) - 2 * 864e5; t <= Date.parse(hoy); t += 864e5) {
    const dia = new Date(t).toISOString().slice(0, 10);
    for (const { id, normas } of await buscarDia(dia)) {
      const html = normas.some(falta) ? await leerNorma(id) : "";
      for (const n of normas.filter(falta)) {
        if (n === "bono") {
          const v = leerBono(html);
          comprobar(v, cambios.bono_social_eur_anio[ANIO], "Bono social");
          cambios.bono_social_eur_anio[ANIO] = v;
        } else {
          const v = n === "peajes" ? leerPeajes(html) : leerCargos(html), k = n === "peajes" ? "peaje" : "cargo";
          comprobar(v.potencia, cambios.potencia_eur_kw_anio[ANIO][k], `${n}, potencia`);
          comprobar(v.energia, cambios.energia_eur_kwh[ANIO][k], `${n}, energía`);
          cambios.potencia_eur_kw_anio[ANIO][k] = v.potencia;
          cambios.energia_eur_kwh[ANIO][k] = v.energia;
        }
        cambios.aprobado[n] = id;
        cambiado = true;
        console.log(`::notice::${n} de ${ANIO} publicados en el BOE (${dia}, ${id})`);
      }
    }
  }
  if (!cambiado) return console.log(`Precios regulados de ${ANIO}: aún no están en el BOE.`);
  cambios.revisado = hoy;
  const regulados = JSON.parse(readFileSync(fr, "utf8"));
  aplicar(cambios, regulados);
  writeFileSync(fc, JSON.stringify(cambios, null, 2) + "\n");
  writeFileSync(fr, JSON.stringify(regulados, null, 2) + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((e) => {
    console.log(`::warning::Precios regulados de ${ANIO}: ${e.message}`);
    process.exit(1);
  });

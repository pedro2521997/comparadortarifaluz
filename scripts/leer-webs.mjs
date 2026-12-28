// Lee cada día en la web oficial de cada comercializadora el precio de las tarifas que no están en el comparador de la
// CNMC (data/tarifas-manuales.json) y lo actualiza. Cada tarifa se lee como dice scripts/lib/lectores.mjs.
//
// Un precio solo cambia si la lectura es completa, razonable y no da un salto raro. Si algo falla se queda el último
// comprobado, con su fecha; a los 7 días sin poder leerlo sale «por revisar» y detrás en el ranking (packages/tarifa).
//
// Uso: node scripts/leer-webs.mjs [--todas] [--aceptar=id,id]
//   --todas    vuelve a leer también las que ya se han leído hoy
//   --aceptar  da por buenos los saltos de precio y los descuentos nuevos de esas tarifas
// Sale con código 1 si hay algo que mirar: una web que lleva 2 días sin poder leerse, un salto de precio o una tarifa
// copiada a mano que caducó ayer.

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MAX_CAMBIO, salto } from "./controlar-catalogo.mjs";
import { LECTORES, textoDe } from "./lib/lectores.mjs";

const FICHERO = new URL("../data/tarifas-manuales.json", import.meta.url);
// Nos identificamos con el nombre de la web. Si una compañía no nos deja leerla, su tarifa se copia a mano.
const AGENTE = "comparadortarifaluz.es (+https://comparadortarifaluz.es/como-funciona/)";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Si la web redondea (0,0759) y el valor guardado es más exacto (0,075903), se queda el guardado. */
function conserva(guardado, leido) {
  const decimales = String(leido).split(".")[1]?.length ?? 0;
  return guardado != null && Math.abs(guardado - leido) <= 0.51 * 10 ** -decimales ? guardado : leido;
}
const precios = (guardado, leido) => Object.fromEntries(Object.entries(leido).map(([k, v]) => [k, conserva(guardado?.[k], v)]));

/** Potencia de peajes y cargos del BOE (€/kW·día): la de la PVPC sin los 3,113 €/kW·año de margen que lleva la punta. */
export function potenciaBoe(hoy) {
  const { pvpc_potencia_eur_kw_dia: l } = JSON.parse(readFileSync(new URL("../data/regulados.json", import.meta.url), "utf8"));
  const v = l.find((x) => x.vigente_desde <= hoy && (!x.vigente_hasta || x.vigente_hasta >= hoy));
  if (!v) throw new Error("no hay precio regulado de la potencia para hoy");
  return { p1: Math.round((v.p1 - 3.113 / 365) * 1e4) / 1e4, p2: v.p2 };
}

/** Devuelve la tarifa con lo leído, o lanza un error con el motivo para no tocarla. */
export function aplicar(t, leido, hoy, aceptar = false) {
  if (!leido.potencia || (t.tipo !== "indexada" && !leido.energia)) throw new Error("lectura incompleta");
  const nueva = { ...t, potencia: precios(t.potencia, leido.potencia === "boe" ? potenciaBoe(hoy) : leido.potencia), fecha_comprobacion: hoy, lectura_diaria: true, info: { ...t.info } };
  if (leido.energia) nueva.energia = precios(t.energia, leido.energia);
  if (leido.cuota_fija_mes !== undefined) nueva.cuota_fija_mes = leido.cuota_fija_mes;
  if (leido.margen_kwh !== undefined) nueva.indexada = { ...t.indexada, margen_kwh: leido.margen_kwh };
  if (leido.validez) nueva.info.validez = leido.validez;

  const fuera = (min, max) => (x) => !Number.isFinite(x) || x < min || x > max;
  if (Object.values(nueva.potencia).some(fuera(0, 0.3))) throw new Error("potencia fuera de lo normal");
  if (Object.values(nueva.energia ?? {}).some(fuera(0.03, 0.6))) throw new Error("energía fuera de lo normal");
  if (fuera(0, 20)(nueva.cuota_fija_mes) || fuera(0, 0.1)(nueva.indexada?.margen_kwh ?? 0)) throw new Error("cuota o margen fuera de lo normal");

  const mirar = (motivo) => Object.assign(new Error(`${motivo}: compruébalo y usa --aceptar=${t.id}`), { mirar: true });
  const e = (x) => (x.energia ? ["p1", "p2", "p3"].map((p) => x.energia[p]) : [x.indexada.margen_kwh]);
  const mayor = Math.max(...e(t).map((x, i) => salto(x, e(nueva)[i])), salto(t.potencia.p1 + t.potencia.p2, nueva.potencia.p1 + nueva.potencia.p2));
  if (!aceptar && mayor > MAX_CAMBIO) throw mirar(`un precio cambia un ${Math.round(mayor * 100)} %`);
  if (leido.energia) {
    const antes = t.info?.descuento_energia, dto = leido.descuento;
    if (!aceptar && (antes?.pct !== dto?.pct || antes?.meses !== dto?.meses)) throw mirar(`el descuento cambia de ${antes?.pct ?? 0} a ${dto?.pct ?? 0} (revisa también las notas)`);
    if (dto) nueva.info.descuento_energia = dto;
    else delete nueva.info.descuento_energia;
    // La letra pequeña dice cuánto queda con el descuento: «(0,12999 €/kWh)».
    if (dto && leido.conDescuento) nueva.notas = t.notas?.replace(/0,\d+(?= €\/kWh)/, String(leido.conDescuento).replace(".", ","));
  }
  return nueva;
}

export async function bajar(url) {
  let motivo;
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": AGENTE, "Accept-Language": "es" }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return textoDe(await r.text());
      motivo = `la web responde ${r.status}`;
      if (r.status < 500) break;
    } catch (e) {
      motivo = `la web no responde (${e.cause?.code ?? e.name})`;
    }
    await espera(3000 * i);
  }
  throw new Error(motivo);
}

async function principal() {
  const aceptar = process.argv.find((a) => a.startsWith("--aceptar="))?.slice(10).split(",") ?? [];
  const hoy = new Date().toISOString().slice(0, 10);
  const datos = JSON.parse(readFileSync(FICHERO, "utf8"));
  const paginas = new Map();
  const cambios = [], fallos = [], avisos = [];
  let leidas = 0;

  for (const [i, t] of datos.tarifas.entries()) {
    const nombre = `${t.comercializadora} · ${t.nombre}`;
    if (!LECTORES[t.id]) {
      const [, d, m, a] = /hasta el (\d{2})\/(\d{2})\/(\d{4})/.exec(t.info?.validez ?? "") ?? [];
      const caducada = a ? dias(`${a}-${m}-${d}`, hoy) : 0;
      if (caducada > 0) (caducada === 1 ? avisos : fallos).push(`${nombre}: caducó el ${d}/${m}/${a} y se copia a mano de ${t.url_fuente}`);
      continue;
    }
    if (t.fecha_comprobacion === hoy && !process.argv.includes("--todas") && !aceptar.includes(t.id)) continue;
    try {
      if (!paginas.has(t.url_fuente)) {
        if (paginas.size) await espera(1000);
        // El error se guarda para que las demás tarifas de esa página no vuelvan a pedirla.
        paginas.set(t.url_fuente, await bajar(t.url_fuente).catch((e) => e));
      }
      const pagina = paginas.get(t.url_fuente);
      if (pagina instanceof Error) throw pagina;
      const nueva = aplicar(t, LECTORES[t.id](pagina), hoy, aceptar.includes(t.id));
      const p = (x) => JSON.stringify([x.energia, x.potencia, x.cuota_fija_mes, x.indexada?.margen_kwh]);
      if (p(t) !== p(nueva)) cambios.push(`${nombre}: ${p(t)} → ${p(nueva)}`);
      datos.tarifas[i] = nueva;
      leidas++;
    } catch (e) {
      (e.mirar || dias(t.fecha_comprobacion, hoy) >= 2 ? avisos : fallos).push(`${nombre}: ${e.message}`);
    }
  }

  if (leidas) writeFileSync(FICHERO, JSON.stringify(datos, null, 2) + "\n");
  const lista = (titulo, l) => (l.length ? ["", `**${titulo} (${l.length})**`, "", ...l.map((x) => `- ${x}`)] : []);
  console.log(
    [
      `${leidas} tarifas leídas en las webs de las compañías.`,
      ...lista("Hay que mirar", avisos),
      ...lista("Sin actualizar hoy (se queda el último precio)", fallos),
      ...lista("Cambian de precio", cambios),
    ].join("\n"),
  );
  if (avisos.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();

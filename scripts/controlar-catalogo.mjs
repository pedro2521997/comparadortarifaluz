// Decide si el catálogo recién importado de la CNMC se puede publicar sin que nadie lo mire.
// Lo usa .github/workflows/tarifas.yml cada día: si algo no pasa, no se publica y queda un PR para revisarlo.
//
// Uso: node scripts/controlar-catalogo.mjs anterior.json [nuevo.json=data/tarifas.json] [descartadas.json]
// Sale con código 1 si hay algún motivo para no publicar.

import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { haCaducado } from "./lib/cnmc.mjs";

/** Parte del catálogo que puede desaparecer de un día para otro sin haber caducado (el 1/11/2026 la CNMC perdió 30 de 67 y luego volvieron). */
export const MAX_BAJAS = 0.2;
/** Cambio de precio a partir del cual lo mira una persona. */
export const MAX_CAMBIO = 0.25;
/** Por debajo de esta diferencia (€/kWh o €/kW·día) un porcentaje alto no significa nada. */
const MIN_DIFERENCIA = 0.02;
const MIN_TARIFAS = 20;

export const salto = (a, b) => (Math.abs(b - a) >= MIN_DIFERENCIA && a > 0 ? Math.abs(b / a - 1) : 0);
const pct = (x) => `${Math.round(x * 100)} %`;

/** Primera palabra del nombre: «ENDESA ENERGÍA S.A.U.» y «Endesa» son la misma compañía. */
const compania = (t) => t.comercializadora.replace(/^ENI /i, "").split(/[\s,]/)[0].toLowerCase();

/**
 * Compara dos catálogos ({ tarifas }). `motivos` vacío = se puede publicar. Los `avisos` no lo impiden, pero hay que mirarlos:
 * el 28/12/2026 Plenitude dejó la CNMC y seguía vendiendo en su web una de las tarifas más baratas.
 */
export function controlar(anterior, nuevo, descartadas = [], manuales = []) {
  const deCnmc = (c) => new Map(c.tarifas.filter((t) => t.origen === "cnmc").map((t) => [t.id, t]));
  const antes = deCnmc(anterior), ahora = deCnmc(nuevo);
  const altas = [...ahora.values()].filter((t) => !antes.has(t.id));
  const bajas = [...antes.values()].filter((t) => !ahora.has(t.id));
  // Que se vaya una oferta a la que se le ha pasado la fecha es lo normal; que se vaya una vigente, no.
  const hoy = nuevo.actualizado ?? "";
  const vigentes = [...ahora.values()].filter((t) => !haCaducado(t, hoy));
  const raras = bajas.filter((t) => !haCaducado(t, hoy));
  const cambios = [], motivos = [];

  for (const [id, t] of ahora) {
    const a = antes.get(id);
    if (!a) continue;
    const precios = (x) => [x.energia.p1, x.energia.p2, x.energia.p3, x.potencia.p1, x.potencia.p2, x.cuota_fija_mes, x.servicio_mes];
    if (JSON.stringify(precios(a)) === JSON.stringify(precios(t))) continue;
    cambios.push({ antes: a, ahora: t });
    const mayor = Math.max(...["p1", "p2", "p3"].map((p) => salto(a.energia[p], t.energia[p])), salto(a.potencia.p1 + a.potencia.p2, t.potencia.p1 + t.potencia.p2));
    if (mayor > MAX_CAMBIO) motivos.push(`${t.comercializadora} · ${t.nombre}: un precio cambia un ${pct(mayor)}`);
  }
  const avisos = [];
  const siguen = new Set([...ahora.values(), ...manuales].map(compania)), enWebs = new Set(manuales.map(compania));
  for (const c of new Set(bajas.filter((t) => !siguen.has(compania(t))).map((t) => t.comercializadora))) avisos.push(`${c} ya no tiene ninguna tarifa en la CNMC: mira si las sigue vendiendo en su web`);
  const ficha = (t) => `${t.comercializadora}|${t.nombre}`, renovadas = new Set(bajas.map(ficha));
  for (const t of altas) if (!renovadas.has(ficha(t)) && enWebs.has(compania(t))) avisos.push(`${t.comercializadora} · ${t.nombre} entra en la CNMC y ya leemos la web de esa compañía: mira si sale repetida`);
  if (vigentes.length < MIN_TARIFAS) motivos.push(`Solo hay ${vigentes.length} tarifas de la CNMC`);
  if (antes.size && raras.length / antes.size > MAX_BAJAS) motivos.push(`Desaparecen ${raras.length} de ${antes.size} tarifas sin haber caducado (${pct(raras.length / antes.size)})`);
  const sinRespuesta = descartadas.filter((d) => d.problemas.some((p) => /no responde/i.test(p)));
  if (sinRespuesta.length) motivos.push(`La CNMC no ha dado el detalle de ${sinRespuesta.length} ofertas`);
  return { altas, bajas, cambios, motivos, avisos };
}

/** Resumen en Markdown (texto del PR y de la ejecución en GitHub). */
export function resumenMd({ altas, bajas, cambios, motivos, avisos = [] }) {
  const lista = (titulo, l) => (l.length ? [``, `**${titulo} (${l.length})**`, ``, ...l] : []);
  const n = (t) => `- ${t.comercializadora} · ${t.nombre}`;
  const e = (t) => [t.energia.p1, t.energia.p2, t.energia.p3].join(" / ");
  return [
    motivos.length ? `**No se ha publicado solo. Revisa:**\n\n${motivos.map((m) => `- ${m}`).join("\n")}` : `Controles superados.`,
    ...lista("Avisos", avisos.map((x) => `- ${x}`)),
    ...lista("Nuevas", altas.map(n)),
    ...lista("Desaparecen", bajas.map(n)),
    ...lista("Cambian de precio", cambios.map((c) => `${n(c.ahora)}: energía ${e(c.antes)} → ${e(c.ahora)} €/kWh`)),
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const leer = (f) => JSON.parse(readFileSync(f, "utf8"));
  const [anterior, nuevo = "data/tarifas.json", descartadas = "data/cnmc/descartadas-ultima.json"] = process.argv.slice(2);
  const r = controlar(leer(anterior), leer(nuevo), existsSync(descartadas) ? leer(descartadas) : [], leer("data/tarifas-manuales.json").tarifas);
  console.log(resumenMd(r));
  if (r.motivos.length) process.exitCode = 1;
}

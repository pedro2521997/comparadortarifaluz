// Textos escritos a mano para la ficha de cada tarifa y de cada compañía (data/textos/). Las cifras van como {variables}
// que se calculan en cada build. Cada texto guarda la huella de las condiciones con que se escribió (huellas.json): si la
// oferta cambia de verdad (permanencia, límites, letra pequeña, precio muy distinto…) el texto deja de mostrarse hasta
// que alguien lo revise, para no decir nada que ya no sea cierto.
// Tras revisar un texto: HUELLAS=1 npx vitest run scripts/test/textos-propios.test.ts
import type { Tarifa } from "@lst/tarifa";
import tarifas1 from "../../../../data/textos/tarifas-1.txt?raw";
import tarifas2 from "../../../../data/textos/tarifas-2.txt?raw";
import companiasTxt from "../../../../data/textos/companias.txt?raw";
import huellasJson from "../../../../data/textos/huellas.json";
import { tarifas } from "./datos";
import { leer, type TextoPropio } from "./leer-textos";
import { ESCENARIOS, filaDe, filaPvpc, filasEscenario, marcas, mejorDe, slugTarifa } from "./catalogo";
import { eur, num } from "./formato";
import type { Fila } from "./ranking";
import { usoDe } from "./uso";

export interface HuellaTarifa {
  fijo: string;
  precios: number[];
}
export interface HuellaCompania {
  tarifas: string[];
  puesto: number;
  /** Tarifas que había en ese ranking */
  de: number;
}

export const TEXTOS_TARIFA = new Map([...leer(tarifas1), ...leer(tarifas2)]);
export const TEXTOS_COMPANIA = leer(companiasTxt);

const [PEQ, MEDIO, GRA] = ESCENARIOS as [(typeof ESCENARIOS)[0], (typeof ESCENARIOS)[0], (typeof ESCENARIOS)[0]];
const porSlug = new Map(tarifas.filter((t) => t.tipo !== "pvpc").map((t) => [slugTarifa(t), t]));

// ---------- Huellas ----------

const letras = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-záéíóúñü]+/g, " ").trim();
/** Resumen corto y estable de un texto largo. */
const resumen = (s: string) => {
  let h = 5381;
  for (const c of s) h = (h * 33 + c.codePointAt(0)!) >>> 0;
  return h.toString(36);
};
export function huellaTarifa(t: Tarifa): HuellaTarifa {
  const i = t.info ?? {}, c = i.contratacion;
  return {
    fijo: [
      t.tipo, usoDe(t), t.permanencia_meses, i.potencia_max_kw ?? "", i.consumo_max_kwh ?? "", i.consumo_min_kwh ?? "", !!i.verde,
      t.servicio_mes ? "servicio" : "", t.cuota_fija_mes ? "cuota" : "", i.promo_primer_anio_eur ? "promo" : "", i.descuento_energia ? `${i.descuento_energia.pct}x${i.descuento_energia.meses}` : "",
      c ? `${+c.internet}${+c.telefono}${+c.oficina}` : "", resumen(letras(i.limitaciones)), resumen(letras(t.notas)),
    ].join("|"),
    precios: [t.potencia ? t.potencia.p1 + t.potencia.p2 : 0, t.energia?.p1 ?? 0, t.energia?.p3 ?? 0].map((x) => +x.toFixed(4)),
  };
}
/** Misma oferta: condiciones iguales y precios que no se han movido más de un 15 %. */
export const mismaOferta = (a: HuellaTarifa | undefined, b: HuellaTarifa) =>
  !!a && a.fijo === b.fijo && a.precios.every((x, i) => Math.abs(x - b.precios[i]!) <= 0.15 * Math.max(x, 0.001));

type Marca = ReturnType<typeof marcas>[number];
/** Cuántas tarifas tiene el ranking de los hogares. */
const enRanking = (e: (typeof ESCENARIOS)[0]) => filasEscenario(e).filter((f) => f.pos).length;
export const huellaCompania = (m: Marca): HuellaCompania => ({ tarifas: m.tarifas.map(slugTarifa).sort(), puesto: mejorDe(m.tarifas, MEDIO).pos, de: enRanking(MEDIO) });
/** Mismo catálogo y más o menos la misma altura del ranking. En proporción: si entran tarifas de otras, bajan todas. */
const mismaCompania = (a: HuellaCompania | undefined, b: HuellaCompania) => !!a && a.tarifas.join() === b.tarifas.join() && Math.abs(a.puesto / a.de - b.puesto / b.de) <= 0.15;

const HUELLAS = huellasJson as { tarifas: Record<string, HuellaTarifa>; companias: Record<string, HuellaCompania> };

// ---------- Cifras ----------

/** Impuestos sobre lo que lleva impuesto eléctrico e IVA, sacados de la propia factura. */
const conImpuestos = (f: Fila) => (1 + f.factura.iee / Math.max(0.01, f.factura.baseIva - f.factura.iee - f.factura.alquiler - f.factura.servicios)) * (1 + f.factura.iva / f.factura.baseIva);
const energiaAnual = (f: Fila) => (f.factura.energia / f.factura.kwh) * conImpuestos(f);
const parteFija = (f: Fila) => f.anual - energiaAnual(f) * MEDIO.anual;

const masMenos = (dif: number) => (Math.abs(dif) < 1 ? "lo mismo" : `${eur(Math.abs(dif))} ${dif > 0 ? "más" : "menos"}`);

/** «sale mejor que ella a partir de unos 2.600 kWh al año»: consumo en que se igualan dos tarifas con 4,6 kW.
 *  Más allá de lo que gasta una vivienda, o del tope de consumo de la oferta, no cuenta. */
function cruce(a: Fila, b: Fila): string {
  const tope = Math.min(8000, a.tarifa.info?.consumo_max_kwh || Infinity);
  const ea = energiaAnual(a), eb = energiaAnual(b), fa = parteFija(a), fb = parteFija(b);
  const k = Math.abs(ea - eb) < 1e-6 ? Infinity : (fb - fa) / (ea - eb);
  if (!(k > 600 && k < tope)) return a.anual < b.anual ? "sale mejor que ella gastes lo que gastes" : "sale peor que ella gastes lo que gastes";
  const n = num(Math.round(k / 100) * 100, 0);
  return ea < eb ? `sale mejor que ella a partir de unos ${n} kWh al año` : `sale mejor que ella mientras gastes menos de unos ${n} kWh al año`;
}

function variables(t: Tarifa) {
  const f = filaDe(t, MEDIO), pvpc = filaPvpc(MEDIO)!;
  const e = t.energia;
  const kwh = (x: number | undefined) => (x === undefined ? null : num(x, 3));
  const simples: Record<string, string | null> = {
    anual: eur(f.anual),
    mes: eur(f.mensual),
    peq: eur(filaDe(t, PEQ).anual),
    gra: eur(filaDe(t, GRA).anual),
    fijo: eur(parteFija(f)),
    potencia: t.potencia ? eur((t.potencia.p1 + t.potencia.p2) * 365) : null,
    kwh: kwh(e?.p1),
    punta: kwh(e?.p1),
    llano: kwh(e?.p2),
    valle: kwh(e?.p3),
    veces: e && e.p3 > 0 ? num(e.p1 / e.p3, 1) : null,
    pvpc: `${masMenos(f.anual - pvpc.anual)} que con la tarifa regulada`,
  };
  /** Valor de una {variable}; null si no se puede calcular (por ejemplo, si la otra tarifa ya no existe). */
  const valor = (clave: string): string | null => {
    const [que, slug, modo] = clave.split(":");
    if (!slug) return simples[que!] ?? null;
    const otra = slug === "pvpc" ? pvpc : porSlug.has(slug) ? filaDe(porSlug.get(slug)!, MEDIO) : null;
    if (!otra) return null;
    const dif = f.anual - otra.anual;
    if (que === "vs") return masMenos(modo === "al-reves" ? -dif : dif);
    if (que === "ahorro") return eur(Math.abs(dif));
    if (que === "cruce") return cruce(f, otra);
    return null;
  };
  const cumple = (c: string | null) => {
    if (!c) return true;
    const pct = (e: (typeof ESCENARIOS)[0]) => (100 * filaDe(t, e).pos) / enRanking(e);
    const v: Record<string, number> = { puesto: f.pos, puestoPeq: filaDe(t, PEQ).pos, puestoGra: filaDe(t, GRA).pos, pct: pct(MEDIO), pctPeq: pct(PEQ), pctGra: pct(GRA), anual: f.anual, pvpc: pvpc.anual };
    return c.split("&&").every((parte) => {
      const [, a, op, b] = /^\s*(\w+)\s*(===|<=|<)\s*(\w+)\s*$/.exec(parte) ?? [];
      const x = v[a!], y = v[b!] ?? Number(b);
      if (x === undefined || Number.isNaN(y)) throw new Error(`Condición que no se entiende en data/textos: ${c}`);
      return op === "===" ? x === y : op === "<=" ? x > 0 && x <= y : x < y;
    });
  };
  return { valor, cumple };
}

/** Texto propio de una tarifa, con sus cifras de hoy; null si no tiene o si la oferta ha cambiado desde que se escribió. */
export function textoTarifa(t: Tarifa): TextoPropio | null {
  const s = slugTarifa(t), b = TEXTOS_TARIFA.get(s);
  if (!b || !mismaOferta(HUELLAS.tarifas[s], huellaTarifa(t))) return null;
  const { valor, cumple } = variables(t);
  if (!cumple(b.condicion)) return null;
  let falta = false;
  const r = (x: string) => x.replace(/\{([^}]+)\}/g, (_, k) => valor(k) ?? ((falta = true), ""));
  const texto = { parrafos: b.parrafos.map(r), preguntas: b.preguntas.map((x) => ({ p: r(x.p), r: r(x.r) })), fuente: b.fuente };
  return falta ? null : texto;
}

/** Texto propio de una compañía. Si su catálogo ha cambiado, solo queda la presentación, que no depende de él. */
export function textoCompania(m: Marca): TextoPropio | null {
  const b = TEXTOS_COMPANIA.get(m.slug);
  if (!b) return null;
  return mismaCompania(HUELLAS.companias[m.slug], huellaCompania(m)) ? b : { ...b, parrafos: b.parrafos.slice(0, 1), preguntas: [] };
}

// Cálculos del catálogo en el build para las páginas de cada comercializadora y de cada tarifa:
// lo que pagaría un hogar en tres situaciones típicas, con los mismos datos y motor que el ranking.

import { calcularFactura, compararTarifas, generarExcedentes, generarLecturas, type Tarifa, type TipoPerfil } from "@lst/tarifa";
import { tarifas, regulados, festivos, dias, ajustesMercado } from "./datos";
import { hoyMadrid, sumarDias } from "./formato";
import { contratable, usoDe, USO_TEXTO, zonasTexto } from "./uso";
import { aFilas, marca, nombrePlan, slugMarca, slugTarifa, type Fila } from "./ranking";

export interface Escenario {
  id: string;
  nombre: string;
  anual: number;
  p1: number;
  p2: number;
  /** Cuándo consume; por defecto, un hogar tipo */
  tipo?: TipoPerfil;
  /** Parte del consumo en punta (1), llano (2) y valle (3), para lo que no gasta como un hogar */
  reparto?: Record<1 | 2 | 3, number>;
  /** Carga un coche eléctrico: entran las ofertas para recargarlo */
  coche?: boolean;
  /** Tiene placas solares: entran las ofertas solares */
  placas?: boolean;
  /** kWh al año que vierte a la red con sus placas */
  vertido?: number;
}

export const ESCENARIOS: Escenario[] = [
  { id: "bajo", nombre: "Piso pequeño o una persona", anual: 1500, p1: 3.45, p2: 3.45 },
  { id: "medio", nombre: "Hogar medio", anual: 3000, p1: 4.6, p2: 4.6 },
  { id: "alto", nombre: "Casa grande o con climatización eléctrica", anual: 5000, p1: 5.75, p2: 5.75 },
];

const hoy = hoyMadrid();
const ultimoPvpc = [...dias].reverse().find((d) => d.fecha <= hoy)?.fecha ?? hoy;
const desde = sumarDias(ultimoPvpc, -364);
const fest = new Set(festivos);
const pvpc = Object.fromEntries(dias.filter((d) => d.fecha >= desde && d.fecha <= ultimoPvpc).map((d) => [d.fecha, d.precios as number[]]));
const mercado = {
  spot: Object.fromEntries(dias.filter((d) => d.fecha >= desde && d.fecha <= ultimoPvpc && d.spot).map((d) => [d.fecha, d.spot!])),
  ajustes: ajustesMercado,
};

const cache = new Map<string, Fila[]>();

/** Todas las tarifas calculadas para un escenario, ordenadas como el ranking (fiables primero, por precio). */
export function filasEscenario(e: Escenario): Fila[] {
  const hit = cache.get(e.id);
  if (hit) return hit;
  const lecturas = generarLecturas({ desde, hasta: ultimoPvpc, anualKwh: e.anual, tipo: e.tipo ?? "estandar", festivos: fest, porPeriodo: e.reparto ?? null });
  const excedentes = e.vertido ? generarExcedentes({ desde, hasta: ultimoPvpc, anualKwh: e.vertido }) : null;
  const filas = aFilas(compararTarifas(lecturas, tarifas, { p1: e.p1, p2: e.p2 }, { regulados, festivos: fest, pvpc, mercado, excedentes }, hoy), null);
  // El puesto cuenta solo ofertas que puede contratar un hogar, como el ranking de /tarifas/. Las demás llevan 0.
  let pos = 0;
  for (const f of filas) f.pos = contratable(f.tarifa, e) ? ++pos : 0;
  cache.set(e.id, filas);
  return filas;
}

/** Factura de los últimos 30 días con la primera tarifa de precio único sin cuotas ni servicios: el ejemplo de «Cómo funciona». */
export function facturaEjemplo() {
  const e = ESCENARIOS[1];
  const { tarifa } = filasEscenario(e).find((f) => f.pos && f.tarifa.tipo === "fijo" && !f.tarifa.servicio_mes && !f.tarifa.cuota_fija_mes && !f.tarifa.info?.incluye_bono_social)!;
  const desde = sumarDias(ultimoPvpc, -29);
  // 250 kWh justos, para que la cuenta se pueda repetir a mano.
  const lecturas = generarLecturas({ desde, hasta: ultimoPvpc, anualKwh: e.anual, tipo: "estandar", festivos: fest });
  const k = 250 / lecturas.reduce((s, l) => s + l.kwh, 0);
  const factura = calcularFactura(lecturas.map((l) => ({ ...l, kwh: l.kwh * k })), tarifa, { p1: e.p1, p2: e.p2 }, { regulados, festivos: fest, pvpc });
  return { tarifa, factura, kw: e.p1, nombre: `${marca(tarifa.comercializadora)} · ${nombrePlan(tarifa.nombre)}` };
}

export const PERIODO_PRECIOS = { desde, hasta: ultimoPvpc };

// ---------- Direcciones ----------
// Las funciones viven en ranking.ts (también las usa el navegador); aquí se comprueba que no se repite ninguna.
export { slug, slugMarca, slugTarifa, urlTarifa, urlMarca } from "./ranking";
{
  const vistos = new Map<string, string>();
  for (const t of tarifas) {
    if (t.tipo === "pvpc") continue;
    const s = slugTarifa(t);
    if (vistos.has(s)) throw new Error(`Dos tarifas con la misma dirección /tarifas/${s}/: ${vistos.get(s)} y ${t.id}`);
    vistos.set(s, t.id);
  }
}

/** Comercializadoras del catálogo (sin la PVPC), con sus tarifas. */
export function marcas(): { marca: string; slug: string; razon: string; tarifas: Tarifa[] }[] {
  const mapa = new Map<string, Tarifa[]>();
  for (const t of tarifas) {
    if (t.tipo === "pvpc") continue;
    const m = marca(t.comercializadora);
    mapa.set(m, [...(mapa.get(m) ?? []), t]);
  }
  return [...mapa.entries()]
    .map(([m, ts]) => ({ marca: m, slug: slugMarca(m), razon: ts[0].comercializadora, tarifas: ts }))
    .sort((a, b) => a.marca.localeCompare(b.marca, "es"));
}

/** Fila de una tarifa en un escenario. */
export const filaDe = (t: Tarifa, e: Escenario) => filasEscenario(e).find((f) => f.tarifa.id === t.id)!;

/** ¿Puede contratarla un hogar normal y tiene el precio completo y comprobado? */
export const paraHogar = (f: Fila, e: Escenario) => !f.incompleta && !(f.porRevisar && f.tarifa.tipo !== "pvpc") && contratable(f.tarifa, e);
/** ¿Puede contratarla un negocio o una comunidad de vecinos? Fuera las que la compañía declara «solo para domésticos». */
export function paraNegocio(f: Fila, e: Escenario, comunidad = false): boolean {
  const limite = f.tarifa.info?.limitaciones ?? "", uso = usoDe(f.tarifa), i = f.tarifa.info ?? {};
  if (f.incompleta || f.porRevisar || f.tarifa.tipo === "pvpc" || uso === "requisitos" || uso === "solar" || uso === "coche") return false;
  if (/s[oó]lo para consumidores dom[eé]sticos|y consumidores dom[eé]sticos$/i.test(limite) || (comunidad && /comercios o negocios/i.test(limite)) || /\bhogar\b/i.test(f.tarifa.nombre)) return false;
  return !i.solo_en && !(i.potencia_min_kw && Math.max(e.p1, e.p2) < i.potencia_min_kw) && !(i.potencia_max_kw && Math.max(e.p1, e.p2) > i.potencia_max_kw) && !(i.consumo_max_kwh && e.anual > i.consumo_max_kwh) && !(i.consumo_min_kwh && e.anual < i.consumo_min_kwh);
}
/** La más barata que puede contratar un hogar (la referencia del ranking). */
export const referencia = (e: Escenario) => filasEscenario(e).find((f) => paraHogar(f, e))!;
const totalHogar = (e: Escenario) => filasEscenario(e).filter((f) => f.pos).length;
/** «puesto 5 de 84», o por qué no está en el ranking de los hogares. */
export function puestoTexto(f: Fila, e: Escenario): string {
  if (f.pos) return `puesto ${f.pos} de ${totalHogar(e)}`;
  const uso = usoDe(f.tarifa);
  return `fuera del ranking para hogares (${f.tarifa.info?.solo_en ? `solo en ${zonasTexto(f.tarifa.info.solo_en)}` : uso === "hogar" ? "no admite este consumo o potencia" : USO_TEXTO[uso].toLowerCase()})`;
}
/** La tarifa más barata de una compañía para ese hogar (si solo tiene ofertas para otros, la más barata de ellas). */
export function mejorDe(ts: Tarifa[], e: Escenario): Fila {
  const filas = ts.map((t) => filaDe(t, e)).sort((a, b) => a.anual - b.anual);
  return filas.find((f) => paraHogar(f, e)) ?? filas[0];
}
export const filaPvpc = (e: Escenario) => filasEscenario(e).find((f) => f.tarifa.tipo === "pvpc");

/** Otros nombres con los que se conoce a una comercializadora (marca comercial o grupo). */
export const ALIAS: Record<string, string> = {
  Gesternova: "Contigo Energía",
  niba: "marca de Iberdrola",
  "Guissona (bonÀrea)": "bonÀrea Energia",
};

export const tipoTexto = (t: Tarifa) => (t.tipo === "pvpc" ? "regulada (PVPC)" : t.tipo === "indexada" ? "indexada al mercado" : t.tipo === "fijo" ? "de precio único" : "de tres periodos");
export const dominioWeb = (t: Tarifa) => (t.url_contratar || t.url_fuente || "").replace(/^https?:\/\/(www\.)?/, "").split("/")[0];

// Cálculos del informe mensual de tarifas (/informes/) y de los datos abiertos (/datos/).
// Funciones puras: reciben la foto del catálogo (data/catalogos/AAAA-MM.json) y los precios, y no dependen del
// día del build. Así el informe de un mes da siempre las mismas cifras.

import { compararTarifas, generarLecturas, type Regulados, type Tarifa } from "@lst/tarifa";
import { aFilas, type Fila } from "./ranking";
import { sumarDias } from "./formato";

export interface Foto {
  /** Día en que se tomó (YYYY-MM-DD) */
  fecha: string;
  tarifas: Tarifa[];
}
export interface EscenarioInforme {
  id: string;
  nombre: string;
  anual: number;
  p1: number;
  p2: number;
}
export interface DatosPrecio {
  dias: { fecha: string; precios: (number | null)[]; spot?: (number | null)[] | null }[];
  regulados: Regulados;
  festivos: Set<string>;
  ajustes: Record<string, number>;
}

/** A quién va dirigida una oferta, según lo que declara la comercializadora en la CNMC y su nombre. */
export type Uso = "hogar" | "negocio" | "requisitos" | "solar" | "coche";
export const USO_TEXTO: Record<Uso, string> = {
  hogar: "Cualquier hogar",
  negocio: "Solo negocios",
  requisitos: "Con requisitos o plazas limitadas",
  solar: "Con placas solares",
  coche: "Con coche eléctrico",
};
export function usoDe(t: Tarifa): Uso {
  const limite = t.info?.limitaciones ?? "";
  if (/no dom[eé]sticos|solo para comercios/i.test(limite) || /\b(pyme|empresas?)\b/i.test(t.nombre)) return "negocio";
  if (/ciertos requisitos/i.test(limite)) return "requisitos";
  if (/\bsolar\b/i.test(t.nombre)) return "solar";
  if (/veh[ií]culo el[eé]ctrico|recarga/i.test(t.nombre)) return "coche";
  return "hogar";
}

/** ¿Puede contratarla un hogar normal con ese consumo y potencia, y sabemos su precio completo? */
export function comparable(f: Fila, e: EscenarioInforme): boolean {
  const t = f.tarifa;
  if (t.tipo === "pvpc") return true;
  const i = t.info ?? {};
  return (
    usoDe(t) === "hogar" && !f.incompleta && !f.porRevisar &&
    !(i.consumo_min_kwh && e.anual < i.consumo_min_kwh) &&
    !(i.consumo_max_kwh && e.anual > i.consumo_max_kwh) &&
    !(i.potencia_max_kw && Math.max(e.p1, e.p2) > i.potencia_max_kw)
  );
}

/** Todas las tarifas de la foto con el coste de un año (los 365 días que acaban en `hasta`), de menor a mayor. */
export function calcular(foto: Foto, e: EscenarioInforme, d: DatosPrecio, hasta = foto.fecha): Fila[] {
  const desde = sumarDias(hasta, -364);
  const dias = d.dias.filter((x) => x.fecha >= desde && x.fecha <= hasta);
  if (dias.length !== 365) throw new Error(`Informe a ${hasta}: hay precios de ${dias.length} días y hacen falta 365`);
  const lecturas = generarLecturas({ desde, hasta, anualKwh: e.anual, tipo: "estandar", festivos: d.festivos });
  const ctx = {
    regulados: d.regulados,
    festivos: d.festivos,
    pvpc: Object.fromEntries(dias.map((x) => [x.fecha, x.precios as number[]])),
    mercado: { spot: Object.fromEntries(dias.filter((x) => x.spot).map((x) => [x.fecha, x.spot!])), ajustes: d.ajustes },
  };
  // Las comprobaciones de «por revisar» se hacen respecto al día de la foto, no al de hoy.
  return aFilas(compararTarifas(lecturas, foto.tarifas, { p1: e.p1, p2: e.p2 }, ctx, foto.fecha), null).sort((a, b) => a.anual - b.anual);
}

export const mediana = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface Resumen {
  escenario: EscenarioInforme;
  /** Ofertas para cualquier hogar, sin contar la PVPC */
  ofertas: number;
  pvpc: number;
  masBarata: Fila;
  mediana: number;
  /** Ofertas que salen más baratas que la PVPC */
  ganan: Fila[];
  filas: Fila[];
}
export function resumir(filas: Fila[], e: EscenarioInforme): Resumen {
  const validas = filas.filter((f) => comparable(f, e));
  const pvpc = validas.find((f) => f.tarifa.tipo === "pvpc");
  const libres = validas.filter((f) => f.tarifa.tipo !== "pvpc");
  if (!pvpc || !libres.length) throw new Error("Informe: falta la PVPC o no hay ofertas comparables");
  return {
    escenario: e,
    ofertas: libres.length,
    pvpc: pvpc.anual,
    masBarata: libres[0],
    mediana: mediana(libres.map((f) => f.anual)),
    ganan: libres.filter((f) => f.anual < pvpc.anual),
    filas: validas,
  };
}

export interface Cambio {
  fila: Fila;
  antes: number;
  ahora: number;
  /** Fracción: 0,1 = un 10 % más cara */
  pct: number;
}
export interface Cambios {
  todos: Cambio[];
  suben: Cambio[];
  bajan: Cambio[];
  iguales: Cambio[];
  mediana: number;
}
/** Menos de un 1 % se cuenta como «sin cambios» (redondeos). */
export const UMBRAL_CAMBIO = 0.01;

/**
 * Qué ofertas han cambiado de precio entre dos fotos. Las dos se calculan con el mismo consumo y los mismos días,
 * así la diferencia se debe solo al precio de la oferta. Se comparan las que siguen siendo la misma (mismo
 * identificador y nombre). Las indexadas no entran: su precio lo mueve el mercado, no la compañía.
 */
export function compararFotos(antes: Foto, ahora: Foto, e: EscenarioInforme, d: DatosPrecio): Cambios {
  const previas = new Map(calcular(antes, e, d, ahora.fecha).filter((f) => comparable(f, e)).map((f) => [f.tarifa.id, f]));
  const todos: Cambio[] = [];
  for (const fila of calcular(ahora, e, d)) {
    const p = previas.get(fila.tarifa.id);
    if (!p || !comparable(fila, e) || !["fijo", "periodos"].includes(fila.tarifa.tipo)) continue;
    if (p.tarifa.nombre.trim().toLowerCase() !== fila.tarifa.nombre.trim().toLowerCase()) continue;
    todos.push({ fila, antes: p.anual, ahora: fila.anual, pct: fila.anual / p.anual - 1 });
  }
  todos.sort((a, b) => b.pct - a.pct);
  return {
    todos,
    suben: todos.filter((c) => c.pct > UMBRAL_CAMBIO),
    bajan: todos.filter((c) => c.pct < -UMBRAL_CAMBIO).reverse(),
    iguales: todos.filter((c) => Math.abs(c.pct) <= UMBRAL_CAMBIO),
    mediana: todos.length ? mediana(todos.map((c) => c.pct)) : 0,
  };
}

/** CSV para hoja de cálculo en español: separador «;», coma decimal y marca UTF-8 para que Excel lea las tildes. */
export function aCsv(filas: Record<string, string | number | null>[]): string {
  const celda = (v: string | number | null) => {
    if (v === null) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    // Un texto que empieza por = + - @ Excel lo ejecutaría como fórmula.
    const s = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = Object.keys(filas[0] ?? {});
  return "\uFEFF" + [cab.join(";"), ...filas.map((f) => cab.map((c) => celda(f[c])).join(";"))].join("\r\n") + "\r\n";
}

// Acceso a /data en tiempo de build (solo servidor).

import tarifasJson from "../../../../data/tarifas.json";
import tarifasManualesJson from "../../../../data/tarifas-manuales.json";
import cerradasJson from "../../../../data/tarifas-cerradas.json";
import bateriasJson from "../../../../data/baterias-virtuales.json";
import reguladosJson from "../../../../data/regulados.json";
import festivosJson from "../../../../data/festivos.json";
import aparatosJson from "../../../../data/aparatos.json";
import aparatosGuiaJson from "../../../../data/aparatos-guia.json";
import provinciasJson from "../../../../data/provincias.json";
import ajustesJson from "../../../../data/mercado-ajustes.json";
import type { Regulados, Tarifa } from "@lst/tarifa";
import { slugTarifa } from "./ranking";

export interface DiaPrecios {
  fecha: string;
  fuente: string;
  fuente_url: string;
  descargado: string;
  /** €/kWh por hora de reloj; null en la hora que no existe el día del cambio de marzo */
  precios: (number | null)[];
  /** Mercado diario OMIE, €/kWh por hora de reloj (para las tarifas indexadas) */
  spot?: (number | null)[] | null;
}

export interface Aparato {
  slug: string;
  nombre: string;
  grupo: string;
  tipo: "potencia" | "ciclo" | "continuo";
  potencia_w?: number;
  horas_dia?: number;
  dias_mes?: number;
  kwh_ciclo?: number;
  ciclos_semana?: number;
  kwh_anual?: number;
  rango: [number, number];
  ventana_h: number;
  desplazable: boolean;
  nota: string;
  truco: string;
  fuente: { nombre: string; url: string };
}

/** Catálogo completo: PVPC + tarifas importadas de la CNMC + las de las webs que no estén ya en la CNMC. */
const deCnmc = tarifasJson.tarifas as Tarifa[];
const enCnmc = new Set(deCnmc.map(slugTarifa));
export const tarifas = [...deCnmc, ...(tarifasManualesJson.tarifas as Tarifa[]).filter((t) => !enCnmc.has(slugTarifa(t)))].map(conBateria);

/** Ya no se venden: solo para elegirlas como tarifa actual en el comparador. */
export const tarifasCerradas = cerradasJson.tarifas as Tarifa[];

/** Añade la batería virtual de la compañía y lo que paga por los excedentes (la CNMC no siempre lo trae). */
function conBateria(t: Tarifa): Tarifa {
  const b = bateriasJson.baterias.find((x) => new RegExp(x.comercializadora, "i").test(t.comercializadora) && new RegExp(x.tarifas, "i").test(t.nombre));
  if (!b || t.tipo === "pvpc") return t;
  return {
    ...t,
    excedente_eur_kwh: b.excedente_eur_kwh as number | "mercado",
    bateria_virtual: { caduca_meses: b.caduca_meses, url: b.url, fecha: b.fecha },
    // La cuota obligatoria de la batería es el servicio al que la CNMC no le pone precio.
    ...(b.servicio_mes ? { servicio_mes: b.servicio_mes, info: { ...t.info, servicio_sin_precio: false } } : {}),
  };
}

export const catalogoActualizado = tarifasJson.actualizado as string;
export const regulados = reguladosJson as unknown as Regulados;
export const festivos = festivosJson.fechas;
export const aparatos = aparatosJson.aparatos as Aparato[];

/** Texto propio de la página de cada aparato (data/aparatos-guia.json). */
export interface GuiaAparato {
  intro: string;
  factores: string[];
  trucos: string[];
  preguntas: { p: string; r: string }[];
}
const guiasAparato = aparatosGuiaJson.aparatos as Record<string, GuiaAparato>;
export function guiaAparato(a: Aparato): GuiaAparato {
  const g = guiasAparato[a.slug];
  if (!g) throw new Error(`Falta el texto de ${a.slug} en data/aparatos-guia.json`);
  return g;
}
/** Coste de ajustes mensual (€/kWh) = precio final de la demanda − mercado diario (REData). */
export const ajustesMercado: Record<string, number> = Object.fromEntries(
  Object.entries(ajustesJson.meses as Record<string, { ajuste_eur_kwh: number }>).map(([m, v]) => [m, v.ajuste_eur_kwh]),
);
export const provincias = provinciasJson.provincias as Record<string, { nombre: string; lat: number; lon: number }>;

const ficheros = import.meta.glob<DiaPrecios>("../../../../data/precios/*.json", { eager: true, import: "default" });

/** Todos los días con precios publicados, ordenados por fecha. */
export const dias: DiaPrecios[] = Object.values(ficheros).sort((a, b) => a.fecha.localeCompare(b.fecha));
const porFecha = new Map(dias.map((d) => [d.fecha, d]));

export function preciosDe(fecha: string): DiaPrecios | null {
  return porFecha.get(fecha) ?? null;
}

/** Precios sin huecos (para cálculos): la hora inexistente de marzo se descarta. */
export function soloNumeros(d: DiaPrecios): number[] {
  return d.precios.filter((p): p is number => p !== null);
}

const FEMENINOS = new Set(["bomba-de-calor", "estufa-infrarrojos", "lavadora", "secadora", "placa-induccion", "vitroceramica", "freidora-de-aire", "nevera", "consola", "plancha", "bombilla-led", "bombilla-halogena", "cafetera", "tostadora", "plancha-pelo", "aspiradora", "campana-extractora", "depuradora-piscina", "manta-electrica", "olla-lenta", "bicicleta-electrica"]);
/** "un" o "una" según el aparato. */
export const articulo = (a: Aparato) => (FEMENINOS.has(a.slug) ? "una" : "un");

/** Consumo mensual de un aparato con sus valores típicos (kWh). */
export function kwhMesAparato(a: Aparato): number {
  if (a.tipo === "potencia") return ((a.potencia_w ?? 0) / 1000) * (a.horas_dia ?? 0) * (a.dias_mes ?? 30);
  if (a.tipo === "ciclo") return (a.kwh_ciclo ?? 0) * (a.ciclos_semana ?? 0) * (52 / 12);
  return (a.kwh_anual ?? 0) / 12;
}
/** kWh de un uso típico (un ciclo, un día de uso, o un día para los continuos). */
export function kwhUsoAparato(a: Aparato): number {
  if (a.tipo === "potencia") return ((a.potencia_w ?? 0) / 1000) * (a.horas_dia ?? 0);
  if (a.tipo === "ciclo") return a.kwh_ciclo ?? 0;
  return (a.kwh_anual ?? 0) / 365;
}

/** Factor para pasar de €/kWh sin impuestos a lo que pagas: IEE + IVA vigentes. */
export function factorImpuestos(fecha: string): number {
  const iva = regulados.iva.find((v) => v.vigente_desde <= fecha && (!v.vigente_hasta || fecha <= v.vigente_hasta))?.valor ?? 0.21;
  const iee = regulados.iee[regulados.iee.length - 1].valor;
  return (1 + iee) * (1 + iva);
}

// Informes mensuales: junta las fotos del catálogo (data/catalogos/) con los precios. Solo en el build.
import { dias, regulados, festivos, ajustesMercado, tarifas } from "./datos";
import { ESCENARIOS } from "./catalogo";
import { marca, nombrePlan, urlTarifa, type Fila } from "./ranking";
import { nombreMes } from "./formato";
import { aCsv, calcular, comparable, compararFotos, resumir, usoDe, USO_TEXTO, type Cambios, type DatosPrecio, type Foto, type Resumen } from "./informe-calculo";
import { SITIO } from "../config";

const ficheros = import.meta.glob<Foto>("../../../../data/catalogos/*.json", { eager: true, import: "default" });
const fotos = Object.values(ficheros).sort((a, b) => a.fecha.localeCompare(b.fecha));
const datos: DatosPrecio = { dias, regulados, festivos: new Set(festivos), ajustes: ajustesMercado };

export const LICENCIA = { nombre: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/deed.es" };

export interface Informe {
  /** "2026-12" */
  mes: string;
  /** "diciembre de 2026" */
  mesTexto: string;
  slug: string;
  ruta: string;
  foto: Foto;
  /** Un resumen por cada hogar tipo (piso pequeño, medio, casa grande) */
  resumenes: Resumen[];
  medio: Resumen;
  /** Respecto al informe anterior (null en el primero) */
  cambios: Cambios | null;
  anterior: { mesTexto: string; ruta: string; fecha: string } | null;
  csv: string;
  json: string;
}

const slugMes = (mes: string) => `tarifas-luz-${nombreMes(mes).replace(" de ", "-")}`;

/** Del más reciente al más antiguo. */
export const informes: Informe[] = fotos
  .map((foto, i): Informe => {
    const mes = foto.fecha.slice(0, 7);
    const previa = fotos[i - 1];
    const resumenes = ESCENARIOS.map((e) => resumir(calcular(foto, e, datos), e));
    return {
      mes,
      mesTexto: nombreMes(mes),
      slug: slugMes(mes),
      ruta: `/informes/${slugMes(mes)}/`,
      foto,
      resumenes,
      medio: resumenes[1],
      cambios: previa ? compararFotos(previa, foto, ESCENARIOS[1], datos) : null,
      anterior: previa ? { mesTexto: nombreMes(previa.fecha.slice(0, 7)), ruta: `/informes/${slugMes(previa.fecha.slice(0, 7))}/`, fecha: previa.fecha } : null,
      csv: `/datos/abiertos/tarifas-luz-${mes}.csv`,
      json: `/datos/abiertos/tarifas-luz-${mes}.json`,
    };
  })
  .reverse();

const vigentes = new Set(tarifas.map((t) => t.id));
/** Ficha de la tarifa, si sigue en el catálogo (las retiradas ya no tienen página). */
export const fichaDe = (f: Fila) => (vigentes.has(f.tarifa.id) ? urlTarifa(tarifas.find((t) => t.id === f.tarifa.id)!) : null);
export const nombreFila = (f: Fila) => `${marca(f.tarifa.comercializadora)} · ${nombrePlan(f.tarifa.nombre)}`;

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Una fila por tarifa: es lo que se descarga. */
export function filasDescarga(i: Informe) {
  const porEscenario = ESCENARIOS.map((e) => new Map(calcular(i.foto, e, datos).map((f) => [f.tarifa.id, f])));
  return [...porEscenario[1].values()].map((f) => {
    const t = f.tarifa;
    return {
      fecha: i.foto.fecha,
      id: t.id,
      comercializadora: marca(t.comercializadora),
      tarifa: nombrePlan(t.nombre),
      tipo: t.tipo === "fijo" ? "precio único" : t.tipo === "periodos" ? "tres periodos" : t.tipo === "indexada" ? "indexada" : "regulada (PVPC)",
      dirigida_a: t.tipo === "pvpc" ? USO_TEXTO.hogar : USO_TEXTO[usoDe(t)],
      potencia_p1_eur_kw_dia: t.potencia?.p1 ?? null,
      potencia_p2_eur_kw_dia: t.potencia?.p2 ?? null,
      energia_punta_eur_kwh: t.energia?.p1 ?? null,
      energia_llano_eur_kwh: t.energia?.p2 ?? null,
      energia_valle_eur_kwh: t.energia?.p3 ?? null,
      servicio_obligatorio_eur_mes: t.servicio_mes ?? 0,
      permanencia: t.permanencia_meses ? "sí" : "no",
      coste_anual_1500_kwh_eur: r2(porEscenario[0].get(t.id)!.anual),
      coste_anual_3000_kwh_eur: r2(f.anual),
      coste_anual_5000_kwh_eur: r2(porEscenario[2].get(t.id)!.anual),
      entra_en_el_informe: comparable(f, ESCENARIOS[1]) ? "sí" : "no",
      fuente: t.url_fuente,
      comprobada: t.fecha_comprobacion,
    };
  });
}

/** Una fila por mes, para seguir la evolución. */
export function filasResumen() {
  return [...informes].reverse().map((i) => ({
    mes: i.mes,
    fecha_foto: i.foto.fecha,
    ofertas_para_cualquier_hogar: i.medio.ofertas,
    pvpc_eur_anio: r2(i.medio.pvpc),
    mediana_ofertas_eur_anio: r2(i.medio.mediana),
    mas_barata_eur_anio: r2(i.medio.masBarata.anual),
    mas_barata: nombreFila(i.medio.masBarata),
    ofertas_mas_baratas_que_pvpc: i.medio.ganan.length,
    ofertas_comparadas_con_el_informe_anterior: i.cambios?.todos.length ?? null,
    ofertas_que_suben: i.cambios?.suben.length ?? null,
    ofertas_que_bajan: i.cambios?.bajan.length ?? null,
    cambio_mediano_pct: i.cambios ? r2(i.cambios.mediana * 100) : null,
  }));
}

/** Fichero de descarga en CSV o JSON, con la licencia y la cita dentro del JSON. */
export function respuestaDatos(filas: Record<string, string | number | null>[], formato: string, pagina: string): Response {
  if (formato === "csv") return new Response(aCsv(filas), { headers: { "Content-Type": "text/csv; charset=utf-8" } });
  const cuerpo = { fuente: `${SITIO.nombre} (${SITIO.url}${pagina})`, licencia: LICENCIA.url, supuestos: `${SITIO.url}/datos/`, datos: filas };
  return new Response(JSON.stringify(cuerpo, null, 1), { headers: { "Content-Type": "application/json; charset=utf-8" } });
}

/** Dataset de schema.org con sus descargas. */
export function esquemaDatos(o: { nombre: string; descripcion: string; ruta: string; cobertura: string; modificado: string; csv: string; json: string }) {
  const abs = (r: string) => new URL(r, SITIO.url).href;
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: o.nombre,
    description: o.descripcion,
    url: abs(o.ruta),
    temporalCoverage: o.cobertura,
    dateModified: o.modificado,
    inLanguage: "es-ES",
    spatialCoverage: "España",
    creator: { "@type": "Organization", name: SITIO.nombre, url: SITIO.url },
    isBasedOn: "https://comparador.cnmc.gob.es/",
    license: LICENCIA.url,
    isAccessibleForFree: true,
    distribution: [
      { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: abs(o.csv) },
      { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: abs(o.json) },
    ],
  };
}

// Datos del bot de Telegram de gasolineras (apps/worker-global/src/bot.js), calculados en el build.
// El Worker tiene pocos milisegundos de CPU por mensaje: en vez de una lista de 11.000 gasolineras, va troceada
// en teselas de medio grado (≈ 55 × 40 km) y con índices pequeños para buscar provincias, municipios y códigos postales.
import { ESTACIONES, FECHA, HORA, PROVINCIAS, MUNICIPIOS, stats, masBaratas, nombreEstacion, urlEstacion, tieneFicha, urlProvincia, urlMunicipio, municipioDe, type Estacion } from "./gasolineras";

export const TESELA = 0.5;
export const tesela = (lat: number, lon: number) => `${Math.floor(lat / TESELA)}_${Math.floor(lon / TESELA)}`;
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** [nombre, municipio, dirección, lat, lon, gasolina 95, diésel, ruta de la ficha] */
export type EstacionBot = [string, string, string, number, number, number | null, number | null, string];
const compacta = (e: Estacion): EstacionBot => [nombreEstacion(e.rotulo), e.mun, e.dir, e.lat!, e.lon!, e.p.g95 ?? null, e.p.diesel ?? null, urlEstacion(e)];

const conSitio = ESTACIONES.filter(tieneFicha);

export function teselas(): Map<string, EstacionBot[]> {
  const t = new Map<string, EstacionBot[]>();
  for (const e of conSitio) {
    const k = tesela(e.lat!, e.lon!);
    t.set(k, [...(t.get(k) ?? []), compacta(e)]);
  }
  return t;
}

const top = (es: Estacion[], k: "g95" | "diesel", n: number) => masBaratas(es.filter(tieneFicha), k, n).map(compacta);
const media = (es: Estacion[], k: "g95" | "diesel") => {
  const s = stats(es, k);
  return s ? { media: Math.round(s.media * 1000) / 1000, min: s.min, n: s.n } : null;
};

export function indice() {
  return {
    fecha: FECHA,
    hora: HORA,
    nacional: { g95: media(ESTACIONES, "g95"), diesel: media(ESTACIONES, "diesel") },
    provincias: PROVINCIAS.map((p) => ({ n: p.nombre, k: norm(p.nombre), url: urlProvincia(p), g95: media(p.estaciones, "g95"), diesel: media(p.estaciones, "diesel"), top95: top(p.estaciones, "g95", 3), topDiesel: top(p.estaciones, "diesel", 3) })),
  };
}

/** Municipios por la primera letra (normalizada) de su nombre: [clave, nombre, provincia, ruta, lat, lon]. */
export function municipiosPorLetra(): Map<string, [string, string, string, string, number, number][]> {
  const m = new Map<string, [string, string, string, string, number, number][]>();
  for (const x of MUNICIPIOS) {
    const c = x.estaciones.filter((e) => e.lat && e.lon);
    if (!c.length) continue;
    const k = norm(x.nombre);
    const letra = /^[a-z]/.test(k) ? k[0] : "otros";
    const lat = c.reduce((a, e) => a + e.lat!, 0) / c.length, lon = c.reduce((a, e) => a + e.lon!, 0) / c.length;
    m.set(letra, [...(m.get(letra) ?? []), [k, x.nombre, x.prov.nombre, urlMunicipio(x), Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4]]);
  }
  return m;
}

/** Código postal → centro de sus gasolineras y municipio (para «28045» en el bot). */
export function codigosPostales(): Record<string, [number, number, string]> {
  const g = new Map<string, Estacion[]>();
  for (const e of conSitio) if (/^\d{5}$/.test(e.cp)) g.set(e.cp, [...(g.get(e.cp) ?? []), e]);
  return Object.fromEntries([...g].map(([cp, es]) => [cp, [Math.round((es.reduce((a, e) => a + e.lat!, 0) / es.length) * 1e4) / 1e4, Math.round((es.reduce((a, e) => a + e.lon!, 0) / es.length) * 1e4) / 1e4, municipioDe(es[0])?.nombre ?? es[0].mun]]));
}

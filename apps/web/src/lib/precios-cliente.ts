// Carga de precios PVPC en el navegador.
// Un día: Worker (/api/precios, producción) → fichero mensual estático del build → REData directo.
// Un rango: el último año en un solo fichero (/datos/horas.json) → ficheros mensuales a la vez → REData.
// Solo se devuelve un día si está completo; si no, null ("aún no publicado").

export type Precios = (number | null)[];

const cacheMes = new Map<string, Promise<Record<string, Precios> | null>>();

function mesEstatico(mes: string) {
  if (!cacheMes.has(mes)) {
    cacheMes.set(
      mes,
      fetch(`/datos/pvpc/${mes}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return cacheMes.get(mes)!;
}

// ---------- Último año en un solo fichero ----------

interface Horas {
  desde: string;
  /** PVPC y mercado diario por día seguido desde `desde`, en cienmilésimas de €/kWh (enteros: pesa la mitad) */
  pvpc: ((number | null)[] | null)[];
  spot: ((number | null)[] | null)[];
  ajustes: Record<string, number>;
}
let horas: Promise<Horas | null> | undefined;
/** Precios hora a hora del último año. Se puede llamar antes de necesitarlos, para tenerlos ya en caché. */
export const cargarHoras = () =>
  (horas ??= fetch("/datos/horas.json")
    .then((r) => (r.ok ? (r.json() as Promise<Horas>) : null))
    .catch(() => null));

function delUltimoAnio(h: Horas | null, serie: "pvpc" | "spot", desde: string, hasta: string): Record<string, Precios> {
  const out: Record<string, Precios> = {};
  h?.[serie].forEach((dia, i) => {
    const f = sumar(h.desde, i);
    if (dia && f >= desde && f <= hasta) out[f] = dia.map((x) => (x === null ? null : x / 1e5));
  });
  return out;
}

/** Fechas del rango que no están en `hay`. */
function huecos(hay: Record<string, unknown>, desde: string, hasta: string): string[] {
  const faltan: string[] = [];
  for (let f = desde; f <= hasta; f = sumar(f, 1)) if (!hay[f]) faltan.push(f);
  return faltan;
}

/** Rellena los días que falten con REData, en bloques de 20 días. Sin conexión, el motor usa la media y lo avisa. */
async function rellenar(out: Record<string, Precios>, desde: string, hasta: string, pedir: (a: string, b: string) => Promise<Record<string, Precios>>) {
  const faltan = huecos(out, desde, hasta);
  const bloques: Promise<unknown>[] = [];
  for (let i = 0; i < faltan.length; ) {
    const a = faltan[i];
    let b = a;
    while (i < faltan.length && faltan[i] <= sumar(a, 19)) b = faltan[i++];
    bloques.push(pedir(a, b).then((r) => Object.assign(out, r)).catch(() => {}));
  }
  await Promise.all(bloques);
}

async function deWorker(fecha: string): Promise<Precios | null> {
  try {
    const r = await fetch(`/api/precios/${fecha}`);
    if (!r.ok || !r.headers.get("content-type")?.includes("json")) return null;
    const j = await r.json();
    return Array.isArray(j.precios) ? j.precios : null;
  } catch {
    return null;
  }
}

/** Agrupa valores de REData por fecha local y hora de reloj (€/MWh → €/kWh). */
function agrupar(valores: { value: number; datetime: string }[]): Record<string, Precios> {
  const acc: Record<string, { s: number; n: number }[]> = {};
  for (const v of valores) {
    const f = v.datetime.slice(0, 10);
    const h = Number(v.datetime.slice(11, 13));
    acc[f] ??= [];
    const x = acc[f][h];
    acc[f][h] = x ? { s: x.s + v.value, n: x.n + 1 } : { s: v.value, n: 1 };
  }
  const out: Record<string, Precios> = {};
  for (const [f, horas] of Object.entries(acc)) {
    const llenas = horas.filter(Boolean).length;
    if (llenas < 23) continue; // día incompleto: no publicado
    out[f] = Array.from({ length: 24 }, (_, h) => (horas[h] ? Math.round((horas[h].s / horas[h].n / 1000) * 1e5) / 1e5 : null));
  }
  return out;
}

/** Serie horaria de REData (cuartos de hora → media de la hora). */
async function serieRedata(desde: string, hasta: string, id: string, tipo: string): Promise<Record<string, Precios>> {
  const url = `https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real?start_date=${desde}T00:00&end_date=${hasta}T23:59&time_trunc=hour`;
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`REData ${r.status}`);
  const j = await r.json();
  const serie = j.included?.find((i: { id: string; type: string }) => i.id === id || i.type === tipo);
  return serie ? agrupar(serie.attributes.values) : {};
}
const deRedata = (desde: string, hasta: string) => serieRedata(desde, hasta, "1001", "PVPC");
/** OMIE (indicador 600). */
const spotRedata = (desde: string, hasta: string) => serieRedata(desde, hasta, "600", "Precio mercado spot");

export async function cargarDia(fecha: string): Promise<Precios | null> {
  const w = await deWorker(fecha);
  if (w) return w;
  const mes = await mesEstatico(fecha.slice(0, 7));
  if (mes?.[fecha]) return mes[fecha];
  try {
    return (await deRedata(fecha, fecha))[fecha] ?? null;
  } catch {
    return null;
  }
}

const sumar = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Precios de un rango de fechas para el comparador (€/kWh por hora de reloj). */
export async function cargarRango(desde: string, hasta: string): Promise<Record<string, number[]>> {
  const out = delUltimoAnio(await cargarHoras(), "pvpc", desde, hasta);
  const meses = [...new Set(huecos(out, desde, hasta).map((f) => f.slice(0, 7)))];
  for (const datos of await Promise.all(meses.map(mesEstatico))) {
    for (const [f, p] of Object.entries(datos ?? {})) if (f >= desde && f <= hasta) out[f] = p;
  }
  await rellenar(out, desde, hasta, deRedata);
  return out as Record<string, number[]>;
}

// ---------- Mercado mayorista (tarifas indexadas) ----------

export interface DatosMercado {
  /** OMIE €/kWh por hora de reloj */
  spot: Record<string, (number | null)[]>;
  /** Coste de ajustes mensual €/kWh */
  ajustes: Record<string, number>;
}

const cacheMercado = new Map<string, Promise<{ spot: Record<string, (number | null)[]>; ajuste: number | null } | null>>();
function mercadoMes(mes: string) {
  if (!cacheMercado.has(mes)) {
    cacheMercado.set(
      mes,
      fetch(`/datos/mercado/${mes}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return cacheMercado.get(mes)!;
}

/** OMIE horario y ajustes mensuales para un rango. Los meses sin ajustes publicados los calcula el motor con la media. */
export async function cargarMercado(desde: string, hasta: string): Promise<DatosMercado> {
  const h = await cargarHoras();
  const spot = delUltimoAnio(h, "spot", desde, hasta);
  const ajustes: DatosMercado["ajustes"] = {};
  for (const [m, v] of Object.entries(h?.ajustes ?? {})) if (m >= desde.slice(0, 7) && m <= hasta.slice(0, 7)) ajustes[m] = v;
  const meses = [...new Set(huecos(spot, desde, hasta).map((f) => f.slice(0, 7)))];
  const datos = await Promise.all(meses.map(mercadoMes));
  datos.forEach((d, i) => {
    if (!d) return;
    if (d.ajuste !== null) ajustes[meses[i]] = d.ajuste;
    for (const [f, s] of Object.entries(d.spot)) if (f >= desde && f <= hasta) spot[f] = s;
  });
  await rellenar(spot, desde, hasta, spotRedata);
  return { spot, ajustes };
}

// Aparatos de las tarjetas interactivas del precio y estadísticas del último año, calculado todo en el build.
import { aparatos, dias, kwhUsoAparato } from "./datos";
import { sumarDias } from "./formato";
import { cambio, mediaDia, type Uso } from "./planificador";

/** Los que se pueden mover de hora, en el orden en que la gente los busca. */
const MOVIBLES: [slug: string, nombre: string][] = [
  ["lavadora", "Lavadora"], ["lavavajillas", "Lavavajillas"], ["secadora", "Secadora"], ["horno", "Horno"], ["termo-electrico", "Termo"], ["cargador-coche-electrico", "Coche eléctrico"],
];
export const USOS: Uso[] = MOVIBLES.map(([slug, nombre]) => {
  const a = aparatos.find((x) => x.slug === slug)!;
  return { id: slug, nombre, kwh: kwhUsoAparato(a), horas: a.ventana_h };
});

const medias = dias.map((d) => ({ fecha: d.fecha, media: mediaDia(d.precios) }));

/** Puesto de un día entre los del último año: qué parte de los días fue más cara. */
export function termometro(fecha: string) {
  const anio = medias.filter((d) => d.fecha <= fecha && d.fecha > sumarDias(fecha, -365));
  const propio = anio.find((d) => d.fecha === fecha);
  if (!propio || anio.length < 300) return null;
  const orden = [...anio].sort((a, b) => a.media - b.media);
  const masCaros = anio.filter((d) => d.media > propio.media).length / (anio.length - 1);
  // Cuánto hace que no había un día tan barato (o tan caro).
  const previos = anio.filter((d) => d.fecha < fecha).reverse();
  const barato = masCaros >= 0.5;
  const n = previos.findIndex((d) => (barato ? d.media <= propio.media : d.media >= propio.media));
  return { media: propio.media, masCaros, barato, min: orden[0]!, max: orden.at(-1)!, anterior: n > 6 ? previos[n]! : null, dias: anio.length };
}

const SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const dow = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay();

/** Qué suele hacer la luz ese día de la semana frente al anterior, y cómo han ido los últimos 30 días. */
export function tendencia(fecha: string) {
  const porFecha = new Map(medias.map((d) => [d.fecha, d.media]));
  const cambios = medias
    .filter((d) => d.fecha < fecha && d.fecha > sumarDias(fecha, -365) && porFecha.has(sumarDias(d.fecha, -1)))
    .map((d) => ({ fecha: d.fecha, voto: cambio(porFecha.get(sumarDias(d.fecha, -1))!, d.media), pct: d.media / porFecha.get(sumarDias(d.fecha, -1))! - 1 }));
  const mismos = cambios.filter((c) => dow(c.fecha) === dow(fecha));
  const mes = cambios.filter((c) => c.fecha >= sumarDias(fecha, -30));
  if (mismos.length < 30 || mes.length < 20) return null;
  return {
    dia: SEMANA[dow(fecha)]!,
    veces: mismos.length,
    suben: mismos.filter((c) => c.voto === "sube").length,
    mesDias: mes.length,
    mesSuben: mes.filter((c) => c.voto === "sube").length,
    mayor: mes.reduce((a, b) => (Math.abs(b.pct) > Math.abs(a.pct) ? b : a)),
  };
}

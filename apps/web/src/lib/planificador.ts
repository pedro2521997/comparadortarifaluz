// Cuentas de las tarjetas interactivas de «hoy» (¿lo pongo ahora o espero?) y «mañana» (planificador y pronóstico).
// Sin datos del catálogo ni de Astro: las usan igual el build, el navegador y los tests.
import { hh } from "./formato";
import { niveles } from "./grafico";

type Precios = (number | null)[];

/** Un uso de un aparato: lo que gasta y las horas seguidas que ocupa. */
export interface Uso {
  id: string;
  nombre: string;
  kwh: number;
  horas: number;
}

/** Lo que cuesta un uso si empieza a esa hora, con impuestos (`factor`). null si no cabe o falta algún precio. */
export function costeDesde(precios: Precios, inicio: number, u: Pick<Uso, "kwh" | "horas">, factor: number): number | null {
  const tramo = precios.slice(inicio, inicio + u.horas);
  if (inicio < 0 || tramo.length < u.horas || tramo.some((p) => p == null)) return null;
  return ((tramo as number[]).reduce((a, b) => a + b, 0) / u.horas) * u.kwh * factor;
}

/** La hora de inicio más barata (o más cara) entre `desde` y el final de los precios. */
export function mejorInicio(precios: Precios, u: Pick<Uso, "kwh" | "horas">, factor: number, desde = 0, cara = false): { inicio: number; coste: number } | null {
  let mejor: { inicio: number; coste: number } | null = null;
  for (let h = desde; h + u.horas <= precios.length; h++) {
    const coste = costeDesde(precios, h, u, factor);
    if (coste !== null && (!mejor || (cara ? coste > mejor.coste : coste < mejor.coste))) mejor = { inicio: h, coste };
  }
  return mejor;
}

/** Ahorro a partir del cual merece la pena decirle a alguien que espere. */
export const AHORRO_MINIMO = 0.02;

/** ¿Ahora o esperar? `precios` puede llevar 24 horas (hoy) o 48 (hoy y mañana seguidos). */
export function decidir(precios: Precios, u: Uso, factor: number, ahora: number) {
  const ya = costeDesde(precios, ahora, u, factor);
  const mejor = mejorInicio(precios, u, factor, ahora);
  if (ya === null || !mejor) return null;
  const ahorro = ya - mejor.coste;
  return { ya, mejor, ahorro, esperar: mejor.inicio > ahora && ahorro >= AHORRO_MINIMO };
}

/** «a las 12:00» o «mañana a las 12:00», con las horas contadas desde las 0:00 de hoy. */
export const cuando = (h: number) => `${h >= 24 ? "mañana " : ""}a las ${hh(h)}`;

/** «2 h 10 min» */
export const duracion = (minutos: number) => {
  const h = Math.floor(minutos / 60), m = Math.round(minutos % 60);
  return [h ? `${h} h` : "", m || !h ? `${m} min` : ""].filter(Boolean).join(" ");
};

/** Tira de 24 horas de color, con la franja elegida marcada. Es un dibujo: el dato va siempre en texto al lado. */
export function tiraHoras(precios: Precios, o: { inicio?: number; horas?: number; ahora?: number } = {}): string {
  const n = niveles(precios);
  return precios
    .map((_, h) => {
      const dentro = o.inicio !== undefined && h >= o.inicio && h < o.inicio + (o.horas ?? 1);
      const clases = ["tira__h", n[h] ? `tira__h--${n[h]}` : "", dentro ? "tira__h--sel" : "", o.ahora !== undefined && h < o.ahora ? "tira__h--pasada" : ""];
      return `<i class="${clases.filter(Boolean).join(" ")}" data-h="${h}"></i>`;
    })
    .join("");
}

export type Voto = "sube" | "baja";
/** ¿Subió o bajó un día frente al anterior? */
export const cambio = (antes: number, despues: number): Voto => (despues >= antes ? "sube" : "baja");
export const mediaDia = (p: Precios) => {
  const v = p.filter((x): x is number => x !== null);
  return v.reduce((a, b) => a + b, 0) / v.length;
};

/** Marcador del pronóstico, guardado solo en el navegador. */
export interface Marcador {
  /** Votos sin resolver: fecha → lo que se dijo */
  pendientes: Record<string, Voto>;
  aciertos: number;
  total: number;
  racha: number;
}
export const MARCADOR_VACIO: Marcador = { pendientes: {}, aciertos: 0, total: 0, racha: 0 };
export function resolver(m: Marcador, fecha: string, real: Voto): Marcador {
  const voto = m.pendientes[fecha];
  if (!voto) return m;
  const { [fecha]: _, ...pendientes } = m.pendientes;
  const bien = voto === real;
  return { pendientes, aciertos: m.aciertos + +bien, total: m.total + 1, racha: bien ? m.racha + 1 : 0 };
}

/** Calendario (.ics) con un aviso diez minutos antes de cada uso. */
export function calendario(fecha: string, eventos: { inicio: number; horas: number; titulo: string; detalle: string }[], ahora = new Date()): string {
  const f = fecha.replace(/-/g, "");
  const hora = (h: number) => (h >= 24 ? "235900" : `${String(h).padStart(2, "0")}0000`);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ComparadorTarifaLuz//Horas baratas//ES", "CALSCALE:GREGORIAN",
    ...eventos.flatMap((e, n) => [
      "BEGIN:VEVENT",
      `UID:${f}-${e.inicio}-${e.horas}-${n}@comparadortarifaluz.es`,
      `DTSTAMP:${ahora.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      `DTSTART;TZID=Europe/Madrid:${f}T${hora(e.inicio)}`,
      `DTEND;TZID=Europe/Madrid:${f}T${hora(e.inicio + e.horas)}`,
      `SUMMARY:${e.titulo}`,
      `DESCRIPTION:${e.detalle}`,
      "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", `DESCRIPTION:${e.titulo}`, "END:VALARM",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");
}

// Título y descripción de la página de un día. Aparte de dia.ts porque también los usa el Worker, que no puede
// cargar los datos del build (apps/worker/src/precio-manana.ts).
import type { InfoDia } from "./dia";
import { ekwh, franja, hh } from "./formato";

/** El primer texto que cabe en `max` caracteres (el último si ninguno cabe, recortado). */
export function primeroQueQuepa(opciones: string[], max: number): string {
  return opciones.find((o) => o.length <= max) ?? opciones.at(-1)!.slice(0, max);
}

/** Título (≤ 60 caracteres): «por horas» es lo que más se busca junto a «precio de la luz hoy / mañana», y la fecha
 *  completa, lo que nos trajo las visitas. La hora más barata va en la descripción. */
export function tituloDia(i: Pick<InfoDia, "fechaM">, pagina: "hoy" | "mañana" | "ayer" | "archivo"): string {
  return pagina === "archivo" ? `Precio de la luz ${i.fechaM} por horas (PVPC)` : `Precio de la luz ${pagina} por horas, ${i.fechaM}`;
}

/** Meta descripción (≤ 160 caracteres). */
export function descripcionDia(i: Pick<InfoDia, "fechaM" | "r">, pagina: "hoy" | "mañana" | "ayer" | "archivo"): string {
  const cuando = pagina === "archivo" ? `del ${i.fechaM}` : `${pagina}, ${i.fechaM},`;
  const base = `Precio de la luz ${cuando} por horas: media ${ekwh(i.r.media)}, lo más barato ${franja(i.r.min.h, 1)} (${ekwh(i.r.min.p)}) y lo más caro a las ${hh(i.r.max.h)}.`;
  return primeroQueQuepa([`${base} Mejores horas para la lavadora.`, base, base.replace(" por horas", "")], 160);
}

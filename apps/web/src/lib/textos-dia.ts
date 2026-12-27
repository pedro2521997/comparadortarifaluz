// Título y descripción de la página de un día. Aparte de dia.ts porque también los usa el Worker, que no puede
// cargar los datos del build (apps/worker/src/precio-manana.ts).
import { ekwh, franja, hh } from "./formato";
import type { resumen } from "./grafico";

/** Lo que se usa de InfoDia (dia.ts), sin importarlo: arrastraría los datos del build a la comprobación del Worker. */
interface Dia {
  fechaM: string;
  r: ReturnType<typeof resumen>;
}

/** El primer texto que cabe en `max` caracteres (el último si ninguno cabe, recortado). */
export function primeroQueQuepa(opciones: string[], max: number): string {
  return opciones.find((o) => o.length <= max) ?? opciones.at(-1)!.slice(0, max);
}

/** Título (≤ 60 caracteres): «por horas» es lo que más se busca junto a «precio de la luz hoy / mañana», y la fecha
 *  completa, lo que nos trajo las visitas. La hora más barata va en la descripción. */
export function tituloDia(i: Pick<Dia, "fechaM">, pagina: "hoy" | "mañana" | "ayer" | "archivo"): string {
  return pagina === "archivo" ? `Precio de la luz ${i.fechaM} por horas (PVPC)` : `Precio de la luz ${pagina} por horas, ${i.fechaM}`;
}

/** Meta descripción (≤ 135 caracteres, lo que cabe en el móvil), con el dato por delante. */
export function descripcionDia(i: Dia, pagina: "hoy" | "mañana" | "ayer" | "archivo"): string {
  const cuando = pagina === "archivo" ? `del ${i.fechaM}` : `${pagina}, ${i.fechaM}`;
  const inicio = `Precio de la luz ${cuando}: media ${ekwh(i.r.media)}.`;
  return primeroQueQuepa([
    `${inicio} Más barata, ${franja(i.r.min.h, 1)} (${ekwh(i.r.min.p)}); más cara, a las ${hh(i.r.max.h)}.`,
    `${inicio} Más barata, a las ${hh(i.r.min.h)} (${ekwh(i.r.min.p)}); más cara, a las ${hh(i.r.max.h)}.`,
    `${inicio} Más barata, a las ${hh(i.r.min.h)}; más cara, a las ${hh(i.r.max.h)}.`,
  ], 135);
}

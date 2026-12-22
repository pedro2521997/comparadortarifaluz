// Pone el precio oficial de mañana en el HTML de /precio-luz-manana/ cuando el build todavía lleva la previsión.
// Red Eléctrica lo publica hacia las 20:15 y el build de la tarde llega entre media hora y varias horas después.
import { bloquePrecios, leadManana, PREVISION_FIN, PREVISION_INI } from "../../web/src/lib/bloque-precios";
import { fechaMedia } from "../../web/src/lib/formato";
import { resumen } from "../../web/src/lib/grafico";
import { descripcionDia, tituloDia } from "../../web/src/lib/textos-dia";

/** null si la página no lleva la previsión de esa fecha: entonces se sirve tal cual. */
export function ponerPrecioManana(html: string, fecha: string, precios: (number | null)[]): string | null {
  const a = html.indexOf(PREVISION_INI);
  const b = html.indexOf(PREVISION_FIN);
  if (a < 0 || b < a || !html.includes(`data-fecha="${fecha}"`)) return null;
  const i = { fechaM: fechaMedia(fecha), r: resumen(precios) };
  let s = html.slice(0, a) + bloquePrecios(fecha, precios) + html.slice(b + PREVISION_FIN.length);
  const titulo = s.match(/<title>([^<]+)<\/title>/)?.[1];
  const descripcion = s.match(/<meta name="description" content="([^"]+)"/)?.[1];
  // Con replaceAll cambian también og:title y og:description, que repiten el mismo texto.
  if (titulo) s = s.replaceAll(titulo, () => tituloDia(i, "mañana"));
  if (descripcion) s = s.replaceAll(descripcion, () => descripcionDia(i, "mañana"));
  return s
    .replace(/(<p class="lead" data-lead-prevision[^>]*>)[^<]*/, (_, p) => p + leadManana(precios))
    .replace(/(<div class="precio-dia"[^>]*?) data-prevision(?:="[^"]*")?/, "$1")
    .replace(/<div data-mientras(?=[\s>])/g, "<div data-mientras hidden");
}

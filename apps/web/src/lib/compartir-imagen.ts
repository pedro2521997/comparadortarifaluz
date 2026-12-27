// Imagen de cada página para redes sociales y Google Discover: 1200 × 675 (16:9), /compartir/….png.
// Las páginas de un día llevan el gráfico de ese día; las demás, su dibujo. Las pinta pages/compartir/[...imagen].png.ts.
import dibujosJson from "../../../../data/dibujos.json";
import { dias } from "./datos";
import { hoyMadrid, sumarDias } from "./formato";

export const ANCHO = 1200;
export const ALTO = 675;

const DIBUJOS = dibujosJson as Record<string, Record<string, string>>;
const alternativo = (de: string) => {
  const [tipo, nombre] = de.split("/");
  return DIBUJOS[tipo!]?.[nombre!];
};

/** Días con gráfico propio: los de la última semana, que son los que se comparten. */
export const diasConImagen = dias.filter((d) => d.fecha >= sumarDias(hoyMadrid(), -7));
const conGrafico = new Set(diasConImagen.map((d) => d.fecha));

/** Dibujo de una dirección: el suyo, el de su sección o el de la portada. */
export function dibujoDeRuta(ruta: string): string {
  const partes = ruta.split("/").filter(Boolean);
  const candidatos = [partes[0] === "guias" && partes[1] ? `guias/${partes[1]}` : "", `paginas/${partes.join("-")}`, `paginas/${partes[0]}`];
  return candidatos.find((c) => c && alternativo(c)) ?? "paginas/portada";
}

/** Imagen de una página. Con `dia`, el gráfico de sus precios (si aún no se han publicado, el dibujo de la página). */
export function imagenCompartir(ruta: string, dia?: string): { src: string; alt: string } {
  if (dia && conGrafico.has(dia)) return { src: `/compartir/dia/${dia}.png`, alt: "Gráfico con el precio de la luz de cada hora del día" };
  const de = dibujoDeRuta(ruta);
  return { src: `/compartir/${de}.png`, alt: alternativo(de)! };
}

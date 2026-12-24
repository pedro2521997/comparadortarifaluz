// Mapa TEMPORAL con los días antiguos que Google sigue teniendo indexados. Llevan noindex, pero Google no los ha vuelto
// a leer desde principios de noviembre: aquí se le pide que vuelva, vea el noindex y los quite. No va en robots.txt: se envía a mano en
// Search Console. Cuando el informe «Páginas» ya no los cuente como indexados, borrar este fichero
// y data/dias-por-retirar.json, y quitar el mapa en Search Console.
import type { APIRoute } from "astro";
import { SITIO } from "../config";
import { dias as retirar } from "../../../../data/dias-por-retirar.json";
import { dias } from "../lib/datos";
import { diaIndexable } from "../lib/dia";

/** Último cambio de estas páginas (cabecera, dibujos y accesibilidad), ya con el noindex. */
const CAMBIO = "2026-12-24";

export const GET: APIRoute = () => {
  const publicados = new Set(dias.map((d) => d.fecha));
  const mal = retirar.filter((f) => !publicados.has(f) || diaIndexable(f));
  if (mal.length) throw new Error(`sitemap-retirar: días sin página o sin noindex: ${mal.join(", ")}`);
  const urls = retirar.map((f) => `<url><loc>${SITIO.url}/precio-luz/${f}/</loc><lastmod>${CAMBIO}</lastmod></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>`, { headers: { "Content-Type": "application/xml" } });
};

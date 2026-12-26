// Mapa del sitio generado en el build con todas las páginas, con fecha de última modificación donde la sabemos.
import type { APIRoute } from "astro";
import { SITIO } from "../config";
import { dias, aparatos, catalogoActualizado } from "../lib/datos";
import { guias } from "../lib/guias";
import { HERRAMIENTAS } from "../lib/herramientas";
import { marcas, urlTarifa, urlMarca } from "../lib/catalogo";
import { tarifas } from "../lib/datos";
import { hoyMadrid } from "../lib/formato";
import { diaIndexable } from "../lib/dia";
import { informes } from "../lib/informes";

export const GET: APIRoute = () => {
  const hoy = hoyMadrid();
  const ultimoDia = dias.filter((d) => d.fecha <= hoy).at(-1)?.fecha ?? hoy;
  const ultimaGuia = guias.map((g) => g.revisado).sort().at(-1);
  const catalogo = catalogoActualizado.slice(0, 10);
  // [ruta, última modificación]
  const rutas: [string, string?][] = [
    ["/", ultimoDia], ["/precio-luz-hoy/", ultimoDia], ["/precio-luz-manana/", ultimoDia] /* nunca una fecha futura */, ["/precio-luz/", ultimoDia], ["/precio-luz/historico/", ultimoDia], ["/precio-luz/precios-negativos/", ultimoDia],
    ["/tarifas/", catalogo], ["/comparador/", catalogo], ["/cuanto-gasta/", ultimoDia],
    ["/herramientas/"], ["/precio-luz-ayer/", dias.filter((d) => d.fecha < hoy).at(-1)?.fecha],
    ...HERRAMIENTAS.filter((h) => !["/", "/precio-luz-hoy/", "/precio-luz-manana/", "/precio-luz/historico/", "/tarifas/", "/comparador/", "/cuanto-gasta/"].includes(h.href)).map((h): [string, string?] => [h.href]),
    ["/guias/", ultimaGuia], ["/telegram/"], ["/insertar/"], ["/como-funciona/"], ["/contacto/"], ["/accesibilidad/"], ["/aviso-legal/"], ["/condiciones-de-uso/"], ["/privacidad/"], ["/cookies/"],
    // Solo los días recientes: los antiguos llevan noindex (DIAS_INDEXABLES en lib/dia.ts).
    // Hoy y mañana no: su canónica es la página en vivo.
    ...dias.filter((d) => diaIndexable(d.fecha, hoy) && d.fecha < hoy).map((d): [string, string] => [`/precio-luz/${d.fecha}/`, d.fecha]),
    ...aparatos.map((a): [string, string] => [`/cuanto-gasta/${a.slug}/`, ultimoDia]),
    ...guias.map((g): [string, string] => [`/guias/${g.slug}/`, g.revisado]),
    ["/informes/", informes[0].foto.fecha], ["/datos/", informes[0].foto.fecha], ["/datos/api/", informes[0].foto.fecha],
    ...informes.map((i): [string, string] => [i.ruta, i.foto.fecha]),
    ...marcas().map((m): [string, string] => [urlMarca(m.marca), catalogo]),
    ...tarifas.filter((t) => t.tipo !== "pvpc").map((t): [string, string] => [urlTarifa(t), t.fecha_comprobacion ?? catalogo]),
  ];
  const url = ([r, f]: [string, string?]) => `<url><loc>${SITIO.url}${r}</loc>${f ? `<lastmod>${f}</lastmod>` : ""}</url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rutas.map(url).join("\n")}\n</urlset>`;
  return new Response(xml, { headers: { "Content-Type": "application/xml" } });
};

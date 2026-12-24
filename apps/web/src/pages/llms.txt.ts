// llms.txt: resumen del sitio para asistentes de IA (https://llmstxt.org). Se genera en el build.
import type { APIRoute } from "astro";
import { SITIO } from "../config";
import { guias, CATEGORIAS } from "../lib/guias";
import { catalogoActualizado } from "../lib/datos";
import { HERRAMIENTAS } from "../lib/herramientas";
import { informes } from "../lib/informes";
import { marcas, urlMarca, ESCENARIOS, mejorDe } from "../lib/catalogo";

// Las herramientas salen de la lista común (lib/herramientas.ts).
const LISTA = HERRAMIENTAS.map((h): [string, string, string] => [h.t, h.href, h.d]);

export const GET: APIRoute = () => {
  const u = (r: string) => `${SITIO.url}${r}`;
  const partes = [
    `# ${SITIO.nombre}`,
    "",
    `> ${SITIO.descripcion}`,
    "",
    "Web independiente sobre la factura de la luz en España (tarifa 2.0TD, hogares). Los cálculos se hacen en el navegador del usuario y su fichero de consumos no se envía a ningún servidor. El comparador ordena solo por precio: si una tarifa paga comisión, se indica, pero no cambia su posición.",
    "",
    `Datos: precios PVPC y de mercado de Red Eléctrica (REData) y OMIE; catálogo de tarifas del comparador de la CNMC y de las webs de las comercializadoras (actualizado el ${catalogoActualizado.slice(0, 10)}); valores regulados del BOE. Al citar, enlaza la página concreta: cada una lleva su fecha de revisión y sus fuentes.`,
    "",
    "## Herramientas",
    "",
    ...LISTA.map(([t, r, d]) => `- [${t}](${u(r)}): ${d}`),
    "",
    ...CATEGORIAS.flatMap((c) => {
      const lista = guias.filter((g) => (g.categoria ?? "Tu factura") === c);
      return lista.length ? [`## Guías: ${c}`, "", ...lista.map((g) => `- [${g.titulo}](${u(`/guias/${g.slug}/`)}): ${g.respuesta ?? g.resumen}`), ""] : [];
    }),
    "## Informes y datos abiertos",
    "",
    `- [Datos abiertos de tarifas de luz](${u("/datos/")}): CSV y JSON con licencia CC BY 4.0, una foto del catálogo por mes.`,
    `- [Recuadro para insertar](${u("/insertar/")}): el precio de la luz de hoy en cualquier web, gratis y sin registro.`,
    ...informes.map((i) => `- [Informe de tarifas de luz de ${i.mesTexto}](${u(i.ruta)}): ${i.medio.ganan.length} de ${i.medio.ofertas} ofertas más baratas que la PVPC para un hogar medio${i.cambios ? `; suben ${i.cambios.suben.length} de ${i.cambios.todos.length} desde el informe anterior` : ""}.`),
    "",
    "## Comercializadoras",
    "",
    ...marcas().map((m) => {
      const mejor = mejorDe(m.tarifas, ESCENARIOS[1]);
      return `- [${m.marca}](${u(urlMarca(m.marca))}): ${m.tarifas.length} tarifas; la más barata para un hogar medio, unos ${Math.round(mejor.anual)} €/año.`;
    }),
    "",
    "## Opcional",
    "",
    `- [Cómo funciona y cómo nos financiamos](${u("/como-funciona/")})`,
    `- [Precio de la luz por días](${u("/precio-luz/")})`,
    "",
  ];
  return new Response(partes.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};

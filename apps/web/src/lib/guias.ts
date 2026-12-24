// Guías en Markdown (src/guias/*.md). Reglas: fecha de revisión visible, fuentes oficiales,
// una respuesta corta al principio (la que citan Google y los buscadores con IA) y siempre
// una herramienta o una decisión al final.

import { enRueda } from "./relacionados";
import { rellenar } from "./datos-guias";
import { catalogoActualizado } from "./datos";
import cambios2027 from "../../../../data/cambios-2027.json";
import type { MarkdownInstance } from "astro";

export const CATEGORIAS = [
  "Tu factura",
  "Tarifas y compañías",
  "Tu consumo y el fichero",
  "Ahorrar luz",
  "Precio y mercado",
  "Placas solares y baterías",
  "Coche eléctrico",
  "Hogar y aparatos",
  "Contratos y trámites",
  "Gas y otros",
] as const;
export type Categoria = (typeof CATEGORIAS)[number];

export interface Frontmatter {
  titulo: string;
  /** Título para Google cuando el titular es largo (máx. ~65 caracteres); si no, se usa `titulo` */
  titulo_seo?: string;
  resumen: string;
  /** Respuesta directa en 1–3 frases (GEO): se muestra arriba en «En pocas palabras» */
  respuesta?: string;
  revisado: string;
  publicado?: string;
  orden: number;
  categoria?: Categoria;
  herramienta: { href: string; texto: string };
  fuentes: { nombre: string; url: string }[];
  howto?: boolean;
  /** true: preguntas en ### dentro del texto. Lista: preguntas propias al final de la guía. */
  faq?: boolean | { p: string; r: string }[];
}

const ficheros = import.meta.glob<MarkdownInstance<Frontmatter>>("../guias/*.md", { eager: true });

// ¿Lleva cifras del día, en el texto o en la cabecera? El mes y el año ({{fecha-…}}), el bono social
// ({{bono-…}}) y los cambios de 2027 ({{c27-…}}) no salen del catálogo.
const conCifras = (md: MarkdownInstance<Frontmatter>) => /\{\{(?!fecha-|bono-|c27-)/.test(md.rawContent() + JSON.stringify(md.frontmatter));

export const guias = Object.entries(ficheros)
  .map(([ruta, md]) => {
    const f = md.frontmatter;
    // Un «diciembre de 2026» que cambia solo sería una fecha falsa si la guía no lleva cifras de hoy.
    if (/\{\{fecha-/.test(JSON.stringify(f)) && !conCifras(md)) throw new Error(`${ruta}: solo puede llevar el mes o el año en curso una guía con cifras calculadas`);
    return {
      slug: ruta.split("/").pop()!.replace(/\.md$/, ""),
      ...f,
      // Con cifras propias, la guía cambia cuando cambia el catálogo: esa es su fecha.
      revisado: /\{\{c27-/.test(md.rawContent()) && cambios2027.revisado > f.revisado ? cambios2027.revisado : conCifras(md) && catalogoActualizado.slice(0, 10) > f.revisado ? catalogoActualizado.slice(0, 10) : f.revisado,
      // Las cifras del día ({{clave}}) también valen en los títulos, la respuesta corta y las preguntas.
      titulo: rellenar(f.titulo),
      titulo_seo: f.titulo_seo && rellenar(f.titulo_seo),
      resumen: rellenar(f.resumen),
      respuesta: f.respuesta && rellenar(f.respuesta),
      faq: Array.isArray(f.faq) ? f.faq.map((x) => ({ p: rellenar(x.p), r: rellenar(x.r) })) : f.faq,
      md,
    };
  })
  .sort((a, b) => a.orden - b.orden);

export type Guia = (typeof guias)[number];

/** Pares pregunta/respuesta de una guía con `faq: true` (### Pregunta + párrafo). */
export function preguntas(md: MarkdownInstance<Frontmatter>): { q: string; a: string }[] {
  return md
    .rawContent()
    .split(/^### /m)
    .slice(1)
    .map((bloque) => {
      const [q, ...resto] = bloque.split("\n");
      const a = resto
        .join(" ")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // enlaces markdown → texto
        .replace(/[*_]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return { q: q.trim(), a };
    });
}

/** Todas las preguntas de una guía (las del texto o las del frontmatter). */
export function preguntasDe(g: Guia): { q: string; a: string }[] {
  if (Array.isArray(g.faq)) return g.faq.map((x) => ({ q: x.p, a: x.r }));
  if (g.faq === true) return preguntas(g.md);
  return [];
}

/** Guías relacionadas: misma categoría primero y luego por orden. */
export function relacionadas(g: Guia, n = 3): Guia[] {
  const actual = (x: Guia) => x.slug === g.slug;
  const mismas = enRueda(guias.filter((x) => x.categoria === g.categoria), actual, n);
  const resto = enRueda(guias.filter((x) => actual(x) || x.categoria !== g.categoria), actual, n);
  return [...mismas, ...resto].slice(0, n);
}

/**
 * Inserta huecos de anuncio en el HTML de una guía: después del 2.º apartado (h2) y luego cada 3,
 * nunca pegados al final. Solo en guías con 4 apartados o más.
 */
export function conAnuncios(html: string, anuncio: string): string {
  if (!anuncio) return html;
  const partes = html.split(/(?=<h2[\s>])/);
  const nH2 = partes.length - 1;
  if (nH2 < 3) return html;
  // Uno cada dos apartados desde el segundo, nunca antes del último, y solo si hay bastante texto desde el
  // anuncio anterior y hasta el final (debajo de la guía viene otro): ningún anuncio queda pegado a otro.
  const texto = (h: string) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").length;
  const largos = partes.map(texto);
  let desdeAnterior = 0;
  return partes
    .map((p, i) => {
      const restante = largos.slice(i).reduce((a, b) => a + b, 0);
      const poner = i >= 2 && (i - 2) % 2 === 0 && i < nH2 && desdeAnterior >= 600 && restante >= 600;
      desdeAnterior = (poner ? 0 : desdeAnterior) + largos[i];
      return poner ? anuncio + p : p;
    })
    .join("");
}

/** Minutos de lectura (unas 200 palabras por minuto). */
export function minutosLectura(md: MarkdownInstance<Frontmatter>): number {
  return Math.max(2, Math.round(md.rawContent().split(/\s+/).length / 200));
}

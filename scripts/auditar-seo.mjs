// Revisa la web construida (apps/web/dist): título, meta descripción, texto alternativo de las imágenes, canónica y enlaces.
// La descripción, de 25 a 135 caracteres (lo que cabe en el móvil); el título, hasta 65. Es lo que miran SEOquake y Bing.
// Uso: npm run build && node scripts/auditar-seo.mjs [carpeta dist]   (sale con error si alguna descripción se pasa)

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Carpeta a revisar: la web por defecto, o la que se pase.
const DIST = process.argv[2] ? join(process.cwd(), process.argv[2]) : new URL("../apps/web/dist", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
const entidades = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const largo = (s) => [...s].length;

const paginas = [];
(function recorrer(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) recorrer(p);
    else if (f.endsWith(".html")) {
      const html = readFileSync(p, "utf8");
      const ruta = "/" + p.slice(DIST.length + 1).replace(/\\/g, "/").replace(/index\.html$/, "");
      const desc = entidades(/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "");
      const titulo = entidades(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "");
      const noindex = /<meta name="robots" content="noindex/.test(html);
      const sinAlt = [...html.matchAll(/<img\b[^>]*>/g)].filter((m) => !/\balt="[^"]+"/.test(m[0])).length;
      paginas.push({ ruta, desc: largo(desc), titulo: largo(titulo), textoDesc: desc, noindex, sinAlt, canonica: noindex || /rel="canonical"/.test(html) });
    }
  }
})(DIST);

// Agrupa las páginas que salen de una misma plantilla para no listar cientos de fechas.
const plantilla = (r) => r.replace(/\/\d{4}-\d{2}-\d{2}\//, "/[fecha]/").replace(/^\/cuanto-gasta\/[^/]+\/$/, "/cuanto-gasta/[aparato]/");
const MAX = 135;
const malas = paginas.filter((p) => !p.noindex && (p.desc > MAX || p.desc < 25));
const grupos = new Map();
for (const p of malas) {
  const k = plantilla(p.ruta);
  const g = grupos.get(k) ?? { n: 0, max: 0, min: Infinity, ejemplo: p };
  g.n++;
  g.max = Math.max(g.max, p.desc);
  g.min = Math.min(g.min, p.desc);
  grupos.set(k, g);
}
console.log(`${paginas.length} páginas · ${malas.length} con la descripción fuera de 25–${MAX} caracteres`);
for (const [k, g] of [...grupos].sort((a, b) => b[1].max - a[1].max)) console.log(`  ${g.min === g.max ? g.max : `${g.min}–${g.max}`} car. · ${k}${g.n > 1 ? ` (${g.n} páginas)` : ""}`);
const sinAlt = paginas.filter((p) => p.sinAlt);
console.log(`${sinAlt.length} páginas con imágenes sin texto alternativo`, sinAlt.slice(0, 5).map((p) => `${p.sinAlt} ${p.ruta}`));
const sinCanonica = paginas.filter((p) => !p.canonica);
if (sinCanonica.length) console.log(`${sinCanonica.length} páginas sin canónica:`, sinCanonica.slice(0, 5).map((p) => p.ruta));
const titulos = paginas.filter((p) => !p.noindex && p.titulo > 65);
if (titulos.length) console.log(`${titulos.length} títulos de más de 65 caracteres (Google los recorta):`, titulos.slice(0, 10).map((p) => `${p.titulo} ${p.ruta}`));
// Enlaces internos rotos: cada href="/..." tiene que corresponder a una página construida.
const rutas = new Set(paginas.map((p) => p.ruta));
const ESTATICO = /\.(xml|txt|svg|png|webp|jpe?g|ico|pdf|js|css|json|csv|woff2?|mjs|webmanifest)$/;
const rotos = new Map();
for (const p of paginas) {
  const html = readFileSync(join(DIST, p.ruta.slice(1), p.ruta.endsWith("/") ? "index.html" : ""), "utf8");
  for (const m of html.matchAll(/href="(\/[^"#?]*)/g)) {
    let u = m[1];
    if (u.includes("${") || ESTATICO.test(u) || u.startsWith("/_astro/") || u.startsWith("/logos/") || u.startsWith("/api/")) continue;
    if (!u.endsWith("/")) u += "/";
    if (!rutas.has(u)) rotos.set(u, [...(rotos.get(u) ?? []), p.ruta]);
  }
}
console.log(`${rotos.size} enlaces internos rotos`);
for (const [u, desde] of rotos) console.log(`  ${u}  ← ${desde.slice(0, 3).join(", ")}${desde.length > 3 ? ` y ${desde.length - 3} más` : ""}`);
process.exitCode = malas.length || rotos.size || sinAlt.length ? 1 : 0;

// Imágenes para redes sociales y Google Discover (ver lib/compartir-imagen.ts). Sin titulares: Google pide evitar
// las imágenes con mucho texto, y el título ya sale debajo al compartir.
import type { APIRoute } from "astro";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import dibujosJson from "../../../../../data/dibujos.json";
import { imagenLuz } from "../../../../../scripts/redes.mjs";
import { ALTO, ANCHO, diasConImagen } from "../../lib/compartir-imagen";

export function getStaticPaths() {
  return [
    ...Object.entries(dibujosJson as Record<string, Record<string, string>>).flatMap(([tipo, lista]) =>
      Object.keys(lista).map((nombre) => ({ params: { imagen: `${tipo}/${nombre}` }, props: { precios: null } })),
    ),
    ...diasConImagen.map((d) => ({ params: { imagen: `dia/${d.fecha}` }, props: { precios: d.precios } })),
  ];
}

/** El dibujo (960 × 320) en un lienzo 16:9: el fondo y el suelo siguen hasta los bordes. */
function lienzo(de: string): string {
  const dibujo = readFileSync(resolve(`public/dibujos/${de}.svg`), "utf8")
    .replace(/^[\s\S]*?<g clip-path="url\(#r\)">/, "<g>")
    .replace("</svg>", "")
    .replace('<rect width="960" height="320" fill="#f3f1ec"/>', "")
    .replace('<rect y="272" width="960" height="48"', '<rect y="272" width="960" height="200"');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO}" height="${ALTO}" viewBox="0 0 ${ANCHO} ${ALTO}">
<rect width="${ANCHO}" height="${ALTO}" fill="#f3f1ec"/>
<g transform="translate(0 165) scale(1.25)">${dibujo}</g>
<text x="${ANCHO / 2}" y="605" text-anchor="middle" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif" font-size="32" font-weight="700" fill="#104336">comparadortarifaluz.es</text>
</svg>`;
}

export const GET: APIRoute = async ({ params, props }) => {
  const [tipo, nombre] = params.imagen!.split("/");
  const svg = tipo === "dia" ? imagenLuz(nombre!, props.precios, "Precio de la luz") : lienzo(params.imagen!);
  const png = await sharp(Buffer.from(svg)).png({ palette: true, compressionLevel: 9 }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
};

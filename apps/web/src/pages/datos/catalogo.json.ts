// /datos/catalogo.json: catálogo completo y valores regulados para calcular en el navegador. Aparte del HTML porque
// lo comparten cuatro páginas y pesa 220 KB (la letra pequeña de cada oferta): así se descarga una vez y solo si hace falta.
import type { APIRoute } from "astro";
import { tarifas, regulados } from "../../lib/datos";

export const GET: APIRoute = () => new Response(JSON.stringify({ tarifas, regulados }), { headers: { "Content-Type": "application/json" } });

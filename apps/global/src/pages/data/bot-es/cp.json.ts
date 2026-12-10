// Códigos postales con gasolinera → [lat, lon, municipio], para el bot.
import type { APIRoute } from "astro";
import { codigosPostales } from "../../../lib/bot-es";

export const GET: APIRoute = () => new Response(JSON.stringify(codigosPostales()), { headers: { "Content-Type": "application/json" } });

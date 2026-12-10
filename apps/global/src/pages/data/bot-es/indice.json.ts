// Índice del bot de gasolineras: medias de España y de cada provincia, con sus tres más baratas.
import type { APIRoute } from "astro";
import { indice } from "../../../lib/bot-es";

export const GET: APIRoute = () => new Response(JSON.stringify(indice()), { headers: { "Content-Type": "application/json" } });

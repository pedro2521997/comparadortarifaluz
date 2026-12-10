// Gasolineras de una tesela de medio grado (/data/bot-es/t/80_-8.json), para el bot.
import type { APIRoute } from "astro";
import { teselas } from "../../../../lib/bot-es";

export const getStaticPaths = () => [...teselas()].map(([t, es]) => ({ params: { t }, props: { es } }));

export const GET: APIRoute = ({ props }) => new Response(JSON.stringify(props.es), { headers: { "Content-Type": "application/json" } });

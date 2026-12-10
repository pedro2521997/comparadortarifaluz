// Municipios con gasolineras por la primera letra del nombre (/data/bot-es/m/a.json), para el bot.
import type { APIRoute } from "astro";
import { municipiosPorLetra } from "../../../../lib/bot-es";

export const getStaticPaths = () => [...municipiosPorLetra()].map(([letra, lista]) => ({ params: { letra }, props: { lista } }));

export const GET: APIRoute = ({ props }) => new Response(JSON.stringify(props.lista), { headers: { "Content-Type": "application/json" } });

// /datos/abiertos/resumen-mensual.csv y .json: una fila por informe mensual.
import type { APIRoute, GetStaticPaths } from "astro";
import { filasResumen, respuestaDatos } from "../../../lib/informes";

export const getStaticPaths = (() => ["csv", "json"].map((formato) => ({ params: { formato } }))) satisfies GetStaticPaths;
export const GET: APIRoute = ({ params }) => respuestaDatos(filasResumen(), params.formato!, "/datos/");

// /datos/abiertos/tarifas-luz-AAAA-MM.csv y .json: todas las tarifas de la foto de ese mes, con su coste anual.
import type { APIRoute, GetStaticPaths } from "astro";
import { filasDescarga, informes, respuestaDatos } from "../../../lib/informes";

export const getStaticPaths = (() =>
  informes.flatMap((i) => ["csv", "json"].map((formato) => ({ params: { mes: i.mes, formato } })))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) => {
  const i = informes.find((x) => x.mes === params.mes)!;
  return respuestaDatos(filasDescarga(i), params.formato!, i.ruta);
};

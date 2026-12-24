// /datos/horas.json: PVPC y mercado diario del último año, hora a hora, en una sola petición. Lo usan el comparador,
// el ranking y las calculadoras; antes pedían 26 ficheros mensuales uno detrás de otro.
import type { APIRoute } from "astro";
import { dias, preciosDe, ajustesMercado } from "../../lib/datos";
import { sumarDias } from "../../lib/formato";

const DIAS = 380; // un año y dos semanas de margen: un fichero de consumos suele acabar unos días antes de hoy

export const GET: APIRoute = () => {
  const ultimo = dias[dias.length - 1].fecha;
  const desde = sumarDias(ultimo, 1 - DIAS);
  const entero = (xs?: (number | null)[] | null) => xs?.map((x) => (x === null ? null : Math.round(x * 1e5))) ?? null;
  const serie = Array.from({ length: DIAS }, (_, i) => preciosDe(sumarDias(desde, i)));
  const cuerpo = { desde, pvpc: serie.map((d) => entero(d?.precios)), spot: serie.map((d) => entero(d?.spot)), ajustes: ajustesMercado };
  return new Response(JSON.stringify(cuerpo), { headers: { "Content-Type": "application/json" } });
};

// /datos/bot.json: lo que necesita el bot de Telegram de la web (apps/worker/src/bot.ts), calculado en el build.
// El Worker no puede calcular facturas de un año en cada mensaje (tiene milisegundos de CPU): aquí van ya hechas
// las clasificaciones de tarifas para varios consumos y potencias, el catálogo para buscar por compañía,
// los aparatos y las guías.
import type { APIRoute } from "astro";
import { compararTarifas, generarLecturas } from "@lst/tarifa";
import { tarifas, regulados, festivos, dias, ajustesMercado, aparatos, kwhUsoAparato, factorImpuestos } from "../../lib/datos";
import { hoyMadrid, sumarDias } from "../../lib/formato";
import { aFilas, marca, nombrePlan, urlTarifa, urlMarca } from "../../lib/ranking";
import { contratable } from "../../lib/uso";
import { guias } from "../../lib/guias";

/** Consumos anuales (kWh) y potencias (kW) que ofrece el bot. */
export const CONSUMOS = [1500, 2500, 3500, 5000];
export const POTENCIAS = [3.45, 4.6, 5.75];
const REF = { anual: 3000, potencia: 4.6 };

export const GET: APIRoute = () => {
  const hoy = hoyMadrid();
  const ultimo = [...dias].reverse().find((d) => d.fecha <= hoy)?.fecha ?? hoy;
  const desde = sumarDias(ultimo, -364);
  const enRango = dias.filter((d) => d.fecha >= desde && d.fecha <= ultimo);
  const pvpc = Object.fromEntries(enRango.map((d) => [d.fecha, d.precios as number[]]));
  const mercado = { spot: Object.fromEntries(enRango.filter((d) => d.spot).map((d) => [d.fecha, d.spot!])), ajustes: ajustesMercado };
  const fest = new Set(festivos);
  const ctx = { regulados, festivos: fest, pvpc, mercado };

  const ranking = (anual: number, potencia: number) => {
    const lecturas = generarLecturas({ desde, hasta: ultimo, anualKwh: anual, tipo: "estandar", festivos: fest });
    return aFilas(compararTarifas(lecturas, tarifas, { p1: potencia, p2: potencia }, ctx, hoy), null).filter((f) => !f.porRevisar && !f.incompleta);
  };
  // Las clasificaciones, solo con ofertas que puede contratar cualquier hogar; el catálogo para buscar las lleva todas.
  const paraHogar = (anual: number, potencia: number) => ranking(anual, potencia).filter((f) => contratable(f.tarifa, { anual, p1: potencia, p2: potencia }));

  const rankings: Record<string, { n: string; m: string; url: string; anual: number }[]> = {};
  for (const c of CONSUMOS)
    for (const p of POTENCIAS)
      rankings[`${c}-${p}`] = paraHogar(c, p)
        .slice(0, 8)
        .map((f) => ({ n: nombrePlan(f.tarifa.nombre), m: marca(f.tarifa.comercializadora), url: urlTarifa(f.tarifa), anual: Math.round(f.factura.total) }));

  // Catálogo con el coste de referencia (3.000 kWh/año y 4,6 kW) para buscar por compañía o por nombre.
  const ref = ranking(REF.anual, REF.potencia);
  const catalogo = ref.map((f) => ({ n: nombrePlan(f.tarifa.nombre), m: marca(f.tarifa.comercializadora), tipo: f.tarifa.tipo, url: urlTarifa(f.tarifa), anual: Math.round(f.factura.total) }));
  const marcas = [...new Set(catalogo.map((t) => t.m))].map((m) => ({ m, url: urlMarca(m) }));

  const datos = {
    generado: new Date().toISOString(),
    referencia: REF,
    consumos: CONSUMOS,
    potencias: POTENCIAS,
    impuestos: factorImpuestos(hoy),
    festivos,
    rankings,
    catalogo,
    marcas,
    aparatos: aparatos.map((a) => ({ slug: a.slug, n: a.nombre, kwh: Math.round(kwhUsoAparato(a) * 1000) / 1000, tipo: a.tipo, desplazable: !!a.desplazable })),
    guias: guias.map((g) => ({ slug: g.slug, t: g.titulo, cat: g.categoria })),
  };
  return new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } });
};

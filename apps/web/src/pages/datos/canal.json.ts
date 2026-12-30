// /datos/canal.json: lo que necesitan los avisos del canal de Telegram (scripts/redes-avisos.mjs), calculado en el build:
// las ofertas para un hogar medio con sus precios, para ver cuáles cambian, y lo que habría pagado el mes pasado.
import type { APIRoute } from "astro";
import { compararTarifas, generarLecturas, limitesMes, periodoEnergia } from "@lst/tarifa";
import { tarifas, regulados, festivos, dias, ajustesMercado, factorImpuestos } from "../../lib/datos";
import { hoyMadrid, sumarDias } from "../../lib/formato";
import { aFilas, marca, nombrePlan, urlTarifa, type Fila } from "../../lib/ranking";
import { contratable } from "../../lib/uso";

const REF = { anual: 3000, potencia: 4.6 };

export const GET: APIRoute = () => {
  const hoy = hoyMadrid();
  const fest = new Set(festivos);
  const porFecha = new Map(dias.map((d) => [d.fecha, d]));

  /** Lo que habría pagado el hogar medio entre dos fechas con cada tarifa que puede contratar, de menos a más. */
  const calcular = (desde: string, hasta: string) => {
    const enRango = dias.filter((d) => d.fecha >= desde && d.fecha <= hasta);
    const pvpc = Object.fromEntries(enRango.map((d) => [d.fecha, d.precios as number[]]));
    const mercado = { spot: Object.fromEntries(enRango.filter((d) => d.spot).map((d) => [d.fecha, d.spot!])), ajustes: ajustesMercado };
    const lecturas = generarLecturas({ desde, hasta, anualKwh: REF.anual, tipo: "estandar", festivos: fest });
    const potencias = { p1: REF.potencia, p2: REF.potencia };
    const filas = aFilas(compararTarifas(lecturas, tarifas, potencias, { regulados, festivos: fest, pvpc, mercado }, hoy), null)
      .filter((f) => !f.incompleta && !(f.porRevisar && f.tarifa.tipo !== "pvpc") && contratable(f.tarifa, { anual: REF.anual, ...potencias }))
      .sort((a, b) => a.factura.total - b.factura.total);
    return { lecturas, filas };
  };
  // Solo las de precio fijo: en las indexadas el precio cambia cada hora sin que la compañía toque nada.
  const fija = (f: Fila) => (f.tarifa.tipo === "fijo" || f.tarifa.tipo === "periodos") && !!f.tarifa.energia && !!f.tarifa.potencia;
  const nombre = (f: Fila) => ({ n: nombrePlan(f.tarifa.nombre), m: marca(f.tarifa.comercializadora), url: urlTarifa(f.tarifa) });

  const ultimo = [...dias].reverse().find((d) => d.fecha <= hoy)?.fecha ?? hoy;
  const anio = calcular(sumarDias(ultimo, -364), ultimo);
  const kwh = { p1: 0, p2: 0, p3: 0 };
  for (const l of anio.lecturas) kwh[`p${periodoEnergia(l.fecha, l.hora, fest)}`] += l.kwh;
  const ofertas = anio.filas.filter(fija).map((f) => {
    const { energia: e, potencia: p, cuota_fija_mes, servicio_mes } = f.tarifa;
    return { ...nombre(f), anual: Math.round(f.anual), e: [e!.p1, e!.p2, e!.p3], p: [p!.p1, p!.p2], c: cuota_fija_mes + (servicio_mes ?? 0) };
  });

  // El mes pasado, solo si están los precios de todos sus días.
  const mes = sumarDias(`${hoy.slice(0, 7)}-01`, -1).slice(0, 7);
  const { desde, hasta } = limitesMes(mes);
  let completo = true;
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) completo &&= porFecha.has(f);
  const delMes = completo ? calcular(desde, hasta).filas : [];
  const regulada = delMes.find((f) => f.tarifa.tipo === "pvpc"), mejor = delMes.find(fija);

  const datos = {
    generado: new Date().toISOString(),
    referencia: REF,
    impuestos: factorImpuestos(hoy),
    /** kWh al año en punta, llano y valle: para saber en euros lo que supone un cambio de precio. */
    kwh,
    ofertas,
    mes: regulada && mejor ? { mes, kwh: Math.round(regulada.factura.kwh), pvpc: regulada.factura.total, mejor: { ...nombre(mejor), total: mejor.factura.total } } : null,
  };
  return new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } });
};

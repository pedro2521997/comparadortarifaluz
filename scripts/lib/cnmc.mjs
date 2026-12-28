// De la respuesta de la CNMC a una tarifa del catálogo. Funciones puras: las usan scripts/importar-cnmc.mjs y los tests.
import { servicioObligatorio } from "../servicios.mjs";

const BONO_SOCIAL_DIA = 0.024688; // lo que la CNMC suma como "Término fijo" (Orden TED/634/2026)
const r6 = (n) => Math.round(n * 1e6) / 1e6;

/** «Oferta hasta 5 MWh/año» / «Oferta desde 5 MWh/año» (en infoAdicional): límites de consumo de la oferta. */
function tramoConsumo(texto) {
  const t = String(texto ?? "");
  const kwh = (m) => Math.round(Number(m[1].replace(",", ".")) * 1000);
  const hasta = /hasta\s+([\d.,]+)\s*MWh/i.exec(t);
  const desde = /desde\s+([\d.,]+)\s*MWh/i.exec(t);
  return { max: hasta ? kwh(hasta) : null, min: desde ? kwh(desde) : null };
}

/**
 * Despeja los precios unitarios de una oferta a partir de los tres desgloses (ver scripts/importar-cnmc.mjs).
 * Devuelve { tarifa } o, si las cuentas no cuadran, { problemas }.
 */
export function calcularTarifa(o, { A, B, C }, c, hoy) {
  const potA = A["Término de potencia"], potB = B["Término de potencia"];
  const p1 = (9 * potA - 5 * potB) / 56, p2 = (9 * potB - 5 * potA) / 56;
  const e = [A["Consumo electricidad"], B["Consumo electricidad"], C["Consumo electricidad"]].map((x) => x / 10000);
  const cuotaAnual = (A["Término fijo"] ?? 0) - BONO_SOCIAL_DIA * 365;

  const problemas = [];
  if (![p1, p2, ...e].every((x) => Number.isFinite(x) && x >= 0)) problemas.push("precios no válidos");
  if (Math.abs((C["Término de potencia"] ?? 0) - potA) > 0.02) problemas.push("la potencia no cuadra entre consultas");
  if (e.some((x) => x === 0)) problemas.push("energía a 0 en algún periodo");
  if (problemas.length) return { problemas };

  const unico = Math.abs(e[0] - e[1]) < 1e-5 && Math.abs(e[1] - e[2]) < 1e-5;
  const servicio = servicioObligatorio(c.serviciosObligatorios);
  const promo = Math.round(((o.importeSegundoAnio ?? 0) - (o.importePrimerAnio ?? 0)) * 100) / 100;
  const tramo = tramoConsumo(c.infoAdicional);
  return {
    tarifa: {
      id: `cnmc-${o.id}`,
      comercializadora: o.comercializadora,
      nombre: o.oferta,
      tipo: unico ? "fijo" : "periodos",
      potencia: { p1: r6(p1 / 365), p2: r6(p2 / 365) },
      energia: { p1: r6(e[0]), p2: r6(e[1]), p3: r6(e[2]) },
      cuota_fija_mes: cuotaAnual > 0.05 ? Math.round((cuotaAnual / 12) * 100) / 100 : 0,
      servicio_mes: servicio.servicio_mes,
      permanencia_meses: o.penalizacion ? 12 : 0,
      servicios_obligatorios: c.serviciosObligatorios ? [String(c.serviciosObligatorios).replace(/\$/g, ": ").replace(/\s+/g, " ").trim().slice(0, 300)] : [],
      url_fuente: c.webOferta || "https://comparador.cnmc.gob.es/",
      fecha_comprobacion: hoy,
      comision: false,
      url_contratar: c.webOferta || "",
      notas: String(c.caracteristicas ?? "").replace(/\s+/g, " ").trim().slice(0, 700),
      origen: "cnmc",
      info: {
        cnmc_id: o.id,
        incluye_bono_social: A["Término fijo"] === undefined,
        servicio_sin_precio: servicio.servicio_sin_precio,
        horario_propio: /\b(?!24)\d{1,2}\s*horas\b/i.test(o.oferta), // "10 horas": horario que elige el cliente
        verde: Boolean(o.verde),
        servicios_adicionales: Boolean(o.serviciosAdicionales),
        penalizacion: c.condicionesPenalizacion ?? null,
        validez: c.periodoValidez ?? null,
        limitaciones: c.limitaciones ?? o.validez ?? null,
        potencia_max_kw: c.potenciaMaximaElectricidad ?? null,
        ...(c.potenciaMinimaElectricidad > 2 && { potencia_min_kw: c.potenciaMinimaElectricidad }),
        ...(o.soloEn && { solo_en: o.soloEn }),
        consumo_max_kwh: tramo.max ?? c.consumoMaximoElectricidad ?? null,
        consumo_min_kwh: tramo.min ?? (c.consumoMinimoElectricidad || null),
        revision: c.periocidadRevisionPrecios ?? null,
        condiciones_revision: c.condicionesRevisionPrecios ? String(c.condicionesRevisionPrecios).slice(0, 500) : null,
        contratacion: { internet: Boolean(c.ofertaInternet), telefono: Boolean(c.ofertaTel), oficina: Boolean(c.ofertaOficina) },
        url_contrato: c.webContrato || null,
        promo_primer_anio_eur: promo > 0 ? promo : 0,
        descuento_energia: null,
      },
    },
  };
}

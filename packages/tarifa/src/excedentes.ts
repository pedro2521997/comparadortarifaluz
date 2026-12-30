// Autoconsumo con compensación simplificada de excedentes (RD 244/2019).
//
// - Cada kWh vertido a la red se valora al precio de excedentes de la tarifa: un precio fijo en las
//   ofertas del mercado libre y, en la PVPC, el precio del mercado diario de cada hora (el precio oficial
//   es ese mismo menos el coste de los desvíos, que es pequeño: es una aproximación).
// - La compensación de cada mes nunca puede superar el término de energía de ese mes (el «tope»).
// - Se descuenta antes del impuesto eléctrico y del IVA.
// - Con batería virtual, lo que no cabe en el tope se guarda en euros y baja el total de las facturas siguientes.

import type { Lectura, Tarifa } from "./factura";

/** Cómo paga una tarifa los excedentes. */
export type PrecioExcedentes = { tipo: "fijo"; eurKwh: number } | { tipo: "mercado" } | null;

const PRECIO_MIN = 0.001;
const PRECIO_MAX = 0.3;

/**
 * Busca en la letra pequeña de una oferta el precio de la energía excedentaria
 * («Precio energía excedentaria del autoconsumo 0,06 €/kWh», «compensación de excedentes a 0,05 €/kWh»…).
 */
export function precioExcedentesDeTexto(texto: string | undefined | null): number | null {
  if (!texto) return null;
  const re = /(excedent|vertid|autoconsumo)[^€]{0,90}?(\d+(?:[.,]\d+)?)\s*(?:€|eur(?:os)?)\s*\/\s*(k|m)wh/gi;
  for (const m of texto.matchAll(re)) {
    const v = parseFloat(m[2].replace(",", ".")) / (m[3].toLowerCase() === "m" ? 1000 : 1);
    if (v >= PRECIO_MIN && v <= PRECIO_MAX) return v;
  }
  return null;
}

/** Precio de excedentes de una tarifa: el dato explícito, el de su letra pequeña o, en la PVPC, el mercado. */
export function precioExcedentes(tarifa: Tarifa): PrecioExcedentes {
  if (tarifa.tipo === "pvpc") return { tipo: "mercado" };
  if (tarifa.excedente_eur_kwh === "mercado") return { tipo: "mercado" };
  const v = tarifa.excedente_eur_kwh ?? precioExcedentesDeTexto(tarifa.notas);
  return v != null && v >= 0 ? { tipo: "fijo", eurKwh: v } : null;
}

// Reparto típico de la producción solar en España: por mes (relativo) y por hora solar.
const FACTOR_MES = [0.55, 0.7, 0.95, 1.1, 1.25, 1.35, 1.4, 1.3, 1.1, 0.85, 0.6, 0.5];

/** Peso de cada hora de reloj (0–23) en un día: campana entre la salida y la puesta del sol. */
function pesoHora(hora: number, verano: boolean): number {
  const solar = hora + 0.5 - (verano ? 2 : 1); // hora solar aproximada (UTC) en la península
  const x = (solar - 12.3) / 5.5;
  return Math.abs(x) >= 1 ? 0 : Math.cos((x * Math.PI) / 2) ** 2;
}

function diasDelRango(desde: string, hasta: string): string[] {
  const out: string[] = [];
  const d = new Date(`${desde}T12:00:00Z`);
  const fin = new Date(`${hasta}T12:00:00Z`);
  while (d <= fin) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Horario de verano: de finales de marzo a finales de octubre (aproximado al mes, suficiente para el perfil). */
const esVerano = (fecha: string) => {
  const m = Number(fecha.slice(5, 7));
  return m >= 4 && m <= 10;
};

/**
 * Reparte unos kWh de excedentes al año en las horas de sol de `desde`–`hasta`, con la forma típica
 * de una instalación doméstica. Sirve cuando no hay fichero con los vertidos reales.
 */
export function generarExcedentes(o: { desde: string; hasta: string; anualKwh: number }): Lectura[] {
  const dias = diasDelRango(o.desde, o.hasta);
  const pesos: { fecha: string; hora: number; w: number }[] = [];
  let total = 0;
  for (const fecha of dias) {
    const fm = FACTOR_MES[Number(fecha.slice(5, 7)) - 1];
    const verano = esVerano(fecha);
    for (let h = 0; h < 24; h++) {
      const w = fm * pesoHora(h, verano);
      if (w > 0) {
        pesos.push({ fecha, hora: h, w });
        total += w;
      }
    }
  }
  const kwhPeriodo = (o.anualKwh * dias.length) / 365;
  return pesos.map((p) => ({ fecha: p.fecha, hora: p.hora, kwh: Math.round(((p.w / total) * kwhPeriodo) * 1e6) / 1e6 }));
}

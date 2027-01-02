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

/** El nombre tal como queda en la dirección de la ficha (slug de apps/web/src/lib/ranking.ts): sin mayúsculas, tildes ni signos. */
const enDireccion = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\+/g, " mas ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** Último día de una oferta de la CNMC («Oferta válida desde 01-dic-2026 hasta 31-dic-2026»), como AAAA-MM-DD, o null. */
export function validaHasta(t) {
  const m = /hasta (\d{2})-([a-z]{3})[a-z]?-(\d{4})/i.exec(t.info?.validez ?? "");
  const mes = m ? MESES.indexOf(m[2].toLowerCase()) + 1 : 0;
  return mes ? `${m[3]}-${String(mes).padStart(2, "0")}-${m[1]}` : null;
}
/** ¿Se le ha pasado la fecha a esta oferta? */
export const haCaducado = (t, hoy) => (validaHasta(t) ?? hoy) < hoy;

/** Días que se guarda una oferta caducada que ya no está en la CNMC, por si la compañía la renueva. */
export const DIAS_CADUCADAS = 15;
const claveFicha = (t) => `${t.comercializadora}|${enDireccion(t.nombre)}`;

/**
 * Ofertas del catálogo anterior que faltan en la CNMC solo porque se les ha pasado la fecha: muchas se renuevan en unos
 * días (el 1/1/2027 caducaron 35 de 85 a la vez). Se quedan como estaban, y la web las marca «por revisar» y las pone al
 * final (caducada, en packages/tarifa). Si ya hay otra de la misma compañía con ese nombre, es la renovación.
 */
export function conservarCaducadas(anteriores, nuevas, hoy) {
  const ids = new Set(nuevas.map((t) => t.id)), fichas = new Set(nuevas.map(claveFicha));
  const limite = new Date(Date.parse(hoy) - DIAS_CADUCADAS * 864e5).toISOString().slice(0, 10);
  return anteriores.filter((t) => t.origen === "cnmc" && !ids.has(t.id) && !fichas.has(claveFicha(t)) && haCaducado(t, hoy) && validaHasta(t) >= limite);
}

/**
 * Ofertas de una compañía que se llaman igual, o casi («Luz fija 24h» y «Luz Fija 24h»): se añade al nombre lo que las
 * distingue, para que cada una tenga su propia ficha y no choquen las direcciones /tarifas/<marca>-<nombre>/.
 * Suele ser el tramo de consumo; si no, el tipo de precio y, en último caso, el número de la oferta.
 */
export function distinguirNombres(tarifas) {
  const grupos = new Map();
  for (const t of tarifas) {
    const k = `${t.comercializadora}|${enDireccion(t.nombre)}`;
    grupos.set(k, [...(grupos.get(k) ?? []), t]);
  }
  const miles = (n) => n.toLocaleString("es-ES", { useGrouping: "always" }); // «5.000», no «5000»: va en la dirección de la ficha
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const porTipo = new Set(g.map((t) => t.tipo)).size === g.length;
    for (const t of g) {
      const { consumo_min_kwh: min, consumo_max_kwh: max } = t.info;
      t.nombre += min && min > 0 ? ` (desde ${miles(min)} kWh/año)` : max && max < 50000 ? ` (hasta ${miles(max)} kWh/año)` : porTipo ? (t.tipo === "fijo" ? " (precio único)" : " (3 periodos)") : ` (oferta ${t.info.cnmc_id})`;
    }
  }
  return tarifas;
}

// Motor de cálculo de una factura 2.0TD (doméstico, hasta 15 kW).
// Todos los precios de las tarifas van SIN impuestos.

import { periodoEnergia, type PeriodoEnergia, sumarDias, diasEntre } from "./periodos";
import { vigenteEn, type Regulados } from "./regulados";
import { precioIndexado, prepararMercado, reguladosIndexada, type Mercado, type MercadoPreparado, type ParamsIndexada, type ReguladosIndexada } from "./indexada";
import { precioExcedentes } from "./excedentes";

export interface Lectura {
  /** Fecha local YYYY-MM-DD */
  fecha: string;
  /** Hora de reloj en que empieza la lectura (0–23). El día del cambio de octubre puede repetirse una hora. */
  hora: number;
  kwh: number;
}

export interface Tarifa {
  id: string;
  comercializadora: string;
  nombre: string;
  tipo: "fijo" | "periodos" | "pvpc" | "indexada";
  /** €/kW·día */
  potencia: { p1: number; p2: number } | null;
  /** €/kWh */
  energia: { p1: number; p2: number; p3: number } | null;
  cuota_fija_mes: number;
  /** Servicio obligatorio (mantenimiento, asistencia…) en €/mes sin IVA. Lleva IVA pero no impuesto eléctrico. */
  servicio_mes?: number;
  permanencia_meses: number;
  servicios_obligatorios: string[];
  url_fuente: string;
  fecha_comprobacion: string | null;
  /** Su precio se lee cada día en la web de la comercializadora (scripts/leer-webs.mjs) */
  lectura_diaria?: boolean;
  comision: boolean;
  url_contratar: string;
  notas?: string;
  /** "cnmc" (importada del comparador oficial), "manual" (web de la comercializadora) o "regulada" */
  origen?: string;
  info?: InfoTarifa;
  /** Solo tarifas indexadas: cómo se calcula el precio de cada hora a partir del mercado */
  indexada?: ParamsIndexada;
  /** Autoconsumo: lo que paga por cada kWh de excedentes, sin impuestos, o el precio del mercado (si no está, se busca en las notas). */
  excedente_eur_kwh?: number | "mercado" | null;
  /** Autoconsumo: guarda en euros los excedentes que no caben en la factura del mes y los descuenta después. */
  bateria_virtual?: BateriaVirtual;
  /** Descuento sobre la energía a ciertas horas, todos los días (p. ej. Sun Club de Octopus: 45 % de 12 a 18 h). */
  descuento_horas?: DescuentoHoras;
}

export interface BateriaVirtual {
  /** Meses que dura el saldo; null si no caduca */
  caduca_meses?: number | null;
  url?: string;
  fecha?: string;
}

export interface DescuentoHoras {
  /** Tanto por uno */
  pct: number;
  /** Primera hora con descuento (0–23) */
  desde: number;
  /** Hora en que termina (1–24) */
  hasta: number;
}

/** Datos adicionales de una tarifa: condiciones, promociones y particularidades del cálculo. */
export interface InfoTarifa {
  cnmc_id?: number;
  /** La comercializadora no factura aparte la financiación del bono social. */
  incluye_bono_social?: boolean;
  /** Periodos elegidos por el cliente (p. ej. "10 horas"): el cálculo con periodos 2.0TD es aproximado. */
  horario_propio?: boolean;
  verde?: boolean;
  servicios_adicionales?: boolean;
  penalizacion?: string | null;
  validez?: string | null;
  limitaciones?: string | null;
  potencia_max_kw?: number | null;
  potencia_min_kw?: number;
  /** Zonas donde se vende, si no se vende en la península. */
  solo_en?: ("baleares" | "canarias" | "ceuta_melilla")[];
  consumo_max_kwh?: number | null;
  /** Consumo anual mínimo para poder contratarla (ofertas partidas por tramos de consumo). */
  consumo_min_kwh?: number | null;
  revision?: string | null;
  condiciones_revision?: string | null;
  contratacion?: { internet: boolean; telefono: boolean; oficina: boolean };
  url_contrato?: string | null;
  /** Exige un servicio cuyo precio no se publica: el total está incompleto. */
  servicio_sin_precio?: boolean;
  /** Ahorro del primer año según la CNMC (€ con impuestos, perfil de la CNMC). */
  promo_primer_anio_eur?: number;
  /** Descuento sobre la energía durante los primeros meses. */
  descuento_energia?: { pct: number; meses: number } | null;
}

export interface Potencias {
  p1: number;
  p2: number;
}

/** Precios PVPC (€/kWh, con peajes y cargos) por fecha: array indexado por hora de reloj 0–23. */
export type PreciosPorHora = Record<string, number[]>;

export interface Contexto {
  regulados: Regulados;
  festivos: ReadonlySet<string>;
  /** Necesario solo para tarifas PVPC. */
  pvpc?: PreciosPorHora;
  /** Necesario solo para tarifas indexadas: OMIE horario y ajustes mensuales. */
  mercado?: Mercado;
  /** Zona fiscal: en Canarias se paga IGIC y en Ceuta y Melilla, IPSI, en lugar del IVA. */
  zona?: Zona;
  /** Descuento del bono social (solo se aplica a la PVPC). */
  bonoSocial?: { descuento: number; limiteAnualKwh: number } | null;
  /** Aplicar las promociones del primer año (descuentos temporales). Por defecto, no: se compara el precio estable. */
  promociones?: boolean;
  /** Autoconsumo: kWh vertidos a la red cada hora. Se compensan con el precio de excedentes de cada tarifa. */
  excedentes?: Lectura[] | null;
  /** Autoconsumo: usar la batería virtual en las tarifas que la tienen. */
  bateriaVirtual?: boolean;
}

export type Zona = "peninsula" | "canarias" | "ceuta_melilla";

/**
 * Impuesto indirecto según la zona [verificar en cada momento]:
 * IGIC 0 % para suministros domésticos de hasta 10 kW (3 % por encima); IPSI 1 % en Ceuta y Melilla.
 */
export function impuestoZona(zona: Zona | undefined, ivaPeninsula: number, potencias: Potencias): number {
  if (zona === "canarias") return Math.max(potencias.p1, potencias.p2) <= 10 ? 0 : 0.03;
  if (zona === "ceuta_melilla") return 0.01;
  return ivaPeninsula;
}

/** IVA de ese día para esa potencia: el reducido puede tener un límite de kW. */
function ivaPara(iva: Regulados["iva"][number], potencias: Potencias): number {
  const fuera = iva.potencia_max_kw !== undefined && Math.max(potencias.p1, potencias.p2) > iva.potencia_max_kw;
  return fuera ? (iva.valor_resto ?? iva.valor) : iva.valor;
}

export interface Factura {
  tarifaId: string;
  desde: string;
  hasta: string;
  dias: number;
  kwh: number;
  kwhPorPeriodo: Record<PeriodoEnergia, number>;
  potencia: number;
  energia: number;
  cuotaFija: number;
  /** Servicios obligatorios (sin IVA) */
  servicios: number;
  bonoSocial: number;
  iee: number;
  alquiler: number;
  baseIva: number;
  iva: number;
  /** Promociones del primer año descontadas (€, impuestos incluidos); 0 si no se aplican. */
  promociones: number;
  /** Descuento del bono social aplicado (sin impuestos) */
  descuentoBonoSocial: number;
  /** kWh vertidos a la red en el periodo (0 sin autoconsumo) */
  excedentesKwh: number;
  /** Compensación de excedentes descontada de la energía (sin impuestos) */
  compensacion: number;
  /** Saldo de la batería virtual descontado del total */
  bateria: number;
  /** Hay excedentes pero la tarifa no publica cuánto paga por ellos: calculada sin compensación. */
  excedentesSinPrecio: boolean;
  total: number;
  /** Horas sin precio PVPC que se han valorado con la media del periodo. */
  horasSinPrecio: number;
  /** Lo que baja la energía por el descuento a ciertas horas (sin impuestos); ya está restado de `energia`. */
  descuentoHoras: number;
  /** kWh consumidos en esas horas */
  kwhConDescuento: number;
  avisos: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function agruparPorDia(lecturas: Lectura[]): Map<string, Lectura[]> {
  const dias = new Map<string, Lectura[]>();
  for (const l of lecturas) {
    const lista = dias.get(l.fecha);
    if (lista) lista.push(l);
    else dias.set(l.fecha, [l]);
  }
  return dias;
}

export function rango(lecturas: Lectura[]): { desde: string; hasta: string } {
  let desde = lecturas[0].fecha;
  let hasta = lecturas[0].fecha;
  for (const l of lecturas) {
    if (l.fecha < desde) desde = l.fecha;
    if (l.fecha > hasta) hasta = l.fecha;
  }
  return { desde, hasta };
}

/** Un día del periodo con todo lo que no depende de la tarifa: periodos de cada hora y valores regulados. */
interface DiaPreparado {
  fecha: string;
  lecturas: Lectura[];
  /** Periodo de energía de cada lectura, en el mismo orden */
  periodos: PeriodoEnergia[];
  kwh: number;
  potenciaPvpc: { valor: { p1: number; p2: number }; exacto: boolean };
  bono: number;
  iee: { valor: number; minimo_eur_mwh: number };
  alquiler: number;
  iva: Regulados["iva"][number];
  /** Todos los impuestos y costes regulados tienen valor vigente ese día */
  exacto: boolean;
  indexada: ReguladosIndexada;
}

/** Parte común a todas las tarifas. Comparar 100 tarifas de un año sin esto repetiría 100 veces el mismo trabajo. */
export interface Preparado {
  desde: string;
  hasta: string;
  dias: DiaPreparado[];
  kwhPorPeriodo: Record<PeriodoEnergia, number>;
  mediaPvpc: number;
  mercado: MercadoPreparado | null;
  excedentes: Map<string, Lectura[]> | null;
}

export function prepararCalculo(lecturas: Lectura[], ctx: Contexto): Preparado {
  if (lecturas.length === 0) throw new Error("No hay lecturas de consumo");
  const { desde, hasta } = rango(lecturas);
  const porDia = agruparPorDia(lecturas);
  const kwhPorPeriodo: Record<PeriodoEnergia, number> = { 1: 0, 2: 0, 3: 0 };
  const n = diasEntre(desde, hasta);
  const dias: DiaPreparado[] = [];
  for (let i = 0; i < n; i++) {
    const fecha = sumarDias(desde, i);
    const delDia = porDia.get(fecha) ?? [];
    // El periodo solo depende del día y de la hora: se calcula una vez por hora.
    const porHora = delDia.length ? Array.from({ length: 24 }, (_, h) => periodoEnergia(fecha, h, ctx.festivos)) : [];
    const periodos: PeriodoEnergia[] = [];
    let kwh = 0;
    for (const l of delDia) {
      const p = porHora[l.hora] ?? periodoEnergia(fecha, l.hora, ctx.festivos);
      periodos.push(p);
      kwhPorPeriodo[p] += l.kwh;
      kwh += l.kwh;
    }
    const bono = vigenteEn(ctx.regulados.bono_social_eur_dia, fecha);
    const iee = vigenteEn(ctx.regulados.iee, fecha);
    const alquiler = vigenteEn(ctx.regulados.alquiler_contador_eur_dia, fecha);
    const iva = vigenteEn(ctx.regulados.iva, fecha);
    dias.push({
      fecha, lecturas: delDia, periodos, kwh,
      potenciaPvpc: vigenteEn(ctx.regulados.pvpc_potencia_eur_kw_dia, fecha),
      bono: bono.valor.valor, iee: iee.valor, alquiler: alquiler.valor.valor, iva: iva.valor,
      exacto: bono.exacto && iee.exacto && alquiler.exacto && iva.exacto,
      indexada: reguladosIndexada(fecha, ctx.regulados),
    });
  }
  // Media PVPC disponible, para rellenar huecos de forma explícita.
  let suma = 0;
  let horas = 0;
  for (const dia of Object.values(ctx.pvpc ?? {})) for (const x of dia) if (Number.isFinite(x)) { suma += x; horas++; }
  return {
    desde, hasta, dias, kwhPorPeriodo,
    mediaPvpc: horas ? suma / horas : 0,
    mercado: ctx.mercado ? prepararMercado(ctx.mercado) : null,
    excedentes: ctx.excedentes?.length ? agruparPorDia(ctx.excedentes) : null,
  };
}

/**
 * Calcula la factura de `lecturas` con `tarifa`.
 * Los regulados (IVA, IEE, bono social, alquiler) se aplican día a día con el valor vigente en cada fecha.
 * `previo`: lo común a todas las tarifas (prepararCalculo), para no repetirlo al comparar muchas.
 */
export function calcularFactura(lecturas: Lectura[], tarifa: Tarifa, potencias: Potencias, ctx: Contexto, previo: Preparado = prepararCalculo(lecturas, ctx)): Factura {
  const { desde, hasta, mediaPvpc } = previo;
  const dias = previo.dias.length;
  const avisos = new Set<string>();

  if (tarifa.tipo === "pvpc" && !ctx.pvpc) throw new Error("Faltan los precios PVPC para calcular esta tarifa");
  const mercado = tarifa.tipo === "indexada" ? previo.mercado : null;
  if (tarifa.tipo === "indexada" && (!mercado || !tarifa.indexada)) throw new Error("Faltan los precios de mercado para calcular esta tarifa indexada");
  let horasSinAjuste = 0;

  const kwhPorPeriodo = { ...previo.kwhPorPeriodo };
  let servicios = 0;
  let kwh = 0, potencia = 0, energia = 0, cuotaFija = 0, bonoSocial = 0, iee = 0, alquiler = 0, iva = 0;
  let horasSinPrecio = 0;
  const descuento = ctx.promociones ? tarifa.info?.descuento_energia ?? null : null;
  const diasDescuento = descuento ? descuento.meses * 30.44 : 0;
  const cobraBono = !tarifa.info?.incluye_bono_social;
  const bonoSocial_ = tarifa.tipo === "pvpc" && ctx.bonoSocial ? ctx.bonoSocial : null;
  let descuentoBonoSocial = 0;
  const porHoras = tarifa.descuento_horas;
  let descuentoHoras = 0;
  let kwhConDescuento = 0;
  /** Coste de una lectura a su precio, con el descuento de esa hora si lo hay. */
  const coste = (l: Lectura, precio: number) => {
    const c = l.kwh * precio;
    if (!porHoras || l.hora < porHoras.desde || l.hora >= porHoras.hasta) return c;
    kwhConDescuento += l.kwh;
    descuentoHoras += c * porHoras.pct;
    return c * (1 - porHoras.pct);
  };

  // Autoconsumo: valor de los excedentes y energía de cada mes, para aplicar el tope mensual al final.
  const exc = previo.excedentes;
  const precioExc = exc ? precioExcedentes(tarifa) : null;
  const mercadoExc = precioExc?.tipo === "mercado" ? previo.mercado : null;
  let excedentesKwh = 0;
  const meses = new Map<string, { energia: number; valor: number; iee: number; iva: number; total: number }>();

  const cuotaDia = (tarifa.cuota_fija_mes * 12) / 365;
  const servicioDia = ((tarifa.servicio_mes ?? 0) * 12) / 365;

  for (let i = 0; i < dias; i++) {
    const dia = previo.dias[i];
    const { fecha, lecturas: lecturasDia, periodos, kwh: kwhDia } = dia;

    let energiaDia = 0;
    if (tarifa.tipo === "pvpc") {
      const precios = ctx.pvpc![fecha];
      for (const l of lecturasDia) {
        const precio = precios?.[l.hora];
        if (precio === undefined || !Number.isFinite(precio)) {
          horasSinPrecio++;
          energiaDia += coste(l, mediaPvpc);
        } else {
          energiaDia += coste(l, precio);
        }
      }
    } else if (tarifa.tipo === "indexada") {
      for (let j = 0; j < lecturasDia.length; j++) {
        const h = precioIndexado(fecha, lecturasDia[j].hora, periodos[j], tarifa.indexada!, mercado!, ctx.regulados, dia.indexada);
        if (h.sinSpot) horasSinPrecio++;
        if (h.sinAjuste) horasSinAjuste++;
        energiaDia += coste(lecturasDia[j], h.precio);
      }
    } else {
      const { p1, p2, p3 } = tarifa.energia!;
      for (let j = 0; j < lecturasDia.length; j++) {
        const p = periodos[j];
        energiaDia += coste(lecturasDia[j], p === 1 ? p1 : p === 2 ? p2 : p3);
      }
    }
    kwh += kwhDia;
    if (descuento && i < diasDescuento) energiaDia *= 1 - descuento.pct;

    let valorExcDia = 0;
    for (const l of exc?.get(fecha) ?? []) {
      excedentesKwh += l.kwh;
      if (precioExc?.tipo === "fijo") valorExcDia += l.kwh * precioExc.eurKwh;
      else if (mercadoExc) {
        const spot = mercadoExc.spot[fecha]?.[l.hora];
        valorExcDia += l.kwh * Math.max(0, spot != null && Number.isFinite(spot) ? spot : mercadoExc.mediaSpot);
      }
    }

    const precioPot = tarifa.tipo === "pvpc"
      ? dia.potenciaPvpc
      : { valor: tarifa.potencia!, exacto: true };
    if (!precioPot.exacto) avisos.add("Hay días sin precio de potencia PVPC vigente; se ha usado el más cercano.");
    const potenciaDia = potencias.p1 * precioPot.valor.p1 + potencias.p2 * precioPot.valor.p2;
    let descuentoDia = 0;
    if (!dia.exacto) {
      avisos.add("Parte del periodo queda fuera de las fechas de impuestos que tenemos; se han usado los valores más cercanos.");
    }

    const bonoDia = cobraBono ? dia.bono : 0;
    // Bono social: descuento sobre la potencia y la energía de los kWh dentro del límite (prorrateado por día).
    if (bonoSocial_ && kwhDia > 0) {
      const dentro = Math.min(1, bonoSocial_.limiteAnualKwh / 365 / kwhDia);
      const d = bonoSocial_.descuento * (potenciaDia + energiaDia * dentro);
      descuentoBonoSocial += d;
      descuentoDia = d;
    }
    const ieeDia = Math.max(
      dia.iee.valor * (potenciaDia + energiaDia - descuentoDia + bonoDia),
      (kwhDia / 1000) * dia.iee.minimo_eur_mwh,
    );
    const baseDia = potenciaDia + energiaDia - descuentoDia + cuotaDia + bonoDia + ieeDia + dia.alquiler + servicioDia;

    potencia += potenciaDia;
    energia += energiaDia;
    cuotaFija += cuotaDia;
    servicios += servicioDia;
    bonoSocial += bonoDia;
    iee += ieeDia;
    alquiler += dia.alquiler;
    const ivaDia = impuestoZona(ctx.zona, ivaPara(dia.iva, potencias), potencias);
    iva += baseDia * ivaDia;
    if (exc) {
      const m = meses.get(fecha.slice(0, 7)) ?? { energia: 0, valor: 0, iee: 0, iva: 0, total: 0 };
      m.energia += energiaDia;
      m.valor += valorExcDia;
      m.iee = dia.iee.valor;
      m.iva = ivaDia;
      m.total += baseDia * (1 + ivaDia);
      meses.set(fecha.slice(0, 7), m);
    }
  }

  // Compensación: cada mes, como mucho el término de energía; rebaja también el impuesto eléctrico y el IVA.
  let compensacion = 0;
  let topeAlcanzado = false;
  /** Lo que queda por pagar cada mes y lo que no ha cabido en el tope */
  const trasTope: { pagar: number; sobra: number }[] = [];
  for (const m of meses.values()) {
    const c = Math.min(m.valor, m.energia);
    if (m.valor > m.energia + 0.005) topeAlcanzado = true;
    const menosIee = m.iee * c;
    compensacion += c;
    iee -= menosIee;
    iva -= (c + menosIee) * m.iva;
    trasTope.push({ pagar: m.total - (c + menosIee) * (1 + m.iva), sobra: m.valor - c });
  }
  const conBateria = Boolean(ctx.bateriaVirtual && tarifa.bateria_virtual && topeAlcanzado);
  const bateria = conBateria ? usarBateria(trasTope, dias >= 330) : { usado: 0, saldo: 0 };
  const excedentesSinPrecio = Boolean(exc) && excedentesKwh > 0 && (!precioExc || (precioExc.tipo === "mercado" && !mercadoExc));
  if (excedentesSinPrecio) avisos.add("No publica cuánto paga por los excedentes: calculada sin compensación. Pregúntalo antes de contratar.");
  else if (compensacion > 0) {
    avisos.add(precioExc?.tipo === "mercado"
      ? `Compensa ${r2(excedentesKwh)} kWh de excedentes al precio del mercado diario de cada hora (aproximación del precio de la PVPC).`
      : `Compensa ${r2(excedentesKwh)} kWh de excedentes a ${precioExc?.tipo === "fijo" ? precioExc.eurKwh.toFixed(3).replace(".", ",") : "?"} €/kWh.`);
    if (conBateria) avisos.add(`Con su batería virtual: lo que no cabe en la factura del mes se guarda y baja el total de las siguientes (${r2(bateria.usado)} € en este periodo${bateria.saldo >= 1 ? `; al final quedan ${r2(bateria.saldo)} € de saldo` : ""}).`);
    else if (topeAlcanzado) avisos.add("Algún mes los excedentes valían más que la energía consumida: lo que sobra no se compensa (una batería virtual lo aprovecharía).");
  }

  if (horasSinPrecio > 0) {
    avisos.add(`${horasSinPrecio} horas sin precio ${tarifa.tipo === "indexada" ? "de mercado" : "PVPC"} publicado se han valorado con el precio medio.`);
  }
  if (horasSinAjuste > 0) avisos.add("Para el mes en curso aún no hay costes de ajuste publicados: se ha usado la media de los meses anteriores.");
  if (tarifa.tipo === "indexada" && tarifa.indexada?.formula !== "oficial") {
    avisos.add(tarifa.indexada?.formula === "terceros" ? "Fórmula publicada por un comparador, no por la comercializadora: cálculo aproximado." : "La comercializadora no publica la fórmula completa: calculado como coste de mercado más su cuota.");
  }
  const huecos = dias * 24 - lecturas.length;
  if (huecos > 24) avisos.add(`Al fichero le faltan unas ${huecos} horas de consumo: el total puede quedarse corto.`);

  const baseIva = potencia + energia - compensacion - descuentoBonoSocial + cuotaFija + bonoSocial + iee + alquiler + servicios;
  if (descuentoBonoSocial) avisos.add(`Incluye ${r2(descuentoBonoSocial)} € de descuento del bono social (${Math.round(bonoSocial_!.descuento * 1000) / 10} % hasta ${bonoSocial_!.limiteAnualKwh} kWh al año).`);
  if (ctx.zona === "canarias") avisos.add("Canarias: IGIC en lugar de IVA.");
  if (ctx.zona === "ceuta_melilla") avisos.add("Ceuta y Melilla: IPSI en lugar de IVA. Los horarios de los periodos son distintos y aquí usamos los peninsulares.");
  if (tarifa.info?.servicio_sin_precio) avisos.add("Exige contratar un servicio cuyo precio no se publica: el total real será mayor.");
  // Promoción global del primer año que da la CNMC: se reparte por días (máximo un año).
  const promociones = ctx.promociones && tarifa.info?.promo_primer_anio_eur ? (tarifa.info.promo_primer_anio_eur * Math.min(dias, 365)) / 365 : 0;
  if (descuento) avisos.add(`Incluye el ${Math.round(descuento.pct * 100)} % de descuento en la energía durante ${descuento.meses} meses.`);
  if (porHoras) avisos.add(`Incluye tu descuento del ${Math.round(porHoras.pct * 100)} % en la energía de ${porHoras.desde} a ${porHoras.hasta} h.`);
  if (promociones) avisos.add(`Incluye ${r2(promociones)} € de promoción del primer año.`);
  if (tarifa.info?.horario_propio) avisos.add("Esta tarifa tiene horas baratas elegidas por el cliente: el cálculo con los periodos 2.0TD es aproximado.");
  return {
    tarifaId: tarifa.id,
    desde,
    hasta,
    dias,
    kwh,
    kwhPorPeriodo,
    potencia: r2(potencia),
    energia: r2(energia),
    cuotaFija: r2(cuotaFija),
    servicios: r2(servicios),
    bonoSocial: r2(bonoSocial),
    iee: r2(iee),
    alquiler: r2(alquiler),
    baseIva: r2(baseIva),
    iva: r2(iva),
    promociones: r2(promociones),
    descuentoBonoSocial: r2(descuentoBonoSocial),
    excedentesKwh: r2(excedentesKwh),
    compensacion: r2(compensacion),
    bateria: r2(bateria.usado),
    excedentesSinPrecio,
    total: r2(baseIva + iva - promociones - bateria.usado),
    horasSinPrecio,
    descuentoHoras: r2(descuentoHoras),
    kwhConDescuento,
    avisos: [...avisos],
  };
}

/**
 * Batería virtual: lo que sobra un mes baja el total de los siguientes, sin dejar ninguna factura en negativo.
 * Con un año entero se empieza con el saldo del año anterior, para que el resultado no dependa del mes en que empiezan los datos.
 */
function usarBateria(meses: { pagar: number; sobra: number }[], anioEntero: boolean): { usado: number; saldo: number } {
  const pasada = (saldo: number) => {
    let usado = 0;
    for (const m of meses) {
      const u = Math.min(saldo, Math.max(0, m.pagar));
      usado += u;
      saldo += m.sobra - u;
    }
    return { usado, saldo };
  };
  const primera = pasada(0);
  return anioEntero ? pasada(primera.saldo) : primera;
}

/** Días desde la última comprobación; null si nunca se comprobó. */
export function diasSinComprobar(tarifa: Tarifa, hoy: string): number | null {
  if (!tarifa.fecha_comprobacion) return null;
  return diasEntre(tarifa.fecha_comprobacion, hoy) - 1;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/**
 * ¿Ha pasado la fecha de la oferta? Las copiadas a mano dicen «hasta el 31/12/2026» y la CNMC, «hasta 31-dic-2026».
 * Las de la CNMC solo llegan a caducar aquí si su catálogo lleva días sin publicarse (scripts/controlar-catalogo.mjs).
 */
function caducada(tarifa: Tarifa, hoy: string): boolean {
  const f = /hasta (?:el )?(\d{1,2})[/-](\d{2}|[a-z]{3,4})[/-](\d{4})/i.exec(tarifa.info?.validez ?? "");
  if (!f) return false;
  const mes = /\d/.test(f[2]!) ? Number(f[2]) : MESES.indexOf(f[2]!.slice(0, 3).toLowerCase()) + 1;
  return mes > 0 && `${f[3]}-${String(mes).padStart(2, "0")}-${f[1]!.padStart(2, "0")}` < hoy;
}

/** "Por revisar": sin comprobar, caducada, con más de 45 días o, si se lee cada día, con más de 7 sin poder leerla. */
export function porRevisar(tarifa: Tarifa, hoy: string): boolean {
  const d = diasSinComprobar(tarifa, hoy);
  return d === null || d > (tarifa.lectura_diaria ? 7 : 45) || caducada(tarifa, hoy);
}

export interface Comparacion {
  tarifa: Tarifa;
  factura: Factura;
  porRevisar: boolean;
  /** El total no incluye algún coste obligatorio sin precio publicado. */
  incompleta: boolean;
}

/**
 * Calcula todas las tarifas y las ordena SOLO por precio.
 * Las tarifas "por revisar" (y, con autoconsumo, las que no publican el precio de los excedentes)
 * van detrás de las comprobadas para que nunca aparezcan las primeras,
 * pero la comisión nunca influye en el orden.
 */
export function compararTarifas(
  lecturas: Lectura[],
  tarifas: Tarifa[],
  potencias: Potencias,
  ctx: Contexto,
  hoy: string,
): Comparacion[] {
  const resultados: Comparacion[] = [];
  const previo = prepararCalculo(lecturas, ctx);
  for (const tarifa of tarifas) {
    if (tarifa.tipo === "pvpc" && !ctx.pvpc) continue;
    if (tarifa.tipo === "indexada" && !ctx.mercado) continue;
    resultados.push({
      tarifa,
      factura: calcularFactura(lecturas, tarifa, potencias, ctx, previo),
      porRevisar: porRevisar(tarifa, hoy),
      incompleta: Boolean(tarifa.info?.servicio_sin_precio),
    });
  }
  // Con autoconsumo, las que no publican cuánto pagan por los excedentes también van detrás.
  const detras = (c: Comparacion) => Number((c.porRevisar && c.tarifa.tipo !== "pvpc") || c.incompleta || c.factura.excedentesSinPrecio);
  return resultados.sort((a, b) => detras(a) - detras(b) || a.factura.total - b.factura.total);
}

// Tabla de ranking de tarifas. Funciones puras que devuelven HTML, para usarlas igual en el build
// (página /tarifas/) y en el navegador (comparador). Accesible: el color nunca es la única señal.

import type { Comparacion, Factura, Tarifa } from "@lst/tarifa";
import { eur2, eur, num, fechaCorta } from "./formato";
import { usoDe, zonasTexto } from "./uso";
import logos from "../../../../data/logos.json";

export interface Fila extends Comparacion {
  /** Total extrapolado a un año (365 días) */
  anual: number;
  /** Media mensual (30,4 días) */
  mensual: number;
  /** Precio medio que pagas por kWh, todo incluido */
  eurKwh: number;
  /** Otros conceptos: bono social, impuesto eléctrico, alquiler, cuota, IVA y promociones */
  otros: number;
  /** Diferencia anual con la referencia (tu tarifa o la más barata); positivo = más cara */
  dif: number;
  /** Puesto en el ranking completo (si se muestra una parte) */
  pos?: number;
}

export type ColumnaOrden = "total" | "potencia" | "energia" | "otros" | "eurKwh" | "nombre" | "fecha";

export interface OpcionesTabla {
  idActual?: string | null;
  /** Texto de la referencia de la diferencia: "tu tarifa" o "la más barata" */
  referencia: string;
  orden: ColumnaOrden;
  asc: boolean;
  abiertas?: ReadonlySet<string>;
  hoy: string;
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

// ---------- Nombres de comercializadora ----------

const MARCAS: [RegExp, string][] = [
  [/DOMESTICA GAS Y ELECTRICIDAD/i, "Visalia"],
  [/^ENDESA/i, "Endesa"],
  [/^REPSOL/i, "Repsol"],
  [/^OCTOPUS/i, "Octopus Energy"],
  [/ENI PLENITUDE/i, "Plenitude"],
  [/CIDE HCENERG/i, "CHC Energía"],
  [/ENERGYA VM/i, "Energya VM"],
  [/ENERGYASSET/i, "EnergyAsset"],
  [/FENIE/i, "Fenie Energía"],
  [/NEXUS/i, "Nexus Energía"],
  [/GESTERNOVA/i, "Gesternova"],
  [/ESTABANELL/i, "Estabanell"],
  [/HIDROELECTRICA DE SILLEDA/i, "Hidroeléctrica de Silleda"],
  [/^MET ENERG/i, "MET Energía"],
  [/AGRI-ENERG/i, "Agri-Energía"],
  [/INER ENERGIA CASTILLA/i, "Iner Castilla-La Mancha"],
  [/INER EUSKADI/i, "Iner Euskadi"],
  [/ENERGIA NUFRI/i, "Energía Nufri"],
  [/MASNORTE/i, "Masnorte"],
  [/ADX RENOVABLES/i, "ADX Renovables"],
  [/BIROU GAS/i, "Birou Gas"],
  [/CATGAS/i, "Catgas Energía"],
  [/CORPORACI[OÓ]N ALIMENTARIA GUISSONA/i, "Guissona (bonÀrea)"],
  [/ELEK COMERCIALIZADORA/i, "Elek"],
  [/NOBE SOLUCIONES/i, "Nobe Energía"],
  [/QUANTUM LUX/i, "Quantum Lux"],
  [/^niba$/i, "niba"],
  [/^IBERDROLA/i, "Iberdrola"],
  [/^NATURGY/i, "Naturgy"],
  [/^TELECOR/i, "Energía El Corte Inglés"],
  [/ELECTRICIDAD ELEIA/i, "Eleia Energía"],
  [/^DISA ENERG/i, "DISA"],
  [/ENERXIA GALEGA MAIS/i, "Máis Enerxía"],
  [/^AUDAX/i, "Audax"],
  [/LUMISA/i, "Lumisa"],
  [/Comercializadora de referencia/i, "Tarifa regulada"],
];

/** Nombre comercial corto: "DOMESTICA GAS Y ELECTRICIDAD SLU" → "Visalia". */
export function marca(comercializadora: string): string {
  for (const [re, nombre] of MARCAS) if (re.test(comercializadora)) return nombre;
  const limpio = comercializadora.replace(/,?\s*\b(S\.?A\.?U?\.?|S\.?L\.?U?\.?|SLU|SAU)\s*$/i, "").trim();
  return limpio === limpio.toUpperCase() ? limpio.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()) : limpio;
}

const iniciales = (s: string) =>
  s.replace(/\(.*\)/, "").split(/[\s-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

const dominio = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase();
const LOGOS = logos as Record<string, string>;
// La PVPC no es de una marca: un rayo propio.
const RAYO = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>`;

/** Logo de la comercializadora (descargado con scripts/logos.mjs) o sus iniciales. */
export function logoHtml(t: Tarifa): string {
  if (t.tipo === "pvpc") return `<span class="rk-logo rk-logo--pvpc" aria-hidden="true">${RAYO}</span>`;
  const src = LOGOS[dominio(t.url_contratar || t.url_fuente || "")];
  return src
    ? `<span class="rk-logo rk-logo--img" aria-hidden="true"><img src="${src}" alt="Logo de ${esc(marca(t.comercializadora))}" width="40" height="40" loading="lazy" decoding="async" /></span>`
    : `<span class="rk-logo" aria-hidden="true">${esc(iniciales(marca(t.comercializadora)))}</span>`;
}

/** Logo grande para las tarjetas de compañías (o sus iniciales si no tenemos logo). */
// Logotipos apaisados (texto): en las tarjetas se muestran a lo ancho en lugar de en un cuadrado.
const LOGOS_ANCHOS: Record<string, [number, number]> = { "masnorte.es": [150, 25] };

export function logoGrande(t: Tarifa): string {
  const m = marca(t.comercializadora);
  const d = dominio(t.url_contratar || t.url_fuente || "");
  const src = LOGOS[d];
  const ancho = LOGOS_ANCHOS[d];
  if (src && ancho) return `<img class="logo-grande logo-grande--ancho" src="${src}" alt="Logo de ${esc(m)}" width="${ancho[0]}" height="${ancho[1]}" loading="lazy" decoding="async" />`;
  return src
    ? `<img class="logo-grande" src="${src}" alt="Logo de ${esc(m)}" width="56" height="56" loading="lazy" decoding="async" />`
    : `<span class="logo-grande logo-grande--txt" aria-hidden="true">${esc(iniciales(m))}</span>`;
}

// ---------- Direcciones de las fichas (también se usan en el navegador: sin datos del catálogo) ----------

export const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\+/g, " mas ") // «Benefíciate» y «Benefíciate +» son dos tarifas
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const slugMarca = (m: string) => slug(m.replace(/\(.*?\)/g, ""));
export const slugTarifa = (t: Tarifa) => slug(`${marca(t.comercializadora)} ${nombrePlan(t.nombre)}`).slice(0, 70).replace(/-$/, "");
// La PVPC no tiene ficha propia (es la regulada): se enlaza a su guía. Las tarifas escritas por el usuario, a ninguna.
export const urlTarifa = (t: Tarifa) => (t.tipo === "pvpc" ? "/guias/pvpc-o-mercado-libre/" : `/tarifas/${slugTarifa(t)}/`);
export const urlMarca = (m: string) => `/comercializadoras/${slugMarca(m)}/`;
const conFicha = (t: Tarifa) => !["otra", "tuya"].includes(t.id);

/** Nombre del plan en un formato legible (muchos vienen en mayúsculas). */
export function nombrePlan(bruto: string): string {
  const nombre = bruto.replace(/\s+/g, " ").trim();
  const letras = nombre.replace(/[^\p{L}]/gu, "");
  if (letras && letras === letras.toUpperCase() && letras.length > 4) {
    return nombre.toLowerCase().replace(/(^|[\s(-])\p{L}/gu, (m) => m.toUpperCase()).replace(/\b(\d)\.0td\b/gi, "$1.0TD").replace(/\bTd\b/g, "TD");
  }
  return nombre;
}

// ---------- Cálculo de filas ----------

export function aFilas(lista: Comparacion[], idActual?: string | null): Fila[] {
  // Referencia: tu tarifa o, si no, la más barata con el precio completo y comprobado.
  const fiable = (c: Comparacion) => !c.incompleta && !c.factura.excedentesSinPrecio && !(c.porRevisar && c.tarifa.tipo !== "pvpc");
  const candidatas = lista.filter(fiable).length ? lista.filter(fiable) : lista;
  const ref = (idActual && lista.find((c) => c.tarifa.id === idActual)) || [...candidatas].sort((a, b) => a.factura.total - b.factura.total)[0];
  return lista.map((c) => {
    const f = c.factura;
    const anual = (f.total / f.dias) * 365;
    const anualRef = ref ? (ref.factura.total / ref.factura.dias) * 365 : anual;
    return {
      ...c,
      anual,
      mensual: (f.total / f.dias) * 30.4,
      eurKwh: f.kwh > 0 ? f.total / f.kwh : 0,
      otros: f.total - f.potencia - (f.energia - f.compensacion),
      dif: anual - anualRef,
    };
  });
}

export function ordenar(filas: Fila[], col: ColumnaOrden, asc: boolean): Fila[] {
  const v = (x: Fila): number | string => {
    switch (col) {
      case "potencia": return x.factura.potencia;
      case "energia": return x.factura.energia;
      case "otros": return x.otros;
      case "eurKwh": return x.eurKwh;
      case "nombre": return `${marca(x.tarifa.comercializadora)} ${x.tarifa.nombre}`.toLowerCase();
      case "fecha": return x.tarifa.fecha_comprobacion ?? "";
      default: return x.factura.total;
    }
  };
  const s = asc ? 1 : -1;
  // Por precio, las que tienen el precio por revisar o incompleto siempre van detrás.
  const detras = (x: Fila) => Number((x.porRevisar && x.tarifa.tipo !== "pvpc") || x.incompleta || x.factura.excedentesSinPrecio);
  return [...filas].sort((a, b) => {
    if (col === "total") {
      const d = detras(a) - detras(b);
      if (d) return d;
    }
    const va = v(a), vb = v(b);
    const c = typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
    return c * s || a.factura.total - b.factura.total;
  });
}

// ---------- HTML ----------

function tipoTexto(t: Tarifa): string {
  if (t.tipo === "pvpc") return "Regulada (PVPC)";
  if (t.tipo === "indexada") return "Indexada al mercado";
  if (t.tipo === "fijo") return "Precio único";
  return "3 periodos";
}

function precios(t: Tarifa, f?: Factura): string {
  if (t.tipo === "indexada" && t.potencia) {
    const media = f && f.kwh > 0 ? `media ${num(f.energia / f.kwh, 4)} €/kWh` : "precio hora a hora";
    return `<span class="rk-mini"><span title="Precio medio de la energía con tu consumo">Mercado: ${media}</span><span title="Potencia €/kW y día: P1 · P2">${num(t.potencia.p1, 6)} · ${num(t.potencia.p2, 6)} <abbr title="euros por kW y día">€/kW·día</abbr></span>${t.cuota_fija_mes ? `<span>+ ${eur2(t.cuota_fija_mes)}/mes</span>` : ""}</span>`;
  }
  if (t.tipo === "pvpc" || !t.energia || !t.potencia) return `<span class="rk-mini">Precio hora a hora</span>`;
  const e = t.energia;
  const en = t.tipo === "fijo" ? `${num(e.p1, 4)}` : `${num(e.p1, 4)} · ${num(e.p2, 4)} · ${num(e.p3, 4)}`;
  return `<span class="rk-mini"><span title="Energía €/kWh${t.tipo === "fijo" ? "" : ": punta · llano · valle"}">${en} <abbr title="euros por kWh">€/kWh</abbr></span><span title="Potencia €/kW y día: P1 · P2">${num(t.potencia.p1, 6)} · ${num(t.potencia.p2, 6)} <abbr title="euros por kW y día">€/kW·día</abbr></span></span>`;
}

export function insignias(t: Tarifa, porRevisar: boolean, esActual: boolean, incompleta = false, sinPrecioExcedentes = false): string {
  const i = t.info ?? {};
  const b: string[] = [];
  if (esActual) b.push(`<span class="pill pill--canopy">Tu tarifa</span>`);
  if (porRevisar && t.tipo !== "pvpc" && t.id !== "otra") b.push(`<span class="pill pill--aviso">Por revisar</span>`);
  if (incompleta) b.push(`<span class="pill pill--aviso">Servicio sin precio publicado</span>`);
  if (sinPrecioExcedentes) b.push(`<span class="pill pill--aviso">Sin precio de excedentes</span>`);
  if (t.comision) b.push(`<span class="pill pill--aviso">Enlace con comisión</span>`);
  if (t.permanencia_meses > 0) b.push(`<span class="pill">Permanencia</span>`);
  if (t.servicios_obligatorios.length || i.servicios_adicionales) b.push(`<span class="pill">Con servicios</span>`);
  if (i.descuento_energia || i.promo_primer_anio_eur) b.push(`<span class="pill pill--barata">Promo 1.er año</span>`);
  if (i.horario_propio) b.push(`<span class="pill pill--aviso">Horario propio</span>`);
  if (t.indexada && t.indexada.formula !== "oficial") b.push(`<span class="pill pill--aviso">Fórmula aproximada</span>`);
  const uso = usoDe(t);
  if (uso === "negocio") b.push(`<span class="pill pill--aviso">Solo negocios</span>`);
  if (uso === "requisitos") b.push(`<span class="pill pill--aviso">Plazas o requisitos</span>`);
  if (i.solo_en) b.push(`<span class="pill pill--aviso">Solo en ${zonasTexto(i.solo_en)}</span>`);
  if (i.verde) b.push(`<span class="pill">100 % renovable</span>`);
  return b.join("");
}

function difHtml(f: Fila, esActual: boolean, referencia: string): string {
  if (esActual) return `<span class="rk-ref">Referencia</span>`;
  if (Math.abs(f.dif) < 0.5) return `<span class="rk-ref">${referencia === "la más barata" ? "La más barata" : `Igual que ${referencia}`}</span>`;
  const mas = f.dif > 0;
  return `<span class="rk-dif ${mas ? "rk-dif--mas" : "rk-dif--menos"}"><span class="rk-dif__t">${mas ? "Más cara" : "Más barata"}</span> <strong>${eur(Math.abs(f.dif))}</strong>/año <span class="rk-mini">${eur2(Math.abs(f.dif) / 12)}/mes</span></span>`;
}

function desglose(f: Factura): string {
  const fila = (t: string, v: number) => `<tr><th scope="row">${t}</th><td class="r num">${eur2(v)}</td></tr>`;
  return `<table class="desglose"><caption class="sr-only">Desglose de la factura</caption><tbody>
    ${fila("Potencia", f.potencia)}
    ${fila("Energía", f.energia)}
    ${f.compensacion ? fila(`Compensación de excedentes (${num(f.excedentesKwh)} kWh)`, -f.compensacion) : ""}
    ${f.cuotaFija ? fila("Cuota fija", f.cuotaFija) : ""}
    ${f.servicios ? fila("Servicios obligatorios", f.servicios) : ""}
    ${f.bonoSocial ? fila("Financiación del bono social", f.bonoSocial) : `<tr><th scope="row">Financiación del bono social</th><td class="r">incluida en el precio</td></tr>`}
    ${fila("Impuesto eléctrico", f.iee)}
    ${fila("Alquiler del contador", f.alquiler)}
    ${fila("IVA", f.iva)}
    ${f.bateria ? fila("Saldo de la batería virtual", -f.bateria) : ""}
    ${f.promociones ? fila("Promoción primer año", -f.promociones) : ""}
    <tr class="total"><th scope="row">Total (${f.dias} días, ${num(f.kwh)} kWh)</th><td class="r num">${eur2(f.total)}</td></tr>
  </tbody></table>`;
}

function condiciones(t: Tarifa): string {
  const i = t.info ?? {};
  const li: string[] = [];
  if (t.tipo !== "pvpc" && t.energia && t.potencia) {
    li.push(`<strong>Energía:</strong> ${t.tipo === "fijo" ? `${num(t.energia.p1, 6)} €/kWh las 24 horas` : `punta ${num(t.energia.p1, 6)}, llano ${num(t.energia.p2, 6)} y valle ${num(t.energia.p3, 6)} €/kWh`}.`);
    li.push(`<strong>Potencia:</strong> P1 ${num(t.potencia.p1, 6)} y P2 ${num(t.potencia.p2, 6)} €/kW·día (${num(t.potencia.p1 * 365, 2)} y ${num(t.potencia.p2 * 365, 2)} €/kW·año).`);
  }
  if (t.servicio_mes) li.push(`<strong>Servicio obligatorio:</strong> ${eur2(t.servicio_mes)} al mes sin IVA (incluido en el cálculo).`);
  if (t.info?.servicio_sin_precio) li.push(`<strong>Servicio obligatorio sin precio publicado:</strong> el total de la tabla no lo incluye, por eso va al final.`);
  if (t.indexada) {
    li.push(`<strong>Energía:</strong> precio del mercado mayorista hora a hora. Fórmula: ${esc(t.indexada.descripcion)}${t.indexada.url_formula ? ` <a href="${esc(t.indexada.url_formula)}" rel="noopener" target="_blank">${t.indexada.formula === "oficial" ? "Ver la fórmula oficial" : "Ver la fuente"}</a>` : ""}`);
    li.push(`<strong>Cómo lo calculamos:</strong> con el precio OMIE de cada hora, los costes de ajuste mensuales que publica Red Eléctrica, los coeficientes de pérdidas de la 2.0TD y los peajes y cargos vigentes. ${t.indexada.formula === "oficial" ? "Es una buena aproximación: la comercializadora liquida con datos horarios de ESIOS." : t.indexada.formula === "terceros" ? "La fórmula la publica un comparador, no la comercializadora: tómalo como aproximado." : "La comercializadora no publica la fórmula completa: tómalo como aproximado."}`);
    li.push(`<strong>Potencia:</strong> P1 ${num(t.potencia!.p1, 6)} y P2 ${num(t.potencia!.p2, 6)} €/kW·día.`);
  }
  if (t.cuota_fija_mes) li.push(`<strong>Cuota fija:</strong> ${eur2(t.cuota_fija_mes)} al mes.`);
  li.push(`<strong>Permanencia:</strong> ${t.permanencia_meses ? `sí${i.penalizacion ? `. ${esc(i.penalizacion)}` : ""}` : "no"}.`);
  if (t.servicios_obligatorios.length) li.push(`<strong>Servicios obligatorios:</strong> ${t.servicios_obligatorios.map(esc).join(", ")}.`);
  else if (i.servicios_adicionales) li.push(`<strong>Servicios adicionales:</strong> la oferta incluye o exige algún servicio (mantenimiento, asistencia…). Revisa la ficha.`);
  if (t.bateria_virtual?.url) {
    const b = t.bateria_virtual;
    li.push(`<strong>Batería virtual (con placas):</strong> guarda los excedentes que no caben en la factura y los descuenta del total de las siguientes. ${t.servicio_mes ? "Su cuota es el servicio obligatorio" : "Sin cuota"} y el saldo ${b.caduca_meses ? `caduca a los ${b.caduca_meses} meses` : "no caduca"}. <a href="${esc(b.url!)}" rel="noopener" target="_blank">Condiciones</a>${b.fecha ? `, comprobadas el ${fechaCorta(b.fecha)}` : ""}.`);
  }
  if (i.descuento_energia) li.push(`<strong>Promoción:</strong> ${Math.round(i.descuento_energia.pct * 100)} % de descuento en la energía durante ${i.descuento_energia.meses} meses.`);
  if (i.promo_primer_anio_eur) li.push(`<strong>Promoción:</strong> unos ${eur(i.promo_primer_anio_eur)} de ahorro el primer año según la CNMC.`);
  if (i.validez) li.push(`<strong>Validez:</strong> ${esc(i.validez)}.`);
  if (i.limitaciones) li.push(`<strong>Para quién:</strong> ${esc(i.limitaciones)}.`);
  if (i.solo_en) li.push(`<strong>Dónde:</strong> solo en ${zonasTexto(i.solo_en)}.`);
  if (i.potencia_min_kw) li.push(`<strong>Potencia mínima:</strong> ${num(i.potencia_min_kw)} kW.`);
  if (i.potencia_max_kw) li.push(`<strong>Potencia máxima:</strong> ${num(i.potencia_max_kw)} kW.`);
  if (i.consumo_max_kwh && i.consumo_max_kwh < 50000) li.push(`<strong>Consumo máximo:</strong> ${num(i.consumo_max_kwh)} kWh al año.`);
  if (i.consumo_min_kwh) li.push(`<strong>Consumo mínimo:</strong> ${num(i.consumo_min_kwh)} kWh al año.`);
  if (i.revision) li.push(`<strong>Revisión de precios:</strong> ${esc(i.revision)}.`);
  if (i.contratacion) {
    const c = [i.contratacion.internet && "internet", i.contratacion.telefono && "teléfono", i.contratacion.oficina && "oficina"].filter(Boolean);
    if (c.length) li.push(`<strong>Contratación:</strong> ${c.join(", ")}.`);
  }
  if (i.horario_propio) li.push(`<strong>Ojo:</strong> las horas baratas las eliges tú; lo calculamos con los periodos 2.0TD estándar, así que es aproximado.`);
  const origen = t.origen === "cnmc" ? "comparador oficial de la CNMC" : t.origen === "regulada" ? "Red Eléctrica y BOE" : "web de la comercializadora";
  const fuente = t.url_fuente
    ? `Fuente: <a href="${esc(t.url_fuente)}" rel="noopener" target="_blank">${origen}</a>${t.fecha_comprobacion ? `, comprobado el ${fechaCorta(t.fecha_comprobacion)}` : ", sin comprobar"}.`
    : "";
  return `<ul class="rk-cond">${li.map((x) => `<li>${x}</li>`).join("")}</ul>
    ${t.notas ? `<details class="rk-letra"><summary>Letra pequeña de la oferta</summary><p class="small">${esc(t.notas)}</p></details>` : ""}
    <p class="caption">${fuente}</p>`;
}

function detalle(f: Fila, esActual: boolean): string {
  const t = f.tarifa;
  const i = t.info ?? {};
  const contratar = !esActual && t.url_contratar
    ? `<a class="btn btn--small" href="${esc(t.url_contratar)}" rel="noopener${t.comision ? " sponsored" : ""}" target="_blank">Ver la oferta en ${esc(marca(t.comercializadora))}</a>${t.comision ? ` <span class="caption">Enlace con comisión: si contratas, nos pagan. No cambia el orden.</span>` : ""}`
    : "";
  return `<div class="rk-detalle">
    <div>${desglose(f.factura)}${f.factura.avisos.length ? `<ul class="small rk-avisos">${f.factura.avisos.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}</div>
    <div><p class="rk-legal">${esc(t.comercializadora)}</p>${condiciones(t)}
      <p class="btn-row" style="margin-top:12px">${contratar}${i.url_contrato ? `<a class="btn btn--ghost btn--small" href="${esc(i.url_contrato)}" rel="noopener" target="_blank">Condiciones del contrato</a>` : ""}</p></div>
  </div>`;
}

/** Reparto de la factura en una barra: potencia, energía e impuestos y otros. */
function reparto(f: Fila): string {
  const energia = f.factura.energia - f.factura.compensacion;
  const total = Math.max(0.01, f.factura.potencia + energia + Math.max(0, f.otros));
  const pc = (x: number) => `${((Math.max(0, x) / total) * 100).toFixed(1)}%`;
  return `<div class="rk-rep" role="img" aria-label="Potencia ${eur2(f.factura.potencia)}, energía ${eur2(energia)}, impuestos y otros ${eur2(f.otros)}">
      <span class="rk-rep__b"><span class="rk-rep--pot" style="width:${pc(f.factura.potencia)}"></span><span class="rk-rep--ene" style="width:${pc(energia)}"></span><span class="rk-rep--otr" style="width:${pc(f.otros)}"></span></span>
      <span class="rk-rep__n" aria-hidden="true"><span><i class="rk-rep--pot"></i><span class="rk-rep__l">Potencia </span>${eur(f.factura.potencia)}</span><span><i class="rk-rep--ene"></i><span class="rk-rep__l">Energía </span>${eur(energia)}</span><span><i class="rk-rep--otr"></i><span class="rk-rep__l">Impuestos </span>${eur(f.otros)}</span></span>
    </div>`;
}

const ord = (k: ColumnaOrden, texto: string, o: OpcionesTabla, clase = "") => {
  const activa = k === o.orden;
  return `<button type="button" class="rk-ord ${clase}" data-orden="${k}" data-activa="${activa}">${texto}<span class="rk-flecha" aria-hidden="true">${activa ? (o.asc ? "▲" : "▼") : "↕"}</span></button>`;
};
const sortAria = (ks: ColumnaOrden[], o: OpcionesTabla) => (ks.includes(o.orden) ? `aria-sort="${o.asc ? "ascending" : "descending"}"` : "");

// ---------- Filtros y resumen (iguales en el build y en el navegador) ----------

const ORDENES: [ColumnaOrden, boolean, string][] = [
  ["total", true, "Lo que pagarías (menos a más)"],
  ["total", false, "Lo que pagarías (más a menos)"],
  ["nombre", true, "Compañía (A-Z)"],
  ["energia", true, "Coste de la energía"],
  ["potencia", true, "Coste de la potencia"],
];

/** Filtros, resumen y hueco de la tabla. En /tarifas/ viene ya en el HTML con la tabla hecha; en el comparador lo pinta el navegador. */
export function marcoRanking(marcas: string[], o: { resumen?: string; tabla?: string; restantes?: number } = {}): string {
  const casilla = (f: string, texto: string, extra = "") => `<label class="check${extra}"><input type="checkbox" data-f="${f}"${f === "soloAptas" ? " checked" : ""} /> <span>${texto}</span></label>`;
  return `<div class="rk">
    <div class="rk-ctrl" role="group" aria-label="Filtros del ranking">
      <div class="rk-ctrl__buscar">
        <div class="field rk-buscar"><label for="rk-q">Buscar</label><input id="rk-q" type="search" placeholder="Compañía o tarifa" autocomplete="off" /></div>
        <button type="button" class="btn btn--ghost rk-abrir" aria-expanded="false" aria-controls="rk-filtros" data-rk-abrir>Filtros<span aria-hidden="true" class="flecha"></span></button>
      </div>
      <div class="rk-filtros" id="rk-filtros">
        <div class="rk-ctrl__fila">
          <div class="field"><label for="rk-com">Compañía</label><select id="rk-com"><option value="">Todas</option>${marcas.map((c) => `<option>${esc(c)}</option>`).join("")}</select></div>
          <div class="field"><label for="rk-tipo">Tipo de tarifa</label><select id="rk-tipo"><option value="todas">Todas</option><option value="fijo">Precio único 24 h</option><option value="periodos">3 periodos</option><option value="indexada">Indexada al mercado</option><option value="pvpc">Regulada (PVPC)</option></select></div>
          <div class="field"><label for="rk-orden">Ordenar por</label><select id="rk-orden">${ORDENES.map(([k, asc, t]) => `<option value="${k}:${asc ? 1 : 0}">${t}</option>`).join("")}</select></div>
        </div>
        <div class="rk-ctrl__checks">
          ${casilla("sinPermanencia", "Sin permanencia")}${casilla("sinServicios", "Sin servicios añadidos")}${casilla("online", "Contratación online")}${casilla("verde", "100 % renovable")}${casilla("soloAptas", "Solo las que puede contratar mi hogar")}${casilla("ocultarRevisar", "Ocultar precios por revisar")}${casilla("promociones", "Aplicar promociones del primer año", " rk-promo")}
        </div>
      </div>
    </div>
    <div class="rk-barra">
      <p class="rk-resumen" data-rk-resumen aria-live="polite">${o.resumen ?? ""}</p>
      <button type="button" class="btn btn--ghost btn--small" data-rk-csv>Descargar en CSV</button>
    </div>
    <div data-rk-tabla>${o.tabla ?? ""}</div>
    <p class="center" data-rk-mas${o.restantes ? "" : " hidden"}><button type="button" class="btn btn--ghost">${textoMas(o.restantes ?? 0)}</button></p>
    <p class="caption rk-pie">Ordenado por lo que habrías pagado, salvo que elijas otro orden. Precios sin promociones salvo que marques la casilla. La comisión nunca cambia el orden. Catálogo: comparador oficial de la CNMC y webs de las comercializadoras.</p>
  </div>`;
}

export const textoMas = (resto: number) => `Ver ${Math.min(resto, 25)} tarifas más (quedan ${resto})`;

export function textoResumen(filas: Fila[], total: number, o: { dias: number; kwh: number; p1: number; p2: number; promociones?: boolean; noAptas?: number }): string {
  const n = new Set(filas.map((f) => marca(f.tarifa.comercializadora))).size;
  return `<strong>${filas.length}</strong> de ${total} tarifas · ${n} compañías · ${o.dias} días · ${num(o.kwh)} kWh · potencia ${num(o.p1, 2)} / ${num(o.p2, 2)} kW${o.promociones ? " · <strong>con promociones del primer año</strong>" : ""}${o.noAptas ? `<br />${o.noAptas} no se muestran: son para negocios, placas o coche eléctrico, tienen plazas limitadas o no admiten tu consumo o potencia.` : ""}`;
}

export function tablaRanking(filas: Fila[], o: OpcionesTabla): string {
  const abiertas = o.abiertas ?? new Set<string>();
  const cab = `
    <th role="columnheader" scope="col" class="rk-c-pos"><span aria-hidden="true">#</span><span class="sr-only">Puesto</span></th>
    <th role="columnheader" scope="col" class="rk-c-tarifa" ${sortAria(["nombre"], o)}>${ord("nombre", "Tarifa", o)}</th>
    <th role="columnheader" scope="col" class="rk-c-precios">Tipo y precios</th>
    <th role="columnheader" scope="col" class="rk-c-rep" ${sortAria(["potencia", "energia", "otros"], o)}><span class="rk-c-rep__t">Reparto de la factura</span><span class="rk-leyenda">${ord("potencia", '<i class="rk-rep--pot"></i>Potencia', o)}${ord("energia", '<i class="rk-rep--ene"></i>Energía', o)}${ord("otros", '<i class="rk-rep--otr"></i>Impuestos', o)}</span></th>
    <th role="columnheader" scope="col" class="r rk-c-total" ${sortAria(["total", "eurKwh"], o)}><span class="rk-c-total__b">${ord("total", "Total", o)}${ord("eurKwh", "€/kWh", o, "rk-ord--sec")}</span></th>
    <th role="columnheader" scope="col" class="rk-c-dif">Frente a ${esc(o.referencia)}</th>
    <th role="columnheader" scope="col" class="rk-c-ver"><span class="sr-only">Detalle</span></th>`;

  const cuerpo = filas.map((f, i) => {
    const t = f.tarifa;
    const esActual = t.id === o.idActual;
    const abierta = abiertas.has(t.id);
    const m = marca(t.comercializadora);
    return `<tr role="row" class="rk-fila${esActual ? " rk-fila--actual" : ""}${(f.porRevisar && t.tipo !== "pvpc") || f.incompleta ? " rk-fila--revisar" : ""}" data-id="${esc(t.id)}">
      <td role="cell" class="rk-pos" data-label="Puesto"><span>${f.pos ?? i + 1}º</span></td>
      <th role="rowheader" scope="row" class="rk-tarifa" data-label="Tarifa"><div class="rk-tarifa__in">
        ${logoHtml(t)}
        <span class="rk-nombre">${conFicha(t) && t.tipo !== "pvpc" ? `<a class="rk-marca" href="${urlMarca(m)}">${esc(m)}</a>` : `<span class="rk-marca">${esc(m)}</span>`}${conFicha(t) ? `<a class="rk-plan" href="${urlTarifa(t)}">${esc(nombrePlan(t.nombre))}</a>` : `<span class="rk-plan">${esc(nombrePlan(t.nombre))}</span>`}<span class="rk-badges">${insignias(t, f.porRevisar, esActual, f.incompleta, f.factura.excedentesSinPrecio)}${f.factura.bateria ? `<span class="pill pill--barata">Batería virtual</span>` : ""}</span></span>
      </div></th>
      <td role="cell" class="rk-precios" data-label="Tipo y precios"><span class="rk-tipo">${tipoTexto(t)}</span>${precios(t, f.factura)}</td>
      <td role="cell" class="rk-c-rep" data-label="Reparto">${reparto(f)}</td>
      <td role="cell" class="r num rk-total" data-label="Total"><strong>${eur(f.anual)}<small>/año</small></strong><span class="rk-mini"><span>${eur2(f.mensual)}/mes · ${num(f.eurKwh, 3)} €/kWh</span>${f.factura.dias !== 365 ? `<span>${eur2(f.factura.total)} en ${f.factura.dias} días</span>` : ""}</span></td>
      <td role="cell" class="rk-c-dif" data-label="Frente a ${esc(o.referencia)}">${difHtml(f, esActual, o.referencia)}</td>
      <td role="cell" class="rk-c-ver"><button type="button" class="rk-ver" aria-expanded="${abierta}" aria-controls="rk-d-${esc(t.id)}" data-ver="${esc(t.id)}"><span>${abierta ? "Ocultar" : "Detalle"}</span><span aria-hidden="true" class="flecha"></span><span class="sr-only"> de ${esc(m)} ${esc(nombrePlan(t.nombre))}</span></button></td>
    </tr>
    <tr role="row" class="rk-det" id="rk-d-${esc(t.id)}"${abierta ? "" : " hidden"}><td role="cell" colspan="7">${abierta ? detalle(f, esActual) : ""}</td></tr>`;
  }).join("");

  // Los role van escritos porque en el móvil las filas se colocan con grid y, sin ellos, Safari (VoiceOver) deja de
  // anunciarla como tabla.
  return `<div class="rk-scroll"><table role="table" class="rk-tabla">
    <caption class="sr-only">Ranking de tarifas, ordenado por ${o.orden === "total" ? "precio total" : o.orden}</caption>
    <thead role="rowgroup"><tr role="row">${cab}</tr></thead>
    <tbody role="rowgroup">${cuerpo}</tbody>
  </table></div>`;
}

export function detalleHtml(f: Fila, idActual: string | null | undefined): string {
  return detalle(f, f.tarifa.id === idActual);
}

/** CSV del ranking (separador ;, coma decimal) para descargar. */
export function csvRanking(filas: Fila[]): string {
  const n = (x: number, d = 2) => x.toFixed(d).replace(".", ",");
  const cab = ["Puesto", "Comercializadora", "Tarifa", "Tipo", "Energía P1 €/kWh", "Energía P2 €/kWh", "Energía P3 €/kWh", "Potencia P1 €/kW·día", "Potencia P2 €/kW·día", "Potencia €", "Energía €", "Impuestos y otros €", "Total €", "Total anual €", "Media mensual €", "€/kWh medio", "Diferencia anual €", "Permanencia", "Fuente", "Comprobado"];
  const filasCsv = filas.map((f, i) => {
    const t = f.tarifa;
    return [i + 1, t.comercializadora, t.nombre, tipoTexto(t), t.energia ? n(t.energia.p1, 6) : "", t.energia ? n(t.energia.p2, 6) : "", t.energia ? n(t.energia.p3, 6) : "", t.potencia ? n(t.potencia.p1, 6) : "", t.potencia ? n(t.potencia.p2, 6) : "", n(f.factura.potencia), n(f.factura.energia), n(f.otros), n(f.factura.total), n(f.anual), n(f.mensual), n(f.eurKwh, 4), n(f.dif), t.permanencia_meses ? "Sí" : "No", t.url_fuente, t.fecha_comprobacion ?? ""]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";");
  });
  return "﻿" + [cab.join(";"), ...filasCsv].join("\r\n");
}

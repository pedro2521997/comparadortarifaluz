// Cifras propias dentro de las guías. En el Markdown (o en su cabecera) se escribe {{clave}} y aquí se calcula en cada
// build con el catálogo y los precios del día: la guía nunca se queda con números viejos y cada tabla lleva su fecha.
import { precioExcedentes, repartoPorPeriodos, generarLecturas, type TipoPerfil } from "@lst/tarifa";
import { dias, factorImpuestos, festivos, regulados, catalogoActualizado } from "./datos";
import { ESCENARIOS, PERIODO_PRECIOS, filaPvpc, filasEscenario, paraHogar, paraNegocio, tipoTexto, urlMarca, urlTarifa, type Escenario } from "./catalogo";
import { eur, eur2, fechaMedia, hoyMadrid, nombreMes, num, pct } from "./formato";
import historico from "../../../../data/historico-mensual.json";
import { mediana } from "./informe-calculo";
import { despuesBono, fraseBono } from "./bono";
import { cambios2027 } from "./cambios-2027";
import { marca, nombrePlan, type Fila } from "./ranking";

const hoy = hoyMadrid();
const medio = ESCENARIOS[1];
const libres = (e: Escenario) => filasEscenario(e).filter((f) => f.tarifa.tipo !== "pvpc" && paraHogar(f, e)).sort((a, b) => a.anual - b.anual);
const nombre = (f: Fila) => {
  const [m, plan] = [marca(f.tarifa.comercializadora), nombrePlan(f.tarifa.nombre)];
  return plan.toLowerCase().startsWith(m.toLowerCase()) ? plan : `${m} · ${plan}`; // «niba Tres», no «niba · niba Tres»
};
const enlace = (f: Fila) => (f.tarifa.tipo === "pvpc" ? `<a href="/precio-luz-hoy/">PVPC (tarifa regulada)</a>` : `<a href="${urlTarifa(f.tarifa)}">${nombre(f)}</a>`);

const tabla = (cab: string[], filas: string[][]) =>
  `<table><thead><tr>${cab.map((c, i) => `<th scope="col"${i ? ' class="r"' : ""}>${c}</th>`).join("")}</tr></thead><tbody>${filas
    .map((f) => `<tr>${f.map((c, i) => (i ? `<td class="r num${c.replace(/<br>.*|<[^>]+>/g, "").length < 15 ? " cifra" : ""}">${c}</td>` : `<td>${c}</td>`)).join("")}</tr>`)
    .join("")}</tbody></table>`;
const mayus = (t: string) => t[0].toUpperCase() + t.slice(1);
const nota = (t: string) => `<br><span class="caption">${t}</span>`;
const pie = (extra = "") =>
  `<p class="caption">Cálculo propio de ComparadorTarifaLuz del ${fechaMedia(hoy)}, con el catálogo del ${fechaMedia(catalogoActualizado)} y los precios de Red Eléctrica del ${fechaMedia(PERIODO_PRECIOS.desde)} al ${fechaMedia(PERIODO_PRECIOS.hasta)}. Impuestos incluidos y sin promociones.${extra ? ` ${extra}` : ""}</p>`;

// ---------- Comunidades de vecinos y negocios pequeños ----------

const TODO_EL_DIA = { 1: 0.24, 2: 0.24, 3: 0.52 };
const COMUNIDADES: Escenario[] = [
  { id: "com-escalera", nombre: "Escalera sin ascensor", anual: 1200, p1: 2.3, p2: 2.3, reparto: TODO_EL_DIA },
  { id: "com-ascensor", nombre: "Con ascensor y garaje", anual: 5500, p1: 6.9, p2: 6.9, reparto: TODO_EL_DIA },
  { id: "com-sobra", nombre: "La misma, con potencia de más", anual: 5500, p1: 9.9, p2: 9.9, reparto: TODO_EL_DIA },
];
const HORARIO_COMERCIAL = { 1: 0.45, 2: 0.35, 3: 0.2 };
const NEGOCIOS: Escenario[] = [
  { id: "neg-oficina", nombre: "Despacho u oficina pequeña", anual: 2500, p1: 4.6, p2: 4.6, reparto: HORARIO_COMERCIAL },
  { id: "neg-tienda", nombre: "Tienda o peluquería", anual: 6000, p1: 8.05, p2: 8.05, reparto: HORARIO_COMERCIAL },
  { id: "neg-bar", nombre: "Bar pequeño", anual: 18000, p1: 13.8, p2: 13.8, reparto: { 1: 0.36, 2: 0.27, 3: 0.37 } },
];
const ofertas = (e: Escenario, comunidad = false) => filasEscenario(e).filter((f) => paraNegocio(f, e, comunidad)).sort((a, b) => a.anual - b.anual);
const conPvpc = (e: Escenario) => (Math.max(e.p1, e.p2) <= 10 ? eur(filaPvpc(e)!.anual) : "No puede");
const tablaOfertas = (cab: string, lista: Escenario[], extra: string, comunidad = false) =>
  tabla([cab, "Más barata", "PVPC", "Oferta mediana"], lista.map((e) => { const l = ofertas(e, comunidad); return [e.nombre + nota(`${num(e.anual)} kWh al año · ${num(e.p1, 2)} kW`), eur(l[0].anual), conPvpc(e), eur(mediana(l.map((f) => f.anual)))]; })) + pie(extra);
const comunidadTabla = () => tablaOfertas("Comunidad", COMUNIDADES, "Euros al año, con un gasto parecido a todas las horas y sin las ofertas que son solo para viviendas. Son ejemplos: el consumo de un ascensor cambia mucho según el modelo y los pisos.", true);
function comunidadFrase(): string {
  const [escalera, ascensor, sobra] = COMUNIDADES.map((e) => Math.min(ofertas(e, true)[0].anual, filaPvpc(e)!.anual));
  return `Una escalera pequeña sin ascensor debería pagar unos ${eur(escalera)} de luz al año, y una con ascensor y garaje, unos ${eur(ascensor)}. Con 10 kW o menos la comunidad puede tener la PVPC. Lo primero es ajustar la potencia: contratar 9,9 kW cuando bastan 6,9 cuesta unos ${eur(sobra - ascensor)} más al año.`;
}
const negocioTabla = () => tablaOfertas("Negocio", NEGOCIOS, "Euros al año con IVA, y solo con ofertas que admiten negocios. Son ejemplos de consumo: usa el tuyo.");
function negocioMejores(): string {
  const e = NEGOCIOS[1];
  return tabla(["Tarifa", "Al año", "Al mes"], ofertas(e).slice(0, 5).map((f) => [enlace(f) + nota(mayus(tipoTexto(f.tarifa).replace(/^de /, ""))), eur(f.anual), eur2(f.mensual)])) + pie(`Para ${num(e.anual)} kWh al año y ${num(e.p1, 2)} kW, casi todo en horario comercial.`);
}
function negocioFrase(): string {
  const e = NEGOCIOS[1], l = ofertas(e), p = filaPvpc(e)!, med = mediana(l.map((f) => f.anual));
  return `Un negocio con 15 kW o menos usa la misma tarifa que una casa, la 2.0TD, y con hasta 10 kW puede tener la PVPC si es una microempresa. Para una tienda de ${num(e.anual)} kWh al año, la oferta más barata que admite negocios cuesta unos ${eur(l[0].anual)} al año; la PVPC, ${eur(p.anual)}; y la oferta mediana, ${eur(med)}, impuestos incluidos.`;
}

// ---------- La más barata según el consumo ----------

function baratas(): string {
  return ESCENARIOS.map((e) => {
    const filas = [...libres(e).slice(0, 4), filaPvpc(e)!].sort((a, b) => a.anual - b.anual);
    return `<h3>${e.nombre}: ${num(e.anual)} kWh al año y ${num(e.p1, 2)} kW</h3>${tabla(["Tarifa", "Al año", "Al mes"], filas.map((f) => [enlace(f) + (f.tarifa.tipo === "pvpc" ? "" : nota(mayus(tipoTexto(f.tarifa).replace(/^de /, "")))), eur(f.anual), eur2(f.mensual)]))}`;
  }).join("") + pie();
}

// ---------- Cuánto se paga al mes ----------

const CONSUMOS: Escenario[] = [
  ESCENARIOS[0],
  { id: "g2500", nombre: "Pareja en un piso", anual: 2500, p1: 3.45, p2: 3.45 },
  medio,
  { id: "g4000", nombre: "Familia de cuatro", anual: 4000, p1: 4.6, p2: 4.6 },
  ESCENARIOS[2],
];
const mes = (anual: number) => eur(anual / 12);
function gastoMes(): string {
  return tabla(
    ["Hogar", "Más barata", "PVPC", "Oferta mediana", "Más cara"],
    CONSUMOS.map((e) => {
      const l = libres(e);
      return [e.nombre + nota(`${num(e.anual)} kWh al año · ${num(e.p1, 2)} kW`), mes(l[0].anual), mes(filaPvpc(e)!.anual), mes(mediana(l.map((f) => f.anual))), mes(l[l.length - 1].anual)];
    }),
  ) + pie("Euros al mes, de media en el año.");
}

// ---------- Precio único o tres periodos ----------

const PERFILES: { nombre: string; tipo: TipoPerfil }[] = [
  { nombre: "Fuera de casa de día", tipo: "estandar" },
  { nombre: "En casa de día (teletrabajo, jubilados)", tipo: "teletrabajo" },
  { nombre: "Lavadoras y termo de noche", tipo: "noche" },
  { nombre: "Coche eléctrico de noche", tipo: "coche" },
];
const fest = new Set(festivos);
const porPerfil = () =>
  PERFILES.map((p) => {
    const e: Escenario = { ...medio, id: `perfil-${p.tipo}`, tipo: p.tipo };
    const l = libres(e);
    const lecturas = generarLecturas({ ...PERIODO_PRECIOS, anualKwh: e.anual, tipo: p.tipo, festivos: fest });
    return { ...p, valle: repartoPorPeriodos(lecturas, fest).porcentaje[3], fijo: l.find((f) => f.tarifa.tipo === "fijo")!, periodos: l.find((f) => f.tarifa.tipo === "periodos")! };
  });
function fijoPeriodos(): string {
  const celda = (f: Fila, gana: boolean) => {
    const a = `<a href="${urlTarifa(f.tarifa)}">${eur(f.anual)}</a>`;
    return gana ? `<strong>${a}</strong>` : a;
  };
  return tabla(
    ["Cuándo gastas", "Mejor de precio único", "Mejor de tres periodos", "Ahorro al año"],
    porPerfil().map((x) => {
      const d = x.fijo.anual - x.periodos.anual;
      return [x.nombre + nota(`${pct(x.valle)} en valle`), celda(x.fijo, d < 0), celda(x.periodos, d > 0), eur(Math.abs(d))];
    }),
  ) + pie(`En negrita, la que gana. Mismo consumo (${num(medio.anual)} kWh al año) y potencia (${num(medio.p1, 1)} kW) en los cuatro casos.`);
}
function fijoPeriodosFrase(): string {
  const xs = porPerfil();
  const gana = xs.filter((x) => x.periodos.anual < x.fijo.anual - 1);
  const [normal, coche] = [xs[0], xs[xs.length - 1]];
  const dif = (x: (typeof xs)[number]) => `${eur(Math.abs(x.fijo.anual - x.periodos.anual))} al año a favor de ${x.periodos.anual < x.fijo.anual ? "la de tres periodos" : "la de precio único"}`;
  return `Con las ofertas de hoy, la mejor tarifa de tres periodos gana a la mejor de precio único en ${gana.length} de los ${xs.length} casos que calculamos: para un hogar normal (${pct(normal.valle)} del consumo en valle) la diferencia es de ${dif(normal)}, y cargando un coche de noche (${pct(coche.valle)} en valle), de ${dif(coche)}.`;
}

// ---------- Precio de cada kW de potencia ----------

const impuestos = factorImpuestos(hoy);
const kwAnual = (p: { p1: number; p2: number }) => (p.p1 + p.p2) * 365 * impuestos;
function potencias() {
  const xs = libres(medio).filter((f) => f.tarifa.potencia).map((f) => ({ f, kw: kwAnual(f.tarifa.potencia!) })).sort((a, b) => a.kw - b.kw);
  const reg = regulados.pvpc_potencia_eur_kw_dia[regulados.pvpc_potencia_eur_kw_dia.length - 1];
  return { xs, pvpc: kwAnual(reg), media: mediana(xs.map((x) => x.kw)) };
}
function kwTabla(): string {
  const { xs, pvpc, media } = potencias();
  const fila = (n: string, kw: number) => [n, eur2(kw), eur2(kw * 3.45), eur2(kw * 4.6)];
  return tabla(["Precio de la potencia", "1 kW al año", "3,45 kW", "4,6 kW"], [
    fila(`La más barata: ${enlace(xs[0].f)}`, xs[0].kw), fila("PVPC (tarifa regulada)", pvpc), fila(`Mediana de ${xs.length} ofertas`, media), fila(`La más cara: ${enlace(xs[xs.length - 1].f)}`, xs[xs.length - 1].kw),
  ]) + pie("Misma potencia en punta y en valle.");
}

// ---------- Día de la semana ----------

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
function semana() {
  const s = DIAS.map(() => ({ suma: 0, n: 0, barata: 0 }));
  for (const d of dias) {
    if (d.fecha < PERIODO_PRECIOS.desde || d.fecha > PERIODO_PRECIOS.hasta) continue;
    const ps = d.precios.filter((p): p is number => p !== null);
    if (!ps.length) continue;
    const x = s[new Date(`${d.fecha}T12:00:00Z`).getUTCDay()];
    x.suma += ps.reduce((a, b) => a + b, 0) / ps.length;
    x.barata += Math.min(...ps);
    x.n++;
  }
  return s.map((x, i) => ({ dia: DIAS[i], media: x.suma / x.n, barata: x.barata / x.n }));
}
const tres = (x: number) => x.toFixed(3).replace(".", ",");
function semanaTabla(): string {
  const s = semana();
  const min = Math.min(...s.map((x) => x.media));
  return tabla(["Día", "Media (€/kWh)", "Hora más barata", "Más que el mínimo"], [...s.slice(1), s[0]].map((x) => [mayus(x.dia), tres(x.media), tres(x.barata), x.media === min ? "Mínimo" : x.media / min < 1.01 ? "Igual" : `+${pct(x.media / min - 1)}`])) +
    `<p class="caption">Cálculo propio de ComparadorTarifaLuz del ${fechaMedia(hoy)}: PVPC 2.0TD sin impuestos, en €/kWh. Media de las 24 horas y de la hora más barata de cada día, del ${fechaMedia(PERIODO_PRECIOS.desde)} al ${fechaMedia(PERIODO_PRECIOS.hasta)}. Precios de Red Eléctrica.</p>`;
}
function semanaFrase(): string {
  const s = semana().sort((a, b) => a.media - b.media);
  const [a, z] = [s[0], s[s.length - 1]];
  return `En el último año, el día más barato con la tarifa regulada (PVPC) ha sido el ${a.dia}, con ${num(a.media, 3)} €/kWh de media, y el más caro, el ${z.dia}, con ${num(z.media, 3)} €/kWh (un ${pct(z.media / a.media - 1)} más), sin impuestos.`;
}

// ---------- A dónde va cada euro de la factura ----------

function reparto() {
  const f = filaPvpc(medio)!.factura;
  // Peajes y cargos de la energía: van dentro del precio horario de la PVPC. Se separan con el valor vigente cada año.
  const lecturas = generarLecturas({ ...PERIODO_PRECIOS, anualKwh: medio.anual, tipo: "estandar", festivos: fest });
  const vigente = (fecha: string) => regulados.peajes_cargos_energia_eur_kwh!.find((v) => v.vigente_desde <= fecha && (!v.vigente_hasta || v.vigente_hasta >= fecha))!;
  let peajes = 0;
  for (const anio of new Set(lecturas.map((l) => l.fecha.slice(0, 4)))) {
    const delAnio = lecturas.filter((l) => l.fecha.startsWith(anio));
    const k = repartoPorPeriodos(delAnio, fest).kwh;
    const v = vigente(delAnio[0].fecha);
    peajes += k[1] * v.p1 + k[2] * v.p2 + k[3] * v.p3;
  }
  return {
    total: f.total,
    partes: [
      ["Energía (mercado, ajustes y pérdidas)", f.energia - peajes],
      ["Peajes y cargos dentro del precio de la energía", peajes],
      ["Potencia contratada (peajes, cargos y margen regulados)", f.potencia],
      ["IVA", f.iva],
      ["Impuesto eléctrico", f.iee],
      ["Alquiler del contador", f.alquiler],
      ["Financiación del bono social", f.bonoSocial],
    ] as [string, number][],
  };
}
function repartoTabla(): string {
  const { total, partes } = reparto();
  return tabla(["Concepto", "Al año", "De cada 100 €"], [...partes.map(([n, x]) => [n, eur2(x), eur2((x / total) * 100)]), ["<strong>Total</strong>", `<strong>${eur2(total)}</strong>`, "<strong>100 €</strong>"]]) + pie(`Hogar de ${num(medio.anual)} kWh y ${num(medio.p1, 1)} kW con PVPC.`);
}
function repartoFrase(): string {
  const { total, partes } = reparto();
  const p = (i: number) => (partes[i][1] / total) * 100;
  return `De cada 100 € de una factura con la tarifa regulada (PVPC), ${num(p(0))} € pagan la energía en sí, ${num(p(1) + p(2))} € son potencia, peajes y cargos regulados, ${num(p(3) + p(4))} € son impuestos (IVA e impuesto eléctrico) y ${num(p(5) + p(6))} € son el contador y el bono social. Es el cálculo de un hogar de ${num(medio.anual)} kWh al año.`;
}

// ---------- La mejor según lo que buscas ----------

const COCHE: Escenario = { id: "con-coche", nombre: "Hogar con coche eléctrico", anual: 5500, p1: 4.6, p2: 4.6, tipo: "coche", coche: true };
const SOLAR: Escenario = { id: "con-placas", nombre: "Hogar con placas solares", anual: 2000, p1: 4.6, p2: 4.6, placas: true, vertido: 2500 };
const MES = nombreMes(hoy.slice(0, 7));
const perfilTexto = (e: Escenario) => `${num(e.anual)} kWh al año y ${num(e.p1, 2)} kW`;
const tipoCorto = (f: Fila) => mayus(tipoTexto(f.tarifa).replace(/^de /, ""));
const filaTarifa = (f: Fila) => [enlace(f) + (f.tarifa.tipo === "pvpc" ? "" : nota(tipoCorto(f))), eur(f.anual), eur2(f.mensual)];
/** «A, con unos 800 € al año. Después van B (820 €) y C (850 €)» */
function podio(l: Fila[], n: (f: Fila) => string): string {
  const [a, ...resto] = l.slice(0, 3);
  return `${n(a)}, con unos ${eur(a.anual)} al año${resto.length ? `. Después ${resto.length > 1 ? "van" : "va"} ${resto.map((f) => `${n(f)} (${eur(f.anual)})`).join(" y ")}` : ""}`;
}
const fijas = () => libres(medio).filter((f) => f.tarifa.tipo === "fijo");
const sinAtaduras = (f: Fila) => !f.tarifa.permanencia_meses && !f.tarifa.servicio_mes;

/** Preguntas de /tarifas/: cada una con su respuesta completa, para que se entienda sin leer el resto de la página. */
export function mejores(): { p: string; r: string }[] {
  const n = enlace;
  const conPvpc = (e: Escenario) => ` La tarifa regulada (PVPC) saldría por ${eur(filaPvpc(e)!.anual)}${filaPvpc(e)!.anual < libres(e)[0].anual ? ", menos que todas ellas" : ""}.`;
  const l = libres(medio);
  const [bajo, , alto] = ESCENARIOS;
  const marcasVistas = new Set<string>();
  const porMarca = l.filter((f) => !marcasVistas.has(marca(f.tarifa.comercializadora)) && marcasVistas.add(marca(f.tarifa.comercializadora)));
  const m = (f: Fila) => `<a href="${urlMarca(marca(f.tarifa.comercializadora))}">${marca(f.tarifa.comercializadora)}</a>`;
  return [
    { p: `¿Cuál es la compañía de luz más barata en ${MES}?`, r: `${podio(porMarca, m)}. Es lo que pagaría un hogar medio (${perfilTexto(medio)}) con la mejor oferta de cada una.` },
    { p: "¿Cuál es la mejor tarifa de precio fijo las 24 horas?", r: `Sin permanencia ni servicios obligatorios, ${podio(fijas().filter(sinAtaduras), n)}.` },
    { p: "¿Cuál es la mejor tarifa con discriminación horaria?", r: `Entre las de tres periodos, ${podio(l.filter((f) => f.tarifa.tipo === "periodos"), n)}. Es el cálculo de un hogar medio; si gastas más de noche o en fin de semana, bajan.` },
    { p: "¿Cuál es la tarifa más barata si gasto poca luz?", r: `Para ${perfilTexto(bajo)}, ${podio(libres(bajo), n)}.${conPvpc(bajo)}` },
    { p: "¿Cuál es la tarifa más barata si gasto mucha luz?", r: `Para ${perfilTexto(alto)}, ${podio(libres(alto), n)}.${conPvpc(alto)}` },
    { p: "¿Cuál es la más barata para cargar un coche eléctrico?", r: `Para ${perfilTexto(COCHE)}, cargando de madrugada, ${podio(libres(COCHE), n)}.${conPvpc(COCHE)} <a href="/guias/coche-electrico/">Tarifas para coche eléctrico</a>` },
    { p: "¿Cuál es la más barata con placas solares?", r: `Comprando ${num(SOLAR.anual)} kWh al año a la red y vertiendo ${num(SOLAR.vertido!)}, ${podio(libres(SOLAR), n)}.${conPvpc(SOLAR)} <a href="/guias/tarifas-placas-solares-excedentes/">Cuánto paga cada una por los excedentes</a>` },
    { p: "¿Cuál es la más barata con energía 100 % renovable?", r: `Entre las que la CNMC marca como verdes, ${podio(l.filter((f) => f.tarifa.info?.verde), n)}.` },
  ].map((x) => ({ p: x.p, r: mayusHtml(x.r).replace(/ €/g, "\u00a0€") }));
}
/** Primera letra en mayúscula, aunque el texto empiece por una etiqueta. */
const mayusHtml = (t: string) => t.replace(/^((?:<[^>]+>)*)(.)/, (_, e: string, c: string) => e + c.toUpperCase());

function fijasTabla(): string {
  return tabla(["Tarifa de precio fijo", "€/kWh", "Al año", "Al mes"], fijas().slice(0, 10).map((f) => {
    const t = f.tarifa;
    const cond = [t.permanencia_meses ? "Con permanencia" : "Sin permanencia", t.servicio_mes ? "servicio obligatorio incluido en el total" : null, t.info?.revision ? `revisión: ${t.info.revision.toLowerCase()}` : null, t.info?.consumo_max_kwh && t.info.consumo_max_kwh <= 15000 ? `hasta ${num(t.info.consumo_max_kwh)} kWh al año` : null];
    return [enlace(f) + nota(cond.filter(Boolean).join(" · ")), num(t.energia!.p1, 4), eur(f.anual), eur2(f.mensual)];
  })) + pie(`Hogar de ${perfilTexto(medio)}. El €/kWh va sin impuestos.`);
}
function cocheTabla(): string {
  return tabla(["Tarifa", "Al año", "Al mes"], [...libres(COCHE).slice(0, 8), filaPvpc(COCHE)!].sort((a, b) => a.anual - b.anual).map(filaTarifa)) +
    pie(`Casa con coche eléctrico: ${perfilTexto(COCHE)}, recarga de 1 a 6 de la madrugada.`);
}
/** Ofertas para hogares que dicen en la CNMC cuánto pagan por cada kWh vertido. */
const conExcedentes = () => libres(SOLAR).flatMap((f) => {
  const x = precioExcedentes(f.tarifa);
  return x?.tipo === "fijo" ? [{ f, paga: x.eurKwh }] : [];
});
function solarTabla(): string {
  return tabla(["Tarifa", "Paga por kWh vertido", "Al año"], [...conExcedentes().map(({ f, paga }) => ({ f, paga: `${num(paga, 2)} €` })), { f: filaPvpc(SOLAR)!, paga: "Precio de mercado" }].sort((a, b) => a.f.anual - b.f.anual).map(({ f, paga }) => [enlace(f) + (f.tarifa.tipo === "pvpc" ? "" : nota(tipoCorto(f))), paga, eur(f.anual)])) +
    pie(`Casa con placas: compra ${num(SOLAR.anual)} kWh al año a la red, vierte ${num(SOLAR.vertido!)} y tiene ${num(SOLAR.p1, 1)} kW. El precio de los excedentes va sin impuestos.`);
}

// ---------- Claves ----------

const frases: Record<string, () => string> = {
  "fecha-mes": () => MES.replace(" de ", " "),
  "fecha-anio": () => hoy.slice(0, 4),
  "fijas-tabla": fijasTabla,
  "fijas-frase": () => `A ${fechaMedia(hoy)}, la tarifa de precio fijo las 24 horas más barata para un hogar medio (${perfilTexto(medio)}), sin permanencia ni servicios obligatorios, es ${podio(fijas().filter(sinAtaduras), nombre)}, impuestos incluidos.`,
  "coche-tabla": cocheTabla,
  "coche-frase": () => {
    const p = filaPvpc(COCHE)!;
    return `A ${fechaMedia(hoy)}, la tarifa más barata para una casa que carga un coche eléctrico de madrugada (${perfilTexto(COCHE)}) es ${podio(libres(COCHE), nombre)}. Con la tarifa regulada (PVPC) serían ${eur(p.anual)}, impuestos incluidos.`;
  },
  "solar-tabla": solarTabla,
  "solar-frase": () => {
    const xs = conExcedentes().map((x) => x.paga);
    const p = filaPvpc(SOLAR)!, gana = p.anual < libres(SOLAR)[0].anual;
    return `A ${fechaMedia(hoy)}, la oferta del mercado libre más barata para una casa con placas que compra ${num(SOLAR.anual)} kWh al año a la red y vierte ${num(SOLAR.vertido!)} es ${podio(libres(SOLAR), nombre)}. Con la tarifa regulada (PVPC) serían ${eur(p.anual)}${gana ? ", menos que con cualquiera de ellas" : ""}, impuestos incluidos. Las ofertas que publican lo que pagan por los excedentes dan entre ${num(Math.min(...xs), 2)} y ${num(Math.max(...xs), 2)} € por kWh.`;
  },
  "pvpc-libre-frase": () => {
    const l = libres(medio), p = filaPvpc(medio)!, g = l.filter((f) => f.anual < p.anual).length;
    return `Con los precios del último año, la PVPC sale por ${eur(p.anual)} al año para un hogar medio (${perfilTexto(medio)}) y ${g === 0 ? `ninguna de las ${l.length} ofertas del mercado libre la mejora` : `${g === 1 ? "solo una" : g} de las ${l.length} ofertas del mercado libre ${g === 1 ? "la mejora" : "la mejoran"}`}: la mejor cuesta ${eur(l[0].anual)} y la mediana, ${eur(mediana(l.map((f) => f.anual)))}.`;
  },
  baratas,
  "gasto-mes": gastoMes,
  "fijo-periodos": fijoPeriodos,
  "kw-tabla": kwTabla,
  "comunidad-tabla": comunidadTabla,
  "comunidad-frase": comunidadFrase,
  "negocio-tabla": negocioTabla,
  "negocio-mejores": negocioMejores,
  "negocio-frase": negocioFrase,
  "semana-tabla": semanaTabla,
  "reparto-tabla": repartoTabla,
  "baratas-frase": () => {
    const l = libres(medio), p = filaPvpc(medio)!, g = l.filter((f) => f.anual < p.anual).length;
    return `A ${fechaMedia(hoy)}, la tarifa de luz más barata para un hogar medio (${num(medio.anual)} kWh al año y ${num(medio.p1, 1)} kW) es ${nombre(l[0])}, con unos ${eur(l[0].anual)} al año, impuestos incluidos. ${g === 0 ? "Ninguna oferta" : `Solo ${g} de las ${l.length} ofertas`} para hogares ${g === 0 ? "gana" : g === 1 ? "sale más barata que" : "salen más baratas que"} ${g === 0 ? "a " : ""}la tarifa regulada PVPC (${eur(p.anual)}).`;
  },
  "gasto-frase": () => {
    const l = libres(medio);
    return `Un hogar medio en España (${num(medio.anual)} kWh al año y ${num(medio.p1, 1)} kW) paga entre ${mes(l[0].anual)} y ${mes(l[l.length - 1].anual)} al mes de luz, según la tarifa: ${mes(filaPvpc(medio)!.anual)} con la regulada (PVPC) y ${mes(mediana(l.map((f) => f.anual)))} con la oferta mediana del mercado libre, impuestos incluidos.`;
  },
  "fijo-periodos-frase": fijoPeriodosFrase,
  "kw-frase": () => {
    const { xs, pvpc, media } = potencias();
    return `Cada kW de potencia contratada cuesta ${eur(pvpc)} al año con la tarifa regulada (PVPC) y ${eur(media)} con la oferta mediana del mercado libre, impuestos incluidos. Según la compañía va de ${eur(xs[0].kw)} a ${eur(xs[xs.length - 1].kw)} por kW y año.`;
  },
  "semana-frase": semanaFrase,
  "reparto-frase": repartoFrase,
  "pvpc-libre": () => {
    const l = libres(medio), p = filaPvpc(medio)!;
    return tabla(["Hogar", "PVPC al año", "Ofertas libres más baratas", "La mejor oferta libre"], ESCENARIOS.map((e) => {
      const le = libres(e), pe = filaPvpc(e)!;
      return [`${e.nombre} (${num(e.anual)} kWh)`, eur(pe.anual), `${le.filter((f) => f.anual < pe.anual).length} de ${le.length}`, `${eur(le[0].anual)}`];
    })) + pie(l[0].anual < p.anual ? "" : "Para el hogar medio no hay ninguna oferta libre que gane a la PVPC.");
  },
};

// ---------- Evolución año a año (data/historico-mensual.json) ----------

type MesHist = Record<"pvpc" | "p1" | "p2" | "p3" | "omie", number | null>;
const porAnio = new Map<string, MesHist[]>();
for (const [m, o] of Object.entries(historico.meses as Record<string, MesHist>)) porAnio.set(m.slice(0, 4), [...(porAnio.get(m.slice(0, 4)) ?? []), o]);
const mediaDe = (a: string, k: keyof MesHist) => {
  const xs = porAnio.get(a)!.map((o) => o[k]).filter((x): x is number => x !== null);
  return xs.reduce((s, x) => s + x, 0) / xs.length;
};
const [anioAntes, anioUltimo] = [...porAnio.keys()].slice(-2);
const mesesUltimo = porAnio.get(anioUltimo)!.length;
/** «2025», o «los once primeros meses de 2026» si el año no ha terminado */
const anioTexto = (a: string) => (a !== anioUltimo || mesesUltimo === 12 ? a : mesesUltimo === 1 ? `enero de ${a}` : `los ${mesesUltimo} primeros meses de ${a}`);
Object.assign(frases, {
  "evolucion-tabla": () => {
    const anios = [...porAnio.keys()];
    const rotulo = (a: string) => (a === "2021" ? "2021 (jun–dic)" : a === anioUltimo && mesesUltimo < 12 ? `${a} (${mesesUltimo === 1 ? "enero" : `${mesesUltimo} primeros meses`})` : a);
    return tabla(["Año", "PVPC media", "Punta", "Llano", "Valle", "Mercado mayorista (OMIE)"], anios.map((a) => [rotulo(a), ...(["pvpc", "p1", "p2", "p3", "omie"] as const).map((k) => num(mediaDe(a, k), 3))]));
  },
  "evolucion-reciente": () => [...porAnio.keys()].filter((a) => a > "2024").map((a) => `${num(mediaDe(a, "pvpc"), 3)} en ${anioTexto(a)}`).join(" y "),
  "evolucion-anio": () => anioUltimo,
  "evolucion-anio-antes": () => anioAntes,
  "evolucion-comparacion": () => {
    const [x, y] = [mediaDe(anioAntes, "pvpc"), mediaDe(anioUltimo, "pvpc")];
    return `${Math.abs(y / x - 1) < 0.02 ? "Está casi igual" : y > x ? "Sí" : "No, está más barata"}: la PVPC ha tenido una media de ${num(y, 3)} €/kWh en ${anioTexto(anioUltimo)}, frente a ${num(x, 3)} en ${anioAntes} (${y > x ? "+" : "−"}${num(Math.abs(y / x - 1) * 100, 0)} %), sin impuestos.`;
  },
} satisfies Record<string, () => string>);

Object.assign(frases, { "bono-descuento": fraseBono, "bono-despues": despuesBono, ...cambios2027(tabla) } satisfies Record<string, () => string>);

/** Cambia cada {{clave}} por su texto o su tabla. Falla el build si la clave no existe. */
export const rellenar = (texto: string): string =>
  texto.replace(/<p>\{\{([\w-]+)\}\}<\/p>|\{\{([\w-]+)\}\}/g, (_, bloque: string, suelta: string) => {
    const f = frases[bloque ?? suelta];
    if (!f) throw new Error(`Guías: no existe el dato {{${bloque ?? suelta}}} (lib/datos-guias.ts)`);
    const html = f();
    return bloque && !html.startsWith("<") ? `<p>${html}</p>` : html;
  });

// Cifras propias dentro de las guías. En el Markdown (o en su cabecera) se escribe {{clave}} y aquí se calcula en cada
// build con el catálogo y los precios del día: la guía nunca se queda con números viejos y cada tabla lleva su fecha.
import { repartoPorPeriodos, generarLecturas, type TipoPerfil } from "@lst/tarifa";
import { dias, factorImpuestos, festivos, regulados, catalogoActualizado } from "./datos";
import { ESCENARIOS, PERIODO_PRECIOS, filaPvpc, filasEscenario, paraHogar, tipoTexto, urlTarifa, type Escenario } from "./catalogo";
import { eur, eur2, fechaMedia, hoyMadrid, num, pct } from "./formato";
import { mediana } from "./informe-calculo";
import { marca, nombrePlan, type Fila } from "./ranking";

const hoy = hoyMadrid();
const medio = ESCENARIOS[1];
const libres = (e: Escenario) => filasEscenario(e).filter((f) => f.tarifa.tipo !== "pvpc" && paraHogar(f, e)).sort((a, b) => a.anual - b.anual);
const nombre = (f: Fila) => `${marca(f.tarifa.comercializadora)} · ${nombrePlan(f.tarifa.nombre)}`;
const enlace = (f: Fila) => (f.tarifa.tipo === "pvpc" ? `<a href="/precio-luz-hoy/">PVPC (tarifa regulada)</a>` : `<a href="${urlTarifa(f.tarifa)}">${nombre(f)}</a>`);

const tabla = (cab: string[], filas: string[][]) =>
  `<table><thead><tr>${cab.map((c, i) => `<th scope="col"${i ? ' class="r"' : ""}>${c}</th>`).join("")}</tr></thead><tbody>${filas
    .map((f) => `<tr>${f.map((c, i) => (i ? `<td class="r num${c.replace(/<br>.*|<[^>]+>/g, "").length < 15 ? " cifra" : ""}">${c}</td>` : `<td>${c}</td>`)).join("")}</tr>`)
    .join("")}</tbody></table>`;
const mayus = (t: string) => t[0].toUpperCase() + t.slice(1);
const nota = (t: string) => `<br><span class="caption">${t}</span>`;
const pie = (extra = "") =>
  `<p class="caption">Cálculo propio de ComparadorTarifaLuz del ${fechaMedia(hoy)}, con el catálogo del ${fechaMedia(catalogoActualizado)} y los precios de Red Eléctrica del ${fechaMedia(PERIODO_PRECIOS.desde)} al ${fechaMedia(PERIODO_PRECIOS.hasta)}. Impuestos incluidos y sin promociones.${extra ? ` ${extra}` : ""}</p>`;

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

// ---------- Claves ----------

const frases: Record<string, () => string> = {
  baratas,
  "gasto-mes": gastoMes,
  "fijo-periodos": fijoPeriodos,
  "kw-tabla": kwTabla,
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

/** Cambia cada {{clave}} por su texto o su tabla. Falla el build si la clave no existe. */
export const rellenar = (texto: string): string =>
  texto.replace(/<p>\{\{([\w-]+)\}\}<\/p>|\{\{([\w-]+)\}\}/g, (_, bloque: string, suelta: string) => {
    const f = frases[bloque ?? suelta];
    if (!f) throw new Error(`Guías: no existe el dato {{${bloque ?? suelta}}} (lib/datos-guias.ts)`);
    const html = f();
    return bloque && !html.startsWith("<") ? `<p>${html}</p>` : html;
  });

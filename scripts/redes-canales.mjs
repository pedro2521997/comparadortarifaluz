// Publicaciones extra de los canales de Telegram (las usa scripts/redes.mjs). Solo Telegram: en X cada tuit cuesta.
//
//   Canal de la luz (BOT_LUZ_CANAL):  ~8 h la luz de hoy · ~13 h consejo del día · ~21 h la luz de mañana
//   Canal powerpricenow:              ~13 h gasolina y diésel · ~18 h provincia del día · ~21 h la luz de mañana
//
// El consejo cambia con el día de la semana: lunes y jueves, la tarifa más barata (dos consumos distintos);
// martes y viernes, lo que cuesta un aparato hoy según la hora; miércoles y sábado, una guía; domingo, la semana.
// Todo sale de datos reales: precios del repositorio, /datos/bot.json de la web de la luz y /data/bot-es/ de la global.

import { existsSync, readFileSync, readdirSync } from "node:fs";

const DATA = new URL("../data/", import.meta.url);
const GUIAS = new URL("../apps/web/src/guias/", import.meta.url);
const LUZ = "https://comparadortarifaluz.es";
const PPN = "https://powerpricenow.com";

const num = (v, d = 3) => v.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const eur = (v) => `${Math.round(v).toLocaleString("es-ES")} €`;
const hh = (h) => `${String(h % 24).padStart(2, "0")}:00`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sumarDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fechaLarga = (f) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${f}T12:00:00Z`)).replace(",", "");
/** Número de día (para rotar aparatos, guías y provincias sin repetir en semanas). */
const nDia = (f) => Math.floor(Date.parse(`${f}T12:00:00Z`) / 864e5);
export const diaSemana = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();

export function precios(fecha) {
  const u = new URL(`precios/${fecha}.json`, DATA);
  return existsSync(u) ? JSON.parse(readFileSync(u, "utf8")).precios : null;
}

function franja(p, horas, cara = false) {
  let mejor = null;
  for (let h = 0; h + horas <= p.length; h++) {
    const t = p.slice(h, h + horas);
    if (t.some((x) => x == null)) continue;
    const m = t.reduce((a, b) => a + b, 0) / horas;
    if (!mejor || (cara ? m > mejor.media : m < mejor.media)) mejor = { inicio: h, media: m };
  }
  return mejor;
}
const media = (p) => {
  const v = p.filter((x) => x != null);
  return v.reduce((a, b) => a + b, 0) / v.length;
};

async function json(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

// ---------------- Canal de la luz: la luz de hoy (mañana) ----------------

export function publicacionLuzHoy(hoy, imagenLuz) {
  const p = precios(hoy);
  if (!p || p.filter((v) => v != null).length < 23) return null;
  const b = franja(p, 2), c = franja(p, 2, true), b3 = franja(p, 3);
  return {
    clave: "luz-hoy",
    fecha: hoy,
    redes: ["telegramLuz"],
    texto: [
      `☀️ Buenos días. La luz hoy, ${fechaLarga(hoy)} (PVPC)`,
      ``,
      `🟢 Lo más barato: de ${hh(b.inicio)} a ${hh(b.inicio + 2)} (${num(b.media)} €/kWh)`,
      `🔴 Lo más caro: de ${hh(c.inicio)} a ${hh(c.inicio + 2)} (${num(c.media)} €/kWh)`,
      `📊 Media del día: ${num(media(p))} €/kWh`,
      ``,
      `🧺 Lavadora, lavavajillas o secadora: mejor de ${hh(b3.inicio)} a ${hh(b3.inicio + 3)}.`,
    ].join("\n"),
    svg: imagenLuz(hoy, p, "Precio de la luz hoy"),
    botones: [
      [{ text: "⚡ Ver el precio hora a hora", url: `${LUZ}/precio-luz-hoy/` }],
      [{ text: "⏰ ¿Qué periodo es ahora?", url: `${LUZ}/periodo-luz-ahora/` }],
    ],
  };
}

// ---------------- Canal de la luz: consejo del día ----------------

function guias() {
  if (!existsSync(GUIAS)) return [];
  return readdirSync(GUIAS)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const t = readFileSync(new URL(f, GUIAS), "utf8");
      const campo = (k) => t.match(new RegExp(`^${k}: "(.*)"$`, "m"))?.[1]?.replace(/\\"/g, '"');
      return { slug: f.slice(0, -3), titulo: campo("titulo"), respuesta: campo("respuesta") };
    })
    .filter((g) => g.titulo && g.respuesta);
}

function consejoTarifa(hoy, bot, consumo, potencia, quien) {
  const lista = bot.rankings[`${consumo}-${potencia}`];
  if (!lista?.length) return null;
  const pvpc = lista.find((t) => /pvpc/i.test(t.n));
  const top = lista.filter((t) => t !== pvpc).slice(0, 5);
  return {
    texto: [
      `🏆 <b>Las 5 tarifas de luz más baratas</b> ${quien}`,
      `(${consumo.toLocaleString("es-ES")} kWh al año y ${potencia.toLocaleString("es-ES")} kW, con impuestos, con los precios del último año)`,
      ``,
      ...top.map((t, i) => `${["🥇", "🥈", "🥉", "4.", "5."][i]} <a href="${LUZ}${t.url}?utm_source=telegram&utm_medium=social&utm_campaign=consejo">${esc(t.m)} · ${esc(t.n)}</a>: ${eur(t.anual)}/año`),
      pvpc ? `\nLa tarifa regulada (PVPC) saldría por ${eur(pvpc.anual)}/año.` : null,
      `\n¿Gastas otra cantidad? Pregúntale al bot o compara con tu consumo real en la web.`,
    ]
      .filter((x) => x != null)
      .join("\n"),
    botones: [[{ text: "🔍 Comparar con mi consumo", url: `${LUZ}/comparador/` }], [{ text: "📋 Todas las tarifas", url: `${LUZ}/tarifas/` }]],
  };
}

function consejoAparato(hoy, bot) {
  const p = precios(hoy);
  // Los que se pueden poner a otra hora y gastan lo bastante para que se note, con su artículo.
  const FRASE = { lavadora: "poner la lavadora", secadora: "poner la secadora", lavavajillas: "poner el lavavajillas", horno: "usar el horno", "termo-electrico": "calentar el agua con el termo", "cargador-coche-electrico": "cargar el coche eléctrico", plancha: "planchar", "freidora-de-aire": "usar la freidora de aire", "patinete-electrico": "cargar el patinete eléctrico", "bicicleta-electrica": "cargar la bicicleta eléctrica", "depuradora-piscina": "tener en marcha la depuradora de la piscina", "manta-electrica": "usar la manta eléctrica", "toallero-electrico": "encender el toallero eléctrico" };
  const lista = bot.aparatos.filter((a) => a.slug in FRASE);
  if (!p || !lista.length) return null;
  const a = lista[Math.floor(nDia(hoy) / 2) % lista.length];
  const b = franja(p, 2), c = franja(p, 2, true);
  const coste = (precio) => a.kwh * precio * bot.impuestos;
  const usos = a.tipo === "ciclo" ? (/^cargar/.test(FRASE[a.slug]) ? "una carga" : "un ciclo") : "un día de uso";
  return {
    texto: [
      `${/^cargar/.test(FRASE[a.slug]) ? "🔌" : "🧺"} <b>¿Cuánto cuesta hoy ${FRASE[a.slug]}?</b>`,
      ``,
      `Gasta unos ${num(a.kwh, 2)} kWh en ${usos}. Hoy, con la tarifa regulada (PVPC), impuestos incluidos:`,
      `🟢 De ${hh(b.inicio)} a ${hh(b.inicio + 2)}: ${num(coste(b.media), 2)} €`,
      `🔴 De ${hh(c.inicio)} a ${hh(c.inicio + 2)}: ${num(coste(c.media), 2)} €`,
      ``,
      `Elegir bien la hora sale ${Math.round((1 - b.media / c.media) * 100)} % más barato. Con tarifa de precio fijo pagas lo mismo a cualquier hora.`,
    ].join("\n"),
    botones: [[{ text: `Ver ${a.n.toLowerCase()}: al mes y al año`, url: `${LUZ}/cuanto-gasta/${a.slug}/` }], [{ text: "⚡ Precio de la luz hoy", url: `${LUZ}/precio-luz-hoy/` }]],
  };
}

function consejoGuia(hoy) {
  const lista = guias();
  if (!lista.length) return null;
  const g = lista[Math.floor(nDia(hoy) / 3) % lista.length];
  return {
    texto: [`📚 <b>${esc(g.titulo)}</b>`, ``, esc(g.respuesta)].join("\n"),
    botones: [[{ text: "📖 Leer la guía completa", url: `${LUZ}/guias/${g.slug}/` }], [{ text: "📚 Todas las guías", url: `${LUZ}/guias/` }]],
  };
}

function consejoSemana(hoy) {
  const semana = (desde) =>
    Array.from({ length: 7 }, (_, i) => sumarDias(desde, i))
      .map((f) => ({ f, p: precios(f) }))
      .filter((x) => x.p);
  const esta = semana(sumarDias(hoy, -6)), pasada = semana(sumarDias(hoy, -13));
  if (esta.length < 6 || pasada.length < 6) return null;
  const m = (s) => s.reduce((a, x) => a + media(x.p), 0) / s.length;
  const ma = m(esta), mp = m(pasada), d = ((ma - mp) / mp) * 100;
  const orden = [...esta].sort((a, b) => media(a.p) - media(b.p));
  return {
    texto: [
      `📅 <b>La luz esta semana</b>`,
      ``,
      `Media: ${num(ma)} €/kWh, ${Math.abs(d) < 0.5 ? "igual que" : `un ${num(Math.abs(d), 1)} % ${d > 0 ? "más cara" : "más barata"} que`} la semana pasada.`,
      `🟢 Día más barato: ${fechaLarga(orden[0].f)} (${num(media(orden[0].p))} €/kWh)`,
      `🔴 Día más caro: ${fechaLarga(orden.at(-1).f)} (${num(media(orden.at(-1).p))} €/kWh)`,
      ``,
      `Cada tarde publico aquí el precio de mañana. ¡Buen domingo!`,
    ].join("\n"),
    botones: [[{ text: "📈 Histórico del precio de la luz", url: `${LUZ}/precio-luz-hoy/` }]],
  };
}

export async function publicacionConsejo(hoy) {
  const d = diaSemana(hoy);
  let c = null;
  if (d === 0) c = consejoSemana(hoy);
  else if (d === 3 || d === 6) c = consejoGuia(hoy);
  else {
    const bot = await json(`${LUZ}/datos/bot.json`);
    if (bot) c = d === 1 ? consejoTarifa(hoy, bot, 2500, 4.6, "para un hogar medio") : d === 4 ? consejoTarifa(hoy, bot, 1500, 3.45, "para un piso pequeño") : consejoAparato(hoy, bot);
  }
  c ??= consejoGuia(hoy);
  return c && { clave: "consejo", fecha: hoy, redes: ["telegramLuz"], html: true, ...c };
}

// ---------------- Canal powerpricenow: provincia del día ----------------

export async function publicacionProvincia(hoy) {
  const ind = await json(`${PPN}/data/bot-es/indice.json`);
  if (!ind || ind.fecha !== hoy) return null;
  const lista = ind.provincias.filter((p) => p.top95.length && p.g95);
  const p = lista[(nDia(hoy) * 7) % lista.length];
  const u = (ruta) => `${PPN}${ruta}?utm_source=telegram&utm_medium=social&utm_campaign=provincia`;
  // Cada gasolinera: [nombre, municipio, dirección, lat, lon, gasolina 95, diésel, ruta] (apps/global/src/lib/bot-es.ts).
  const top = (lista, k) => lista.map((s, i) => `${["🥇", "🥈", "🥉"][i]} ${num(s[k])} €/l · <a href="${u(s[7])}">${esc(s[0])}</a>, ${esc(s[1])}`);
  const vs = (k) => (p[k].media < ind.nacional[k].media ? "por debajo" : "por encima");
  return {
    clave: "provincia",
    fecha: hoy,
    redes: ["telegram"],
    html: true,
    texto: [
      `📍 <b>Provincia del día: ${esc(p.n)}</b>`,
      ``,
      `Gasolina 95: ${num(p.g95.media)} €/l de media, ${vs("g95")} de la de España (${num(ind.nacional.g95.media)}).`,
      p.diesel ? `Diésel: ${num(p.diesel.media)} €/l, ${vs("diesel")} de la de España (${num(ind.nacional.diesel.media)}).` : ``,
      ``,
      `<b>Gasolina 95 más barata</b>`,
      ...top(p.top95, 5),
      p.topDiesel.length ? `\n<b>Diésel más barato</b>` : ``,
      ...top(p.topDiesel, 6),
      ``,
      `¿No es tu provincia? Mándale tu ubicación al bot y te dice las más baratas cerca de ti.`,
    ]
      .filter((x, i, a) => x !== `` || a[i - 1] !== ``)
      .join("\n"),
    botones: [[{ text: `⛽ Todas las gasolineras de ${p.n}`, url: `${PPN}${p.url}` }], [{ text: "🗺️ Mapa de gasolineras", url: `${PPN}/es/mapa-gasolineras/` }]],
  };
}

// ---------------- Promoción cruzada (una vez por semana en cada canal) ----------------

/** Viernes en el canal de la luz: el de gasolina para el fin de semana. Sábado en el de gasolina: el de la luz. */
export function publicacionPromo(hoy) {
  const d = diaSemana(hoy);
  if (d === 5)
    return {
      clave: "promo-gasolina",
      fecha: hoy,
      redes: ["telegramLuz"],
      html: true,
      texto: [
        `🚗 <b>¿Coges el coche este fin de semana?</b>`,
        ``,
        `En nuestro canal hermano, <b>PowerPriceNow</b>, publicamos cada día el precio de la gasolina y el diésel en España y las gasolineras más baratas de una provincia.`,
        ``,
        `Y su bot te dice la gasolinera más barata a tu alrededor: le mandas tu ubicación y listo. Entre la más cara y la más barata de una misma zona suele haber 10 o 15 € por depósito.`,
      ].join("\n"),
      botones: [[{ text: "⛽ Unirme a PowerPriceNow", url: "https://t.me/powerpricenow" }], [{ text: "🗺️ Mapa de gasolineras", url: `${PPN}/es/mapa-gasolineras/` }]],
    };
  if (d === 6)
    return {
      clave: "luz-promo",
      fecha: hoy,
      redes: ["telegram"],
      html: true,
      texto: [
        `💡 <b>¿Sabes a qué hora sale más barato poner la lavadora?</b>`,
        ``,
        `Con la tarifa regulada (PVPC), entre la hora más cara y la más barata del día la luz puede costar el doble. En nuestro canal hermano, <b>ComparadorTarifaLuz</b>, te lo decimos cada mañana, y cada tarde el precio de mañana.`,
        ``,
        `También publicamos las tarifas más baratas del momento y cuánto cuesta usar cada aparato.`,
      ].join("\n"),
      botones: [[{ text: "⚡ Unirme a ComparadorTarifaLuz", url: "https://t.me/comparadortarifaluz" }], [{ text: "💡 Precio de la luz hoy", url: `${LUZ}/precio-luz-hoy/` }]],
    };
  return null;
}

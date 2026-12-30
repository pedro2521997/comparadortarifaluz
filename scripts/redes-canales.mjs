// Publicaciones extra de los canales de Telegram (las usa scripts/redes.mjs). Solo Telegram: en X cada tuit cuesta.
//
//   ~8 h la luz de hoy · ~13 h consejo del día · ~21 h la luz de mañana
//   Los avisos que solo salen cuando hay algo que contar están en scripts/redes-avisos.mjs.
//
// El consejo cambia con el día de la semana: lunes y jueves, la tarifa más barata (dos consumos distintos);
// martes y viernes, lo que cuesta un aparato hoy según la hora; miércoles y sábado, una guía; domingo, la semana.
// Todo sale de datos reales: precios del repositorio, y /datos/bot.json de la web.

import { existsSync, readFileSync, readdirSync } from "node:fs";

const DATA = new URL("../data/", import.meta.url);
const GUIAS = new URL("../apps/web/src/guias/", import.meta.url);
export const LUZ = "https://comparadortarifaluz.es";
const PPN = "https://powerpricenow.com";

export const num = (v, d = 3) => v.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
export const eur = (v) => `${Math.round(v).toLocaleString("es-ES")} €`;
export const hh = (h) => `${String(h % 24).padStart(2, "0")}:00`;
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const sumarDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const fechaLarga = (f) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${f}T12:00:00Z`)).replace(",", "");
/** Número de día (para rotar aparatos, guías y provincias sin repetir en semanas). */
const nDia = (f) => Math.floor(Date.parse(`${f}T12:00:00Z`) / 864e5);
export const diaSemana = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();

export function precios(fecha) {
  const u = new URL(`precios/${fecha}.json`, DATA);
  return existsSync(u) ? JSON.parse(readFileSync(u, "utf8")).precios : null;
}

export function franja(p, horas, cara = false) {
  let mejor = null;
  for (let h = 0; h + horas <= p.length; h++) {
    const t = p.slice(h, h + horas);
    if (t.some((x) => x == null)) continue;
    const m = t.reduce((a, b) => a + b, 0) / horas;
    if (!mejor || (cara ? m > mejor.media : m < mejor.media)) mejor = { inicio: h, media: m };
  }
  return mejor;
}
export const media = (p) => {
  const v = p.filter((x) => x != null);
  return v.reduce((a, b) => a + b, 0) / v.length;
};

export async function json(url) {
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
  return readdirSync(GUIAS)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const t = readFileSync(new URL(f, GUIAS), "utf8");
      const campo = (k) => t.match(new RegExp(`^${k}: "(.*)"$`, "m"))?.[1]?.replace(/\\"/g, '"');
      return { slug: f.slice(0, -3), titulo: campo("titulo"), respuesta: campo("respuesta") };
    })
    // Las guías con cifras del día ({{clave}}) solo se resuelven en el build de la web: aquí saldría la clave tal cual.
    .filter((g) => g.titulo && g.respuesta && !`${g.titulo}${g.respuesta}`.includes("{{"));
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

// ---------------- Promoción (una vez por semana cada una) ----------------

const CANAL_LUZ = "https://t.me/comparadortarifaluz";
/** Lo que recibe la otra persona al pulsar «Enviar». */
const RECOMENDACION = "Este canal gratis de Telegram avisa cada día de las horas más baratas de la luz de hoy y de mañana:";
/** Cuatro textos que se turnan, para no repetir el mismo todos los domingos. */
const COMPARTIR = [
  ["🙌 <b>¿Nos ayudas a crecer?</b>", "En ComparadorTarifaLuz queremos que más gente sepa a qué hora le sale más barata la luz. Si invitas a una sola persona al canal, ya nos ayudas muchísimo. ¡Es gratis para todos!"],
  ["👨‍👩‍👧 <b>¡Comparte el canal con los tuyos!</b>", "¿Tienes un grupo de familia, de amigos o de vecinos? Al equipo de ComparadorTarifaLuz nos encantaría que les pasaras este canal: verán gratis, cada día, las mejores horas para poner la lavadora. ¡Gracias por ayudarnos!"],
  ["💚 <b>¡Queremos llegar a más gente!</b>", "Cada día publicamos aquí, gratis, las horas más baratas de la luz. Si te resulta útil, el equipo de ComparadorTarifaLuz te agradecería mucho que compartieras el canal con tu familia y tus amigos. ¡Es solo un momento y nos ayudas un montón!"],
  ["💡 <b>¡Gracias por estar aquí!</b>", "Si el canal te ayuda a elegir mejor cuándo usar la luz, compártelo con alguien a quien también le venga bien. Es gratuito, y para el equipo de ComparadorTarifaLuz cada persona nueva cuenta."],
];

/** Domingo: invitación a compartir el canal, con botones que abren WhatsApp o Telegram con el mensaje ya escrito. */
function invitacionCompartir(hoy) {
  const [titulo, cuerpo] = COMPARTIR[Math.floor(nDia(hoy) / 7) % COMPARTIR.length];
  return {
    clave: "compartir",
    fecha: hoy,
    redes: ["telegramLuz"],
    html: true,
    texto: [titulo, ``, cuerpo].join("\n"),
    botones: [
      [{ text: "💬 Enviar por WhatsApp", url: `https://wa.me/?text=${encodeURIComponent(`${RECOMENDACION} ${CANAL_LUZ}`)}` }],
      [{ text: "📲 Enviar por Telegram", url: `https://t.me/share/url?url=${encodeURIComponent(CANAL_LUZ)}&text=${encodeURIComponent(RECOMENDACION)}` }],
    ],
  };
}

/** Domingo: compartir este canal. Viernes: el canal de gasolina, para el fin de semana. (El sábado, el de gasolina invita a este: eso lo publica su repositorio.) */
export function publicacionPromo(hoy) {
  const d = diaSemana(hoy);
  if (d === 0) return invitacionCompartir(hoy);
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
  return null;
}

// Bot de Telegram de ComparadorTarifaLuz (@… el que se cree con BotFather; token en el secreto BOT_LUZ_TOKEN).
// Telegram llama a POST /api/telegram/luz con cada mensaje (webhook, ver .github/workflows/bots.yml).
//
// Qué hace: precio de hoy y de mañana con la tabla hora a hora, si ahora es buen momento, la mejor tarifa según
// el consumo y la potencia, las tarifas de una compañía, cuánto cuesta usar un aparato ahora o en la mejor hora,
// guías y un aviso diario con el precio de mañana. Siempre con botones hacia la web.
// Sin IA: entiende palabras clave (compañías, aparatos, «mañana», «tarifa»…); si no entiende, enseña el menú.

import { ekwh, fechaLarga, hoyMadrid, horaMadrid, sumarDias } from "../../web/src/lib/formato";
import { periodoEnergia, NOMBRE_PERIODO } from "../../../packages/tarifa/src/periodos";

export type Precios = (number | null)[];

export interface DatosBot {
  referencia: { anual: number; potencia: number };
  consumos: number[];
  potencias: number[];
  impuestos: number;
  festivos: string[];
  rankings: Record<string, { n: string; m: string; url: string; anual: number }[]>;
  catalogo: { n: string; m: string; tipo: string; url: string; anual: number }[];
  marcas: { m: string; url: string }[];
  aparatos: { slug: string; n: string; kwh: number; tipo: string; desplazable: boolean }[];
  guias: { slug: string; t: string; cat?: string }[];
}

export interface EntornoBot {
  token: string;
  web: string;
  datos: () => Promise<DatosBot>;
  precios: (fecha: string) => Promise<Precios | null>;
  /** Aviso de la tarde con el precio de mañana. */
  avisos: Suscripcion;
  /** Aviso cuando va a empezar la franja barata del día. */
  hora: Suscripcion;
}

interface Suscripcion { alta: (chat: number) => Promise<void>; baja: (chat: number) => Promise<void>; esta: (chat: number) => Promise<boolean> }
type Boton = { text: string; url?: string; callback_data?: string };
type Teclado = Boton[][];
interface Respuesta { texto: string; teclado?: Teclado }

// ---------------- Telegram ----------------

export async function telegram(token: string, metodo: string, cuerpo: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  return { ok: r.ok, status: r.status, json: (await r.json().catch(() => ({}))) as { description?: string } };
}

/** Clave que Telegram manda en cada llamada al webhook: se deriva del token (el mismo cálculo en bots.yml). */
export async function secretoWebhook(token: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`webhook:${token}`));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const eur = (n: number, d = 2) => `${n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

// ---------------- Enlaces ----------------

const utm = (e: EntornoBot, ruta: string, campana: string) => `${e.web}${ruta}?utm_source=telegram&utm_medium=bot&utm_campaign=${campana}`;
const MENU: Boton = { text: "☰ Menú", callback_data: "menu" };

// ---------------- Precio del día ----------------

function franja(p: Precios, horas: number, desde = 0, cara = false) {
  let mejor: { inicio: number; media: number } | null = null;
  for (let h = desde; h + horas <= p.length; h++) {
    const t = p.slice(h, h + horas);
    if (t.some((x) => x == null)) continue;
    const m = (t as number[]).reduce((a, b) => a + b, 0) / horas;
    if (!mejor || (cara ? m > mejor.media : m < mejor.media)) mejor = { inicio: h, media: m };
  }
  return mejor;
}

export const mejorFranjaBot = franja;

/** Las 2 horas seguidas más baratas de las que uno está despierto (de 8 a 23 h): a las 4 de la mañana nadie pone la lavadora. */
export const franjaDeDia = (p: Precios, horas = 2) => franja(p.slice(0, 23), horas, 8);

/** Lo que cambia de un día a otro y sirve para decidir. */
export function notasDia(fecha: string, p: Precios, festivos: string[]): string[] {
  const d = franjaDeDia(p, 3);
  const bajas = p.filter((x) => x != null && x < 0.08).length;
  return [
    d ? `🧺 Lavadora, sin madrugar: de ${hh(d.inicio)} a ${hh(d.inicio + 3)}` : "",
    bajas ? `⚡ ${bajas === 1 ? "Una hora" : `${bajas} horas`} por debajo de 0,08 €/kWh` : "",
    festivos.includes(fecha) ? "🎉 Festivo nacional: peajes de valle las 24 horas" : "",
  ].filter(Boolean);
}

/** Tabla de 24 horas en monoespaciado: color por tercio, precio y barra. */
export function tablaHoras(p: Precios, ahora: number | null): string {
  const v = p.filter((x): x is number => x != null);
  const orden = [...v].sort((a, b) => a - b);
  const t1 = orden[Math.floor(v.length / 3)], t2 = orden[Math.floor((2 * v.length) / 3)];
  const max = Math.max(...v);
  const filas = p.map((x, h) => {
    if (x == null) return `   ${String(h).padStart(2, "0")}h   —`;
    const color = x < t1 ? "🟢" : x < t2 ? "🟡" : "🔴";
    const barra = "█".repeat(Math.max(1, Math.round((Math.max(x, 0) / max) * 10)));
    return `${color} ${String(h).padStart(2, "0")}h ${x.toFixed(3).replace(".", ",")} ${barra}${h === ahora ? " ◀ ahora" : ""}`;
  });
  return `<pre>${filas.join("\n")}</pre>`;
}

async function precioDia(e: EntornoBot, cual: "hoy" | "manana"): Promise<Respuesta> {
  const hoy = hoyMadrid();
  const fecha = cual === "hoy" ? hoy : sumarDias(hoy, 1);
  const p = await e.precios(fecha);
  const otro: Boton = cual === "hoy" ? { text: "🌙 Mañana", callback_data: "manana" } : { text: "💡 Hoy", callback_data: "hoy" };
  if (!p) {
    return {
      texto: `🌙 El precio de mañana aún no está publicado.\n\nRed Eléctrica lo publica cada tarde, hacia las 20:15. Activa el aviso diario y te lo mando en cuanto salga.`,
      teclado: [[{ text: "🔔 Activar aviso diario", callback_data: "avisos:si" }], [{ text: "💡 Precio de hoy", callback_data: "hoy" }, MENU]],
    };
  }
  const v = p.filter((x): x is number => x != null);
  const media = v.reduce((a, b) => a + b, 0) / v.length;
  const barata = franja(p, 2)!, cara = franja(p, 2, 0, true)!;
  const ruta = cual === "hoy" ? "/precio-luz-hoy/" : "/precio-luz-manana/";
  return {
    texto: [
      `<b>${cual === "hoy" ? "💡 Precio de la luz hoy" : "🌙 Precio de la luz mañana"}</b>, ${esc(fechaLarga(fecha))}`,
      `PVPC en €/kWh, sin impuestos.`,
      ``,
      `🟢 Más barato: ${hh(barata.inicio)}–${hh(barata.inicio + 2)} (${ekwh(barata.media)})`,
      `🔴 Más caro: ${hh(cara.inicio)}–${hh(cara.inicio + 2)} (${ekwh(cara.media)})`,
      `📊 Media del día: ${ekwh(media)}`,
      ...notasDia(fecha, p, await e.datos().then((d) => d.festivos).catch(() => [])),
      tablaHoras(p, cual === "hoy" ? horaMadrid() : null),
    ].join("\n"),
    teclado: [
      [{ text: "📈 Ver el gráfico y el análisis", url: utm(e, ruta, `bot-${cual}`) }],
      [otro, { text: "⏰ ¿Y ahora?", callback_data: "ahora" }],
      [{ text: "🏆 Mejor tarifa para mí", callback_data: "t" }, MENU],
    ],
  };
}

async function ahora(e: EntornoBot): Promise<Respuesta> {
  const hoy = hoyMadrid(), h = horaMadrid();
  const p = await e.precios(hoy);
  if (!p || p[h] == null) return { texto: "No tengo todavía el precio de hoy. Prueba en unos minutos.", teclado: [[MENU]] };
  const pm = await e.precios(sumarDias(hoy, 1));
  const v = p.filter((x): x is number => x != null);
  const puesto = [...v].sort((a, b) => a - b).indexOf(p[h]!) + 1;
  const datos = await e.datos();
  const periodo = NOMBRE_PERIODO[periodoEnergia(hoy, h, new Set(datos.festivos))];
  // Próximas 2 horas más baratas desde ahora (hoy y, si ya está, mañana).
  const serie = [...p, ...(pm ?? [])];
  const prox = franja(serie, 2, h);
  const veredicto = puesto <= 6 ? "✅ Buen momento: es de las horas más baratas del día." : puesto <= 16 ? "🟡 Precio normal para hoy." : "⛔ Mal momento: es de las horas más caras del día.";
  const cuando = prox ? (prox.inicio === h ? "ya mismo" : `${prox.inicio >= 24 ? "mañana " : ""}de ${hh(prox.inicio)} a ${hh(prox.inicio + 2)}`) : null;
  return {
    texto: [
      `<b>⏰ Ahora (${hh(h)}–${hh(h + 1)})</b>: ${ekwh(p[h]!)}`,
      `Es la hora nº ${puesto} más barata de 24 · periodo <b>${periodo}</b> de los peajes.`,
      ``,
      veredicto,
      cuando ? `Las dos próximas horas más baratas: <b>${cuando}</b> (${ekwh(prox!.media)}).` : "",
    ].filter(Boolean).join("\n"),
    teclado: [
      [{ text: "🕒 Periodo de la luz ahora", url: utm(e, "/periodo-luz-ahora/", "bot-ahora") }],
      [{ text: "💡 Tabla de hoy", callback_data: "hoy" }, { text: "🧺 ¿Cuánto me cuesta…?", callback_data: "aparatos" }],
      [MENU],
    ],
  };
}

// ---------------- Tarifas ----------------

const nombreConsumo = (c: number) => `${c.toLocaleString("es-ES")} kWh/año (≈${Math.round(c / 12)} al mes)`;

async function tarifa(e: EntornoBot, partes: string[]): Promise<Respuesta> {
  const d = await e.datos();
  const [c, p] = partes.map(Number);
  if (!c) {
    return {
      texto: "<b>🏆 Mejor tarifa para ti</b>\n\n¿Cuánta luz gastas al año? Lo pone en tu factura («consumo anual») o en tu área de cliente. Si no lo sabes, un piso de 2–3 personas suele gastar unos 2.500 kWh.",
      teclado: [...d.consumos.map((x) => [{ text: nombreConsumo(x), callback_data: `t:${x}` }]), [MENU]],
    };
  }
  if (!p) {
    return {
      texto: `Consumo: <b>${nombreConsumo(c)}</b>.\n\n¿Qué potencia tienes contratada? Viene en la factura («potencia contratada», en kW).`,
      teclado: [d.potencias.map((x) => ({ text: `${x.toLocaleString("es-ES")} kW`, callback_data: `t:${c}:${x}` })), [{ text: "↩️ Cambiar consumo", callback_data: "t" }, MENU]],
    };
  }
  const lista = d.rankings[`${c}-${p}`] ?? [];
  if (!lista.length) return { texto: "No tengo esa combinación. Prueba otra.", teclado: [[{ text: "↩️ Volver", callback_data: "t" }]] };
  const pvpc = lista.find((t) => /pvpc/i.test(t.n));
  return {
    texto: [
      `<b>🏆 Tarifas más baratas</b> para ${nombreConsumo(c)} y ${p.toLocaleString("es-ES")} kW`,
      `Coste estimado de un año con impuestos, con los precios del último año:`,
      ``,
      ...lista.slice(0, 6).map((t, i) => `${["🥇", "🥈", "🥉", "4.", "5.", "6."][i]} <a href="${utm(e, t.url, "bot-tarifa")}">${esc(t.m)} · ${esc(t.n)}</a>\n     ${eur(t.anual, 0)}/año (${eur(t.anual / 12, 0)}/mes)`),
      pvpc ? `\nLa tarifa regulada (PVPC) saldría por ${eur(pvpc.anual, 0)}/año.` : "",
      `\nCon tu fichero de consumo real el cálculo es exacto: súbelo en el comparador (gratis, sin registrarte).`,
    ].filter((x) => x !== "").join("\n"),
    teclado: [
      [{ text: "🔍 Comparar con mi consumo real", url: utm(e, "/comparador/", "bot-tarifa") }],
      [{ text: "📋 Ver todas las tarifas", url: utm(e, "/tarifas/", "bot-tarifa") }],
      [{ text: "↩️ Otra potencia", callback_data: `t:${c}` }, MENU],
    ],
  };
}

function marcaEn(d: DatosBot, texto: string) {
  const t = norm(texto);
  return d.marcas.filter((m) => {
    const n = norm(m.m);
    return t.includes(n) || (t.length >= 4 && n.split(/\s+/).some((w) => w.length >= 4 && t.split(/\s+/).includes(w)));
  });
}

function tarifasDeMarca(e: EntornoBot, d: DatosBot, m: { m: string; url: string }): Respuesta {
  const lista = d.catalogo.filter((t) => t.m === m.m).sort((a, b) => a.anual - b.anual);
  return {
    texto: [
      `<b>⚡ Tarifas de ${esc(m.m)}</b>`,
      `Coste de un año con ${d.referencia.anual.toLocaleString("es-ES")} kWh y ${d.referencia.potencia.toLocaleString("es-ES")} kW, impuestos incluidos:`,
      ``,
      ...lista.slice(0, 8).map((t) => `• <a href="${utm(e, t.url, "bot-compania")}">${esc(t.n)}</a>: ${eur(t.anual, 0)}/año`),
      lista.length > 8 ? `…y ${lista.length - 8} más en la web.` : "",
      ``,
      `La más barata del mercado para ese consumo sale por ${eur(d.catalogo[0].anual, 0)}/año (${esc(d.catalogo[0].m)}).`,
    ].filter((x) => x !== "").join("\n"),
    teclado: [[{ text: `Ver ${m.m} en la web`, url: utm(e, m.url, "bot-compania") }], [{ text: "🏆 Mejor tarifa para mí", callback_data: "t" }, MENU]],
  };
}

/** «Pago 80 € al mes»: lo que pagaría cada tipo de casa con la tarifa más barata, para ver si hay margen. */
async function pago(e: EntornoBot, euros: number): Promise<Respuesta> {
  const d = await e.datos();
  const potencia = d.referencia.potencia;
  const filas = d.consumos.map((c) => ({ c, t: d.rankings[`${c}-${potencia}`]?.[0] })).filter((x) => x.t);
  return {
    texto: [
      `<b>💶 Pagas unos ${eur(euros, 0)} al mes. ¿Es mucho?</b>`,
      ``,
      `Depende de lo que gastes. Con la tarifa más barata de hoy y ${potencia.toLocaleString("es-ES")} kW, impuestos incluidos:`,
      ...filas.map(({ c, t }) => {
        const mes = t!.anual / 12;
        return `• ${nombreConsumo(c)}: ${eur(mes, 0)}/mes ${euros > mes * 1.1 ? `→ te sobran unos ${eur(euros - mes, 0)}` : "→ vas bien"}`;
      }),
      ``,
      `Tu consumo anual viene en la factura. Con ella te decimos línea a línea si pagas de más: se lee en tu navegador, no se sube a ningún sitio.`,
    ].join("\n"),
    teclado: [[{ text: "🧾 Revisar mi factura", url: utm(e, "/entender-factura-luz/", "bot-pago") }], [{ text: "🏆 Mejor tarifa para mí", callback_data: "t" }, MENU]],
  };
}

// ---------------- La semana ----------------

async function semana(e: EntornoBot): Promise<Respuesta> {
  const hoy = hoyMadrid();
  const dias = (await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    const f = sumarDias(hoy, i - 6);
    const v = ((await e.precios(f).catch(() => null)) ?? []).filter((x): x is number => x != null);
    return v.length >= 23 ? { f, m: v.reduce((a, b) => a + b, 0) / v.length } : null;
  }))).filter((x): x is { f: string; m: number } => !!x);
  if (dias.length < 2) return { texto: "No tengo todavía los precios de la semana. Prueba en unos minutos.", teclado: [[MENU]] };
  const min = Math.min(...dias.map((d) => d.m)), max = Math.max(...dias.map((d) => d.m));
  const corto = (f: string) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", weekday: "short", day: "2-digit" }).format(new Date(`${f}T12:00:00Z`)).replace(",", "").padEnd(6);
  return {
    texto: [
      `<b>📅 La luz en los últimos ${dias.length} días</b>`,
      `Media de cada día (PVPC, sin impuestos)`,
      `<pre>${dias.map((d) => `${d.m === min ? "🟢" : d.m === max ? "🔴" : "🟡"} ${corto(d.f)} ${d.m.toFixed(3).replace(".", ",")} ${"█".repeat(Math.max(1, Math.round((d.m / max) * 10)))}`).join("\n")}</pre>`,
    ].join("\n"),
    teclado: [[{ text: "📈 Histórico del precio", url: utm(e, "/precio-luz/historico/", "bot-semana") }], [{ text: "💡 Hoy", callback_data: "hoy" }, MENU]],
  };
}

// ---------------- Aparatos ----------------

function aparatoEn(d: DatosBot, texto: string) {
  const t = norm(texto);
  return d.aparatos.find((a) => t.includes(norm(a.n)) || t.includes(a.slug.replace(/-/g, " "))) ?? d.aparatos.find((a) => norm(a.n).split(/\s+/).some((w) => w.length >= 5 && t.includes(w)));
}

async function aparato(e: EntornoBot, slug: string | null): Promise<Respuesta> {
  const d = await e.datos();
  const a = slug ? d.aparatos.find((x) => x.slug === slug) : null;
  if (!a) {
    const populares = ["lavadora", "lavavajillas", "secadora", "horno", "aire-acondicionado", "calefactor", "termo-electrico", "cargador-coche-electrico", "freidora-de-aire", "vitroceramica"];
    const lista = populares.map((s) => d.aparatos.find((x) => x.slug === s)).filter((x): x is NonNullable<typeof x> => !!x);
    const filas: Teclado = [];
    for (let i = 0; i < lista.length; i += 2) filas.push(lista.slice(i, i + 2).map((x) => ({ text: x.n, callback_data: `a:${x.slug}` })));
    return { texto: "<b>🧺 ¿Cuánto cuesta usar…?</b>\n\nElige un aparato o escríbeme su nombre (tengo " + d.aparatos.length + ").", teclado: [...filas, [{ text: "Ver todos en la web", url: utm(e, "/cuanto-gasta/", "bot-aparato") }], [MENU]] };
  }
  const hoy = hoyMadrid(), h = horaMadrid();
  const p = await e.precios(hoy);
  const pm = await e.precios(sumarDias(hoy, 1));
  const coste = (precio: number) => a.kwh * precio * d.impuestos;
  const uso = a.tipo === "ciclo" ? "un lavado o ciclo" : a.tipo === "potencia" ? "un día de uso típico" : "un día";
  const lineas = [`<b>🧺 ${esc(a.n)}</b>: ${a.kwh.toLocaleString("es-ES", { maximumFractionDigits: 2 })} kWh en ${uso}.`, ``];
  if (p && p[h] != null) {
    lineas.push(`Ahora (${hh(h)}) cuesta unos <b>${eur(coste(p[h]!))}</b> con la tarifa regulada.`);
    if (a.desplazable) {
      const serie = [...p, ...(pm ?? [])];
      const mejor = franja(serie, 2, h);
      if (mejor) lineas.push(`En la mejor hora (${mejor.inicio >= 24 ? "mañana " : ""}${hh(mejor.inicio)}) costaría ${eur(coste(mejor.media))}: ${eur(Math.max(0, coste(p[h]!) - coste(mejor.media)))} menos.`);
    }
  }
  lineas.push(``, `Con precio fijo pagas lo mismo a cualquier hora. En la web tienes el coste al mes y al año y trucos para gastar menos.`);
  return { texto: lineas.join("\n"), teclado: [[{ text: `Ver ${a.n.toLowerCase()} en la web`, url: utm(e, `/cuanto-gasta/${a.slug}/`, "bot-aparato") }], [{ text: "🧺 Otro aparato", callback_data: "aparatos" }, MENU]] };
}

// ---------------- Guías ----------------

function guiaEn(d: DatosBot, texto: string) {
  const palabras = norm(texto).split(/\W+/).filter((w) => w.length >= 5);
  if (!palabras.length) return null;
  let mejor: { g: DatosBot["guias"][number]; n: number } | null = null;
  for (const g of d.guias) {
    const t = norm(`${g.t} ${g.slug}`);
    const n = palabras.filter((w) => t.includes(w)).length;
    if (n && (!mejor || n > mejor.n)) mejor = { g, n };
  }
  return mejor && mejor.n >= Math.min(2, palabras.length) ? mejor.g : null;
}

async function guias(e: EntornoBot): Promise<Respuesta> {
  const d = await e.datos();
  return {
    texto: "<b>📚 Guías</b>\n\nLas más leídas. También puedes escribirme lo que buscas («bono social», «bajar la potencia»…).",
    teclado: [...d.guias.slice(0, 7).map((g) => [{ text: g.t.length > 60 ? g.t.slice(0, 57) + "…" : g.t, url: utm(e, `/guias/${g.slug}/`, "bot-guia") }]), [{ text: "Todas las guías", url: utm(e, "/guias/", "bot-guia") }], [MENU]],
  };
}

// ---------------- Avisos ----------------

async function avisos(e: EntornoBot, chat: number, accion: string | undefined): Promise<Respuesta> {
  if (accion === "si") await e.avisos.alta(chat);
  if (accion === "no") await e.avisos.baja(chat);
  if (accion === "hora-si") await e.hora.alta(chat);
  if (accion === "hora-no") await e.hora.baja(chat);
  const [diario, hora] = await Promise.all([e.avisos.esta(chat), e.hora.esta(chat)]);
  return {
    texto: [
      `<b>🔔 Tus avisos</b>`,
      ``,
      `${diario ? "✅" : "▫️"} <b>Precio de mañana</b>: cada tarde, en cuanto lo publica Red Eléctrica, con la tabla de las 24 horas.`,
      `${hora ? "✅" : "▫️"} <b>Hora barata</b>: un mensaje al día, un cuarto de hora antes de las dos horas más baratas entre las 8:00 y las 23:00.`,
    ].join("\n"),
    teclado: [
      [diario ? { text: "🔕 Quitar el precio de mañana", callback_data: "avisos:no" } : { text: "🔔 Activar el precio de mañana", callback_data: "avisos:si" }],
      [hora ? { text: "🔕 Quitar la hora barata", callback_data: "avisos:hora-no" } : { text: "⏰ Avisarme de la hora barata", callback_data: "avisos:hora-si" }],
      [MENU],
    ],
  };
}

// ---------------- Menú y texto libre ----------------

function menu(e: EntornoBot, saludo = false): Respuesta {
  return {
    texto: [
      saludo ? "👋 ¡Hola! Soy el bot de <b>ComparadorTarifaLuz</b>." : "<b>☰ Menú</b>",
      saludo ? "Te digo el precio de la luz hora a hora, si ahora es buen momento para poner la lavadora y qué tarifa te sale más barata. Elige o escríbeme (por ejemplo: «mañana», «Iberdrola», «lavadora»)." : "¿Qué quieres saber?",
    ].join("\n\n"),
    teclado: [
      [{ text: "💡 Precio hoy", callback_data: "hoy" }, { text: "🌙 Mañana", callback_data: "manana" }],
      [{ text: "⏰ ¿Ahora es buen momento?", callback_data: "ahora" }],
      [{ text: "🏆 Mejor tarifa para mí", callback_data: "t" }, { text: "🔎 Una compañía", callback_data: "companias" }],
      [{ text: "🧺 ¿Cuánto cuesta usar…?", callback_data: "aparatos" }, { text: "📚 Guías", callback_data: "guias" }],
      [{ text: "🔔 Avisos", callback_data: "avisos" }, { text: "📅 La semana", callback_data: "semana" }],
      [{ text: "🌐 Abrir la web", url: utm(e, "/", "bot-menu") }],
    ],
  };
}

async function companias(e: EntornoBot): Promise<Respuesta> {
  const d = await e.datos();
  const grandes = ["Iberdrola", "Endesa", "Naturgy", "Repsol", "TotalEnergies", "Octopus Energy", "Holaluz", "Lucera"];
  const lista = grandes.map((g) => d.marcas.find((m) => norm(m.m).includes(norm(g)))).filter((x): x is NonNullable<typeof x> => !!x);
  const filas: Teclado = [];
  for (let i = 0; i < lista.length; i += 2) filas.push(lista.slice(i, i + 2).map((m) => ({ text: m.m, callback_data: `m:${d.marcas.indexOf(m)}` })));
  return { texto: `<b>🔎 Compañías</b>\n\nTengo ${d.catalogo.length} tarifas de ${d.marcas.length} compañías. Elige una o escríbeme su nombre.`, teclado: [...filas, [{ text: "Todas las compañías", url: utm(e, "/comercializadoras/", "bot-compania") }], [MENU]] };
}

async function textoLibre(e: EntornoBot, chat: number, texto: string): Promise<Respuesta> {
  const t = norm(texto.trim());
  const comando = t.startsWith("/") ? t.slice(1).split(/[\s@]/)[0] : null;
  if (comando === "start") return menu(e, true);
  if (comando === "menu" || comando === "ayuda" || comando === "help") return menu(e);
  if (comando === "hoy") return precioDia(e, "hoy");
  if (comando === "manana") return precioDia(e, "manana");
  if (comando === "ahora") return ahora(e);
  if (comando === "semana") return semana(e);
  if (comando === "tarifa") return tarifa(e, []);
  if (comando === "avisos") return avisos(e, chat, undefined);
  if (comando === "guias") return guias(e);
  if (comando === "aparatos") return aparato(e, null);

  const euros = t.match(/(\d{2,4})(?:[.,]\d+)?\s*(?:€|euros?\b|eur\b)/)?.[1];
  if (euros && Number(euros) >= 10 && Number(euros) <= 1500) return pago(e, Number(euros));

  const d = await e.datos();
  const m = marcaEn(d, t);
  if (m.length === 1) return tarifasDeMarca(e, d, m[0]);
  if (m.length > 1) return { texto: "¿Cuál de estas?", teclado: [...m.slice(0, 6).map((x) => [{ text: x.m, callback_data: `m:${d.marcas.indexOf(x)}` }]), [MENU]] };
  const a = aparatoEn(d, t);
  if (a) return aparato(e, a.slug);
  if (/\bsemana\b/.test(t)) return semana(e);
  if (/\bmanana\b/.test(t)) return precioDia(e, "manana");
  if (/\bahora\b|\bmomento\b|\bya\b/.test(t)) return ahora(e);
  if (/\bhoy\b|precio|cuesta la luz|cuanto esta/.test(t)) return precioDia(e, "hoy");
  if (/tarifa|barat|compan|compar|cambiar|ahorr/.test(t)) return tarifa(e, []);
  if (/aviso|alerta|notific|avisame/.test(t)) return avisos(e, chat, undefined);
  const g = guiaEn(d, t);
  if (g) return { texto: `📚 Esto te puede servir: <b>${esc(g.t)}</b>`, teclado: [[{ text: "Leer la guía", url: utm(e, `/guias/${g.slug}/`, "bot-guia") }], [MENU]] };
  return { texto: "No te he entendido 🙈. Prueba con «hoy», «mañana», el nombre de una compañía o de un aparato, o elige en el menú.", teclado: menu(e).teclado };
}

async function boton(e: EntornoBot, chat: number, dato: string): Promise<Respuesta> {
  const [accion, ...resto] = dato.split(":");
  if (accion === "hoy") return precioDia(e, "hoy");
  if (accion === "manana") return precioDia(e, "manana");
  if (accion === "ahora") return ahora(e);
  if (accion === "semana") return semana(e);
  if (accion === "t") return tarifa(e, resto);
  if (accion === "companias") return companias(e);
  if (accion === "m") {
    const d = await e.datos();
    const m = d.marcas[Number(resto[0])];
    return m ? tarifasDeMarca(e, d, m) : companias(e);
  }
  if (accion === "aparatos") return aparato(e, null);
  if (accion === "a") return aparato(e, resto[0]);
  if (accion === "guias") return guias(e);
  if (accion === "avisos") return avisos(e, chat, resto[0]);
  return menu(e);
}

// ---------------- Entrada ----------------

interface Update {
  message?: { chat: { id: number; type: string }; text?: string; photo?: unknown; document?: unknown; voice?: unknown };
  callback_query?: { id: string; data?: string; message?: { chat: { id: number; type: string }; message_id: number } };
}

export async function atender(e: EntornoBot, u: Update) {
  if (u.callback_query) {
    const q = u.callback_query;
    await telegram(e.token, "answerCallbackQuery", { callback_query_id: q.id });
    if (!q.message) return;
    const r = await boton(e, q.message.chat.id, q.data ?? "menu");
    await telegram(e.token, "sendMessage", { chat_id: q.message.chat.id, text: r.texto, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: r.teclado ? { inline_keyboard: r.teclado } : undefined });
    return;
  }
  const m = u.message;
  if (!m || m.chat.type !== "private") return;
  // Mucha gente manda la foto o el PDF de la factura: antes se quedaba sin respuesta.
  const r = m.text
    ? await textoLibre(e, m.chat.id, m.text)
    : m.photo || m.document
      ? { texto: "🧾 ¿Es tu factura? Por privacidad, aquí no abro ficheros ni fotos.\n\nSúbela en la web y te explica cada línea: se lee en tu navegador y no sale de tu móvil.", teclado: [[{ text: "🧾 Entender mi factura", url: utm(e, "/entender-factura-luz/", "bot-factura") }], [MENU]] }
      : m.voice
        ? { texto: "🎙️ No entiendo los audios. Escríbeme, por ejemplo «hoy», «mañana» o «lavadora».", teclado: menu(e).teclado }
        : null;
  if (!r) return;
  await telegram(e.token, "sendMessage", { chat_id: m.chat.id, text: r.texto, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: r.teclado ? { inline_keyboard: r.teclado } : undefined });
}

/** Mensaje del aviso diario (precio de mañana) para los suscritos. */
export async function mensajeAviso(e: EntornoBot): Promise<Respuesta> {
  const r = await precioDia(e, "manana");
  r.teclado = [...(r.teclado ?? []).slice(0, 2), [{ text: "🔕 Desactivar aviso", callback_data: "avisos:no" }]];
  return r;
}

/** Aviso de la hora barata: el texto si a este minuto del día toca avisar (de 15 minutos antes a 30 después de empezar). */
export function mensajeHoraBarata(e: EntornoBot, p: Precios, minutos: number): Respuesta | null {
  const f = franjaDeDia(p);
  if (!f || minutos < f.inicio * 60 - 15 || minutos >= f.inicio * 60 + 30) return null;
  const v = p.filter((x): x is number => x != null);
  const ahorro = Math.round((1 - f.media / Math.max(...v)) * 100);
  return {
    texto: `⏰ <b>Hora barata: de ${hh(f.inicio)} a ${hh(f.inicio + 2)}</b>\n\n${ekwh(f.media)} con la tarifa regulada (PVPC), un ${ahorro} % menos que en la hora más cara de hoy. Buen momento para la lavadora, el lavavajillas o el horno.`,
    teclado: [[{ text: "💡 Ver todas las horas de hoy", callback_data: "hoy" }], [{ text: "🔕 Quitar este aviso", callback_data: "avisos:hora-no" }]],
  };
}

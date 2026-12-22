// Bot de Telegram de PowerPriceNow (el mismo que publica en el canal t.me/powerpricenow; token en el secreto
// TELEGRAM_BOT_TOKEN, que pone .github/workflows/bots.yml). Telegram llama a POST /api/telegram/gasolineras.
//
// Qué hace: con tu ubicación, las gasolineras más baratas a tu alrededor (gasolina 95 y diésel), con distancia,
// cómo llegar y su ficha en la web; lo mismo con un código postal, un municipio o una provincia; y el precio
// medio de hoy en España. Los datos salen del build (/data/bot-es/…, apps/global/src/lib/bot-es.ts).

const WEB = "https://powerpricenow.com";
const TESELA = 0.5;
const cache = new Map();

export async function telegram(token, metodo, cuerpo) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  return { ok: r.ok, status: r.status };
}

/** Clave que Telegram manda en cada llamada al webhook: se deriva del token (el mismo cálculo en bots.yml). */
export async function secretoWebhook(token) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`webhook:${token}`));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const eurL = (n) => `${n.toLocaleString("es-ES", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} €/l`;
const km = (n) => (n < 1 ? `${Math.round(n * 1000)} m` : `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })} km`);
const utm = (ruta, campana) => `${WEB}${ruta}${ruta.includes("?") ? "&" : "?"}utm_source=telegram&utm_medium=bot&utm_campaign=${campana}`;
const comoLlegar = (lat, lon) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
const MENU = { text: "☰ Menú", callback_data: "menu" };

export function distancia(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Lee un JSON de la web estática (con una hora de memoria en el Worker). `null` si no existe. */
async function dato(e, ruta) {
  const c = cache.get(ruta);
  if (c && Date.now() - c.cuando < 3600e3) return c.v;
  const r = await e.assets(ruta);
  const v = r.ok ? await r.json() : null;
  cache.set(ruta, { cuando: Date.now(), v });
  return v;
}

/** Gasolineras alrededor de un punto: su tesela y las vecinas si el punto está cerca del borde. */
async function alrededor(e, lat, lon, radio) {
  const ti = Math.floor(lat / TESELA), tj = Math.floor(lon / TESELA);
  const margen = 0.15;
  const fi = lat / TESELA - ti, fj = lon / TESELA - tj;
  const di = [0, ...(fi < margen ? [-1] : []), ...(fi > 1 - margen ? [1] : [])];
  const dj = [0, ...(fj < margen ? [-1] : []), ...(fj > 1 - margen ? [1] : [])];
  const listas = await Promise.all(di.flatMap((a) => dj.map((b) => dato(e, `/data/bot-es/t/${ti + a}_${tj + b}.json`))));
  return listas
    .filter(Boolean)
    .flat()
    .map((s) => ({ nombre: s[0], mun: s[1], dir: s[2], lat: s[3], lon: s[4], g95: s[5], diesel: s[6], url: s[7], d: distancia(lat, lon, s[3], s[4]) }))
    .filter((s) => s.d <= radio);
}

function lineas(lista, k, n) {
  return lista
    .filter((s) => s[k])
    .sort((a, b) => a[k] - b[k] || a.d - b.d)
    .slice(0, n)
    .map((s, i) => `${["🥇", "🥈", "🥉", "4.", "5."][i]} <b>${eurL(s[k])}</b> · <a href="${utm(s.url, "bot-cerca")}">${esc(s.nombre)}</a>, ${esc(s.mun)} (${km(s.d)}) · <a href="${comoLlegar(s.lat, s.lon)}">cómo llegar</a>`);
}

async function cerca(e, lat, lon, titulo) {
  let radio = 5;
  let lista = await alrededor(e, lat, lon, radio);
  if (lista.filter((s) => s.g95 || s.diesel).length < 4) {
    radio = 15;
    lista = await alrededor(e, lat, lon, radio);
  }
  if (!lista.length) return { texto: `No encuentro gasolineras a menos de ${radio} km de ${titulo}. ¿Seguro que es en España?`, teclado: [[MENU]] };
  const ind = await dato(e, "/data/bot-es/indice.json");
  const g = lineas(lista, "g95", 5), d = lineas(lista, "diesel", 3);
  const dg = radio / 111, dl = radio / (111 * Math.cos((lat * Math.PI) / 180));
  const r = (x) => Math.round(x * 1000) / 1000;
  const mapa = `/es/mapa-gasolineras/?b=${[lon - dl, lat - dg, lon + dl, lat + dg].map(r).join(",")}`;
  const ahorro = (k) => {
    const v = lista.filter((s) => s[k]).map((s) => s[k]);
    return v.length > 1 ? (Math.max(...v) - Math.min(...v)) * 50 : 0;
  };
  const a = ahorro("g95");
  return {
    texto: [
      `<b>⛽ Gasolineras más baratas ${esc(titulo)}</b> (a menos de ${radio} km)`,
      ind ? `Precios del ${ind.fecha.split("-").reverse().join("/")} a las ${ind.hora}.` : "",
      "",
      g.length ? `<b>Gasolina 95</b>\n${g.join("\n")}` : "",
      d.length ? `\n<b>Diésel</b>\n${d.join("\n")}` : "",
      a >= 2 ? `\n💡 Entre la más barata y la más cara de la zona hay ${a.toLocaleString("es-ES", { maximumFractionDigits: 0 })} € en un depósito de 50 litros.` : "",
    ]
      .filter((x) => x !== "")
      .join("\n"),
    teclado: [[{ text: "🗺️ Verlas en el mapa", url: utm(mapa, "bot-cerca") }], [{ text: "📊 Precio medio de hoy", callback_data: "hoy" }, MENU]],
  };
}

async function hoy(e) {
  const ind = await dato(e, "/data/bot-es/indice.json");
  if (!ind) return { texto: "No tengo los precios de hoy todavía.", teclado: [[MENU]] };
  const ord = (k) => ind.provincias.filter((p) => p[k] && !/palmas|tenerife|ceuta|melilla/.test(p.k)).sort((a, b) => a[k].media - b[k].media);
  const g = ord("g95"), d = ord("diesel");
  return {
    texto: [
      `<b>📊 Gasolina y diésel hoy en España</b> (${ind.fecha.split("-").reverse().join("/")}, ${ind.hora})`,
      "",
      `Gasolina 95: <b>${eurL(ind.nacional.g95.media)}</b> de media · la más barata, ${eurL(ind.nacional.g95.min)}`,
      `Diésel: <b>${eurL(ind.nacional.diesel.media)}</b> de media · la más barata, ${eurL(ind.nacional.diesel.min)}`,
      "",
      `🟢 Provincias más baratas (gasolina 95): ${g.slice(0, 3).map((p) => `${esc(p.n)} ${eurL(p.g95.media)}`).join(", ")}`,
      `🟢 Diésel: ${d.slice(0, 3).map((p) => `${esc(p.n)} ${eurL(p.diesel.media)}`).join(", ")}`,
      `🔴 Más cara (gasolina 95): ${esc(g.at(-1).n)} ${eurL(g.at(-1).g95.media)}`,
      "",
      "Península y Baleares. Mándame tu ubicación 📍 y te digo las más baratas a tu alrededor.",
    ].join("\n"),
    teclado: [[{ text: "⛽ Precio de la gasolina hoy", url: utm("/es/precio-gasolina-hoy/", "bot-hoy") }], [{ text: "🚚 Diésel", url: utm("/es/precio-gasoil-hoy/", "bot-hoy") }, { text: "📍 Por provincia", url: utm("/es/gasolineras-baratas/", "bot-hoy") }], [MENU]],
  };
}

function provincia(p, ind) {
  const fila = (s) => `• <b>${eurL(s[5] ?? s[6])}</b> · <a href="${utm(s[7], "bot-provincia")}">${esc(s[0])}</a>, ${esc(s[1])}`;
  const filaD = (s) => `• <b>${eurL(s[6])}</b> · <a href="${utm(s[7], "bot-provincia")}">${esc(s[0])}</a>, ${esc(s[1])}`;
  const vs = (k) => (p[k] && ind.nacional[k] ? (p[k].media < ind.nacional[k].media ? "más barata" : "más cara") + " que la media de España" : "");
  return {
    texto: [
      `<b>⛽ ${esc(p.n)}</b>`,
      p.g95 ? `Gasolina 95: ${eurL(p.g95.media)} de media (${vs("g95")})` : "",
      p.diesel ? `Diésel: ${eurL(p.diesel.media)} de media (${vs("diesel")})` : "",
      "",
      p.top95.length ? `<b>Gasolina 95 más barata</b>\n${p.top95.map(fila).join("\n")}` : "",
      p.topDiesel.length ? `\n<b>Diésel más barato</b>\n${p.topDiesel.map(filaD).join("\n")}` : "",
      "\nMándame tu ubicación 📍 para ver las más cercanas.",
    ]
      .filter((x) => x !== "")
      .join("\n"),
    teclado: [[{ text: `Todas las de ${p.n}`, url: utm(p.url, "bot-provincia") }], [MENU]],
  };
}

async function buscar(e, texto) {
  const t = norm(texto).replace(/^(en|de|cerca de|gasolineras? (en|de)|gasolina (en|de))\s+/, "");
  if (/^\d{5}$/.test(t)) {
    const cps = await dato(e, "/data/bot-es/cp.json");
    const c = cps?.[t];
    return c ? cerca(e, c[0], c[1], `en el ${t} (${c[2]})`) : { texto: `No tengo gasolineras con el código postal ${t}. Prueba con el municipio o mándame tu ubicación 📍.`, teclado: [[MENU]] };
  }
  const ind = await dato(e, "/data/bot-es/indice.json");
  const prov = ind?.provincias.find((p) => p.k === t || (t.length >= 4 && p.k.startsWith(t)));
  const letra = /^[a-z]/.test(t) ? t[0] : "otros";
  const muns = (await dato(e, `/data/bot-es/m/${letra}.json`)) ?? [];
  const exactos = muns.filter((m) => m[0] === t);
  if (exactos.length === 1 && !(prov && prov.k === t)) return cerca(e, exactos[0][4], exactos[0][5], `en ${exactos[0][1]} (${exactos[0][2]})`);
  if (prov) return provincia(prov, ind);
  const parecidos = exactos.length ? exactos : muns.filter((m) => m[0].startsWith(t)).slice(0, 6);
  if (parecidos.length === 1) return cerca(e, parecidos[0][4], parecidos[0][5], `en ${parecidos[0][1]} (${parecidos[0][2]})`);
  if (parecidos.length > 1) return { texto: "¿Cuál de estos?", teclado: [...parecidos.map((m) => [{ text: `${m[1]} (${m[2]})`, callback_data: `m:${m[4]}:${m[5]}` }]), [MENU]] };
  return null;
}

function menu(saludo) {
  return {
    texto: saludo
      ? "👋 ¡Hola! Soy el bot de <b>PowerPriceNow</b>.\n\nTe digo dónde repostar más barato: mándame tu ubicación 📍 (botón de abajo o clip → Ubicación), o escríbeme tu municipio, provincia o código postal.\n\nEn el canal @powerpricenow publico cada día el precio de la gasolina y el diésel, una provincia con sus gasolineras más baratas y consejos para gastar menos."
      : "<b>☰ Menú</b>\n\nMándame tu ubicación 📍 o escribe un municipio, provincia o código postal.",
    teclado: [
      [{ text: "📊 Precio medio de hoy", callback_data: "hoy" }],
      [{ text: "🗺️ Mapa de gasolineras", url: utm("/es/mapa-gasolineras/", "bot-menu") }],
      [{ text: "📢 Canal diario", url: "https://t.me/powerpricenow" }, { text: "💡 Precio de la luz", url: "https://comparadortarifaluz.es/precio-luz-hoy/?utm_source=telegram&utm_medium=bot&utm_campaign=bot-gasolina" }],
    ],
  };
}

const UBICACION = { keyboard: [[{ text: "📍 Gasolineras baratas cerca de mí", request_location: true }]], resize_keyboard: true, is_persistent: true };

async function responder(e, u) {
  if (u.callback_query) {
    const q = u.callback_query;
    await telegram(e.token, "answerCallbackQuery", { callback_query_id: q.id });
    const [accion, a, b] = (q.data ?? "menu").split(":");
    const chat = q.message?.chat.id;
    if (!chat) return null;
    if (accion === "hoy") return { chat, r: await hoy(e) };
    if (accion === "m") return { chat, r: await cerca(e, Number(a), Number(b), "en ese municipio") };
    return { chat, r: menu(false) };
  }
  const m = u.message;
  if (!m || m.chat.type !== "private") return null;
  const chat = m.chat.id;
  if (m.location) return { chat, r: await cerca(e, m.location.latitude, m.location.longitude, "cerca de ti") };
  const texto = (m.text ?? "").trim();
  if (!texto) return null;
  const comando = texto.startsWith("/") ? norm(texto.slice(1).split(/[\s@]/)[0]) : null;
  if (comando === "start") return { chat, r: menu(true), teclado: UBICACION };
  if (comando === "menu" || comando === "ayuda" || comando === "help") return { chat, r: menu(false), teclado: UBICACION };
  if (comando === "hoy" || /\b(hoy|media|precio)\b/.test(norm(texto))) {
    const encontrado = /\b(en|de)\b/.test(norm(texto)) ? await buscar(e, norm(texto).replace(/.*\b(en|de)\s+/, "")) : null;
    return { chat, r: encontrado ?? (await hoy(e)) };
  }
  const r = await buscar(e, texto);
  return { chat, r: r ?? { texto: "No lo encuentro 🙈. Escríbeme un municipio («Getafe»), una provincia («Sevilla») o un código postal («28045»), o mándame tu ubicación 📍.", teclado: menu(false).teclado } };
}

/** Atiende una actualización de Telegram. `e` = { token, assets(ruta) → Response }. */
export async function atender(e, u) {
  const x = await responder(e, u);
  if (!x) return;
  await telegram(e.token, "sendMessage", {
    chat_id: x.chat,
    text: x.r.texto,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: x.r.teclado ?? [] },
  });
  // El botón de «mandar ubicación» va en el teclado de abajo, que se pone con un mensaje aparte.
  if (x.teclado) await telegram(e.token, "sendMessage", { chat_id: x.chat, text: "👇 O pulsa aquí para mandarme tu ubicación.", reply_markup: x.teclado });
}

// Publica en redes sociales los datos del día, sin intervención:
//  - Luz de mañana (PVPC) en cuanto Red Eléctrica la publica (ejecución de la tarde del build diario).
//  - Gasolina y diésel de hoy en España (ejecución del mediodía), con enlace a powerpricenow.com.
// Cada red solo se usa si sus secretos existen; sin ninguno, el script no hace nada.
//   X:        X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET (OAuth 1.0a, permiso de lectura y escritura)
//   Bluesky:  BLUESKY_USUARIO (p. ej. cuenta.bsky.social), BLUESKY_CLAVE (contraseña de aplicación)
//   Telegram: TELEGRAM_BOT_TOKEN, TELEGRAM_CANAL (@canal de powerpricenow)
//             BOT_LUZ_TOKEN, BOT_LUZ_CANAL (@canal de la luz; el bot de la luz, administrador del canal)
// Lo ya publicado se apunta por red en data/redes.json (va al repositorio): nunca se repite una publicación
// y, si una red falla, se reintenta en la siguiente ejecución sin duplicar las demás.
// Los textos salen de plantillas con los datos: sin IA, para que ninguna cifra sea inventada.
//
// Uso: node scripts/redes.mjs                 publica lo que toque según la hora de Madrid
//      node scripts/redes.mjs --simular [dir] genera textos e imágenes sin publicar (por defecto en ./redes-prueba)
//      node scripts/redes.mjs --forzar luz|carburantes|luz-hoy|consejo|coche|provincia|promo   ignora la hora (no lo ya publicado)

import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { publicacionCoche, publicacionConsejo, publicacionLuzHoy, publicacionPromo, publicacionProvincia } from "./redes-canales.mjs";

const DATA = new URL("../data/", import.meta.url);
const ESTADO = new URL("redes.json", DATA);

const CANAL = "https://t.me/powerpricenow";
const LUZ = "https://comparadortarifaluz.es";
const PPN = "https://powerpricenow.com/es";

/** Marca la visita como venida de la red (Telegram no manda «referer»: sin esto no se distingue en la analítica). */
export const conUtm = (url, red, campana) => `${url}?utm_source=${red}&utm_medium=social&utm_campaign=${campana}`;

// ---------------- Fechas y formato ----------------

const madrid = (d = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
};
export const sumarDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fechaTexto = (f, opciones) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...opciones }).format(new Date(`${f}T12:00:00Z`));
export const fechaLarga = (f) => fechaTexto(f, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
const fechaCorta = (f) => fechaTexto(f, { day: "numeric", month: "long" });
const num = (v, d = 3) => v.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const hh = (h) => String(h % 24).padStart(2, "0");
const pct = (a, b) => ((a - b) / b) * 100;
const flecha = (p) => (Math.abs(p) < 0.5 ? "sin cambios" : `${p > 0 ? "▲" : "▼"} ${num(Math.abs(p), 1)} %`);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Longitud de un texto tal como la cuenta X: casi todo pesa 1, emojis y otros símbolos 2, cada enlace 23. */
export function longitudX(texto) {
  let n = 0;
  const sinEnlaces = texto.replace(/https?:\/\/\S+/g, () => ((n += 23), ""));
  for (const c of sinEnlaces) {
    const cp = c.codePointAt(0);
    const uno = cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);
    n += uno ? 1 : 2;
  }
  return n;
}

// ---------------- Luz de mañana ----------------

/** Franja de `horas` seguidas más barata (o más cara). */
export function franja(precios, horas, cara = false) {
  let mejor = null;
  for (let h = 0; h + horas <= precios.length; h++) {
    const tramo = precios.slice(h, h + horas);
    if (tramo.some((p) => p == null)) continue;
    const media = tramo.reduce((a, b) => a + b, 0) / horas;
    if (!mejor || (cara ? media > mejor.media : media < mejor.media)) mejor = { inicio: h, media };
  }
  return mejor;
}

export function textoLuz(fecha, precios, preciosHoy) {
  const validos = precios.filter((p) => p != null);
  const media = validos.reduce((a, b) => a + b, 0) / validos.length;
  const barata = franja(precios, 2);
  const cara = franja(precios, 2, true);
  const min = Math.min(...validos);
  const hoy = preciosHoy?.filter((p) => p != null) ?? [];
  const mediaHoy = hoy.length >= 20 ? hoy.reduce((a, b) => a + b, 0) / hoy.length : null;
  const lineas = [
    `💡 Precio de la luz mañana, ${fechaLarga(fecha)} (PVPC)`,
    ``,
    `🟢 Más barata: ${hh(barata.inicio)}–${hh(barata.inicio + 2)} h · ${num(barata.media)} €/kWh`,
    `🔴 Más cara: ${hh(cara.inicio)}–${hh(cara.inicio + 2)} h · ${num(cara.media)} €/kWh`,
    `📊 Media: ${num(media)} €/kWh${mediaHoy ? ` (${Math.abs(pct(media, mediaHoy)) < 0.5 ? "igual que hoy" : `${flecha(pct(media, mediaHoy))} frente a hoy`})` : ""}`,
  ];
  if (min < 0.08) lineas.push(``, `⚡ A las ${hh(precios.indexOf(min))} h baja a ${num(min)} €/kWh: ideal para poner lavadoras o cargar el coche.`);
  const texto = [...lineas, ``, `#PrecioLuz #PVPC`].join("\n");
  return longitudX(texto) <= 280 ? texto : lineas.join("\n");
}

export function imagenLuz(fecha, precios, titulo = "Precio de la luz mañana") {
  const W = 1200, H = 675, x0 = 90, x1 = W - 50, y0 = 175, y1 = H - 110;
  const validos = precios.filter((p) => p != null);
  const max = Math.max(...validos), min = Math.min(...validos);
  const techo = Math.ceil((max * 1.12) / 0.05) * 0.05;
  const suelo = Math.min(0, Math.floor(min / 0.05) * 0.05);
  const y = (v) => y1 - ((v - suelo) / (techo - suelo)) * (y1 - y0);
  const ordenados = [...validos].sort((a, b) => a - b);
  const t1 = ordenados[Math.floor(validos.length / 3)], t2 = ordenados[Math.floor((2 * validos.length) / 3)];
  const color = (p) => (p < t1 ? "#1f9d55" : p < t2 ? "#e3a008" : "#d64545");
  const ancho = (x1 - x0) / 24;
  const barras = precios
    .map((p, h) => {
      if (p == null) return "";
      const x = x0 + h * ancho + 4;
      const yt = y(Math.max(p, 0)), yb = y(Math.min(p, 0));
      const etiqueta = p === max || p === min
        ? `<text x="${x + (ancho - 8) / 2}" y="${yt - 10}" text-anchor="middle" font-size="20" font-weight="700" fill="#1b1b1b">${num(p)}</text>`
        : "";
      return `<rect x="${x}" y="${yt}" width="${ancho - 8}" height="${Math.max(yb - yt, 2)}" rx="4" fill="${color(p)}"/>${etiqueta}`;
    })
    .join("");
  const guias = [];
  for (let v = suelo; v <= techo + 1e-9; v += techo - suelo > 0.3 ? 0.1 : 0.05) {
    guias.push(`<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e5e5"/><text x="${x0 - 12}" y="${y(v) + 7}" text-anchor="end" font-size="19" fill="#6b6b6b">${num(v, 2)}</text>`);
  }
  const horas = Array.from({ length: 8 }, (_, i) => i * 3)
    .map((h) => `<text x="${x0 + h * ancho + ancho / 2}" y="${y1 + 32}" text-anchor="middle" font-size="20" fill="#6b6b6b">${hh(h)} h</text>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<text x="${x0 - 40}" y="78" font-size="44" font-weight="700" fill="#1b1b1b">${titulo}</text>
<text x="${x0 - 40}" y="124" font-size="26" fill="#4a4a4a">${esc(fechaLarga(fecha))} · PVPC en €/kWh, sin impuestos</text>
${guias.join("")}${barras}${horas}
<text x="${x0 - 40}" y="${H - 30}" font-size="22" fill="#4a4a4a">comparadortarifaluz.es</text>
<text x="${x1}" y="${H - 30}" text-anchor="end" font-size="20" fill="#6b6b6b">Datos: Red Eléctrica</text>
</svg>`;
}

// ---------------- Gasolina y diésel ----------------

/** Canarias, Ceuta y Melilla tienen otros impuestos: siempre serían «las más baratas». Se comparan aparte. */
const FUERA = new Set(["35", "38", "51", "52"]);

export function rankingProvincias(resumen, producto, nombres) {
  return Object.entries(resumen.provincias)
    .filter(([cod, p]) => !FUERA.has(cod) && p[producto]?.n >= 15 && nombres[cod])
    .map(([cod, p]) => ({ nombre: nombres[cod].nombre, media: p[producto].media }))
    .sort((a, b) => a.media - b.media);
}

export function textoCarburantes(resumen, anterior, nombres) {
  const { g95, diesel } = resumen.nacional;
  const desde = anterior ? (anterior.fecha === sumarDias(resumen.fecha, -7) ? " en 7 días" : ` desde el ${fechaCorta(anterior.fecha)}`) : "";
  const comp = (actual, prod, txt = "") => {
    if (!anterior?.nacional?.[prod]) return "";
    const p = pct(actual, anterior.nacional[prod].media);
    return ` (${Math.abs(p) < 0.5 ? "sin cambios" : flecha(p)}${txt})`;
  };
  const r95 = rankingProvincias(resumen, "g95", nombres);
  const rDi = rankingProvincias(resumen, "diesel", nombres);
  const lineas = [
    `⛽ Gasolina y diésel hoy, ${fechaLarga(resumen.fecha)}`,
    ``,
    `Gasolina 95: ${num(g95.media)} €/l${comp(g95.media, "g95", desde)}`,
    `Diésel: ${num(diesel.media)} €/l${comp(diesel.media, "diesel")}`,
    ``,
    `🟢 Más barata: ${r95[0].nombre} (gasolina ${num(r95[0].media)}) y ${rDi[0].nombre} (diésel ${num(rDi[0].media)})`,
    `🔴 Más cara: ${r95.at(-1).nombre} (gasolina ${num(r95.at(-1).media)})`,
  ];
  const texto = [...lineas, ``, `#gasolina #diesel`].join("\n");
  return longitudX(texto) <= 280 ? texto : lineas.join("\n");
}

export function imagenCarburantes(resumen, anterior, nombres) {
  const W = 1200, H = 675;
  const bloque = (x, titulo, prod, color) => {
    const v = resumen.nacional[prod].media;
    const p = anterior?.nacional?.[prod] ? pct(v, anterior.nacional[prod].media) : null;
    const colorP = p == null || Math.abs(p) < 0.5 ? "#6b6b6b" : p > 0 ? "#d64545" : "#1f9d55";
    return `<rect x="${x}" y="160" width="510" height="220" rx="22" fill="#f5f5f4"/>
<rect x="${x}" y="160" width="10" height="220" rx="5" fill="${color}"/>
<text x="${x + 44}" y="220" font-size="30" fill="#4a4a4a">${titulo}</text>
<text x="${x + 44}" y="310" font-size="78" font-weight="700" fill="#1b1b1b">${num(v)} €/l</text>
${p == null ? "" : `<text x="${x + 44}" y="355" font-size="26" fill="${colorP}">${esc(flecha(p))} desde el ${esc(fechaCorta(anterior.fecha))}</text>`}`;
  };
  const r = rankingProvincias(resumen, "g95", nombres);
  const lista = (x, titulo, filas) =>
    `<text x="${x}" y="450" font-size="24" font-weight="700" fill="#1b1b1b">${titulo}</text>` +
    filas.map((f, i) => `<text x="${x}" y="${492 + i * 36}" font-size="24" fill="#4a4a4a">${esc(f.nombre)}  <tspan font-weight="700" fill="#1b1b1b">${num(f.media)}</tspan></text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<text x="60" y="80" font-size="44" font-weight="700" fill="#1b1b1b">Gasolina y diésel hoy en España</text>
<text x="60" y="124" font-size="26" fill="#4a4a4a">${esc(fechaLarga(resumen.fecha))} · media de ${resumen.nacional.g95.n.toLocaleString("es-ES")} gasolineras</text>
${bloque(60, "Gasolina 95", "g95", "#2563eb")}${bloque(630, "Diésel (gasóleo A)", "diesel", "#1b1b1b")}
${lista(60, "Gasolina 95 más barata", r.slice(0, 3))}${lista(630, "Gasolina 95 más cara", r.slice(-3).reverse())}
<text x="60" y="${H - 30}" font-size="22" fill="#4a4a4a">powerpricenow.com/es</text>
<text x="${W - 60}" y="${H - 30}" text-anchor="end" font-size="20" fill="#6b6b6b">Datos: Ministerio para la Transición Ecológica</text>
</svg>`;
}

// ---------------- Redes ----------------

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** Firma OAuth 1.0a (HMAC-SHA1). `params` incluye los oauth_* y los de la URL o el formulario urlencoded. */
export function firmaOAuth(metodo, url, params, secretoApp, secretoToken) {
  const base = [metodo.toUpperCase(), enc(url), enc(Object.keys(params).sort().map((k) => `${enc(k)}=${enc(params[k])}`).join("&"))].join("&");
  return createHmac("sha1", `${enc(secretoApp)}&${enc(secretoToken)}`).update(base).digest("base64");
}

function cabeceraX(metodo, url) {
  const e = process.env;
  const p = {
    oauth_consumer_key: e.X_API_KEY,
    oauth_nonce: randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: e.X_ACCESS_TOKEN,
    oauth_version: "1.0",
  };
  p.oauth_signature = firmaOAuth(metodo, url, p, e.X_API_SECRET, e.X_ACCESS_SECRET);
  return "OAuth " + Object.keys(p).sort().map((k) => `${enc(k)}="${enc(p[k])}"`).join(", ");
}

async function pedir(url, opciones, que) {
  const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(60000) });
  const cuerpo = await r.text();
  if (!r.ok) throw new Error(`${que}: HTTP ${r.status} ${cuerpo.slice(0, 300)}`);
  return cuerpo ? JSON.parse(cuerpo) : {};
}

async function subirImagenX(png) {
  // API v2 (la v1.1 de subida está en retirada); si falla, la v1.1, y si también, el tuit sale sin imagen.
  const intentos = [
    ["https://api.x.com/2/media/upload", (j) => j.data?.id],
    ["https://upload.twitter.com/1.1/media/upload.json", (j) => j.media_id_string],
  ];
  for (const [url, id] of intentos) {
    try {
      const form = new FormData();
      form.append("media", new Blob([png], { type: "image/png" }), "grafico.png");
      form.append("media_category", "tweet_image");
      const j = await pedir(url, { method: "POST", headers: { Authorization: cabeceraX("POST", url) }, body: form }, "X imagen");
      if (id(j)) return id(j);
    } catch (e) {
      console.log(`::warning::${e.message}`);
    }
  }
  return null;
}

async function tuit(cuerpo) {
  const url = "https://api.x.com/2/tweets";
  const j = await pedir(url, { method: "POST", headers: { Authorization: cabeceraX("POST", url), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }, "X tuit");
  return j.data.id;
}

const REDES = {
  x: {
    activa: (e) => e.X_API_KEY && e.X_API_SECRET && e.X_ACCESS_TOKEN && e.X_ACCESS_SECRET,
    // Sin enlace: X enseña menos los tuits con enlace y en la API de pago por uso un tuit con URL cuesta 0,20 $
    // frente a 0,015 $ sin ella. La imagen lleva el dominio y la web está en el perfil.
    async publicar({ texto, png, alt }) {
      const media = await subirImagenX(png);
      if (media) {
        // El texto alternativo ayuda a quien usa lector de pantalla; si falla, el tuit sale igual.
        const url = "https://api.x.com/2/media/metadata";
        await pedir(url, { method: "POST", headers: { Authorization: cabeceraX("POST", url), "Content-Type": "application/json" }, body: JSON.stringify({ id: media, metadata: { alt_text: { text: alt.slice(0, 1000) } } }) }, "X alt").catch(() => {});
      }
      await tuit({ text: texto, ...(media ? { media: { media_ids: [media] } } : {}) });
    },
  },
  bluesky: {
    activa: (e) => e.BLUESKY_USUARIO && e.BLUESKY_CLAVE,
    async publicar({ clave, texto, png, alt, enlace: limpio }) {
      const enlace = conUtm(limpio, "bluesky", clave);
      const pds = "https://bsky.social/xrpc";
      const sesion = await pedir(`${pds}/com.atproto.server.createSession`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: process.env.BLUESKY_USUARIO, password: process.env.BLUESKY_CLAVE }) }, "Bluesky sesión");
      const auth = { Authorization: `Bearer ${sesion.accessJwt}` };
      const { blob } = await pedir(`${pds}/com.atproto.repo.uploadBlob`, { method: "POST", headers: { ...auth, "Content-Type": "image/png" }, body: png }, "Bluesky imagen");
      // Bluesky admite 300 caracteres: sin las etiquetas si no caben.
      let cuerpo = `${texto}\n\n${enlace}`;
      if ([...cuerpo].length > 300) cuerpo = `${texto.replace(/\n*#.*$/, "")}\n\n${enlace}`;
      const ini = Buffer.byteLength(cuerpo.slice(0, cuerpo.lastIndexOf(enlace)));
      const record = {
        $type: "app.bsky.feed.post",
        text: cuerpo,
        createdAt: new Date().toISOString(),
        langs: ["es"],
        facets: [{ index: { byteStart: ini, byteEnd: ini + Buffer.byteLength(enlace) }, features: [{ $type: "app.bsky.richtext.facet#link", uri: enlace }] }],
        embed: { $type: "app.bsky.embed.images", images: [{ image: blob, alt, aspectRatio: { width: 1200, height: 675 } }] },
      };
      await pedir(`${pds}/com.atproto.repo.createRecord`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ repo: sesion.did, collection: "app.bsky.feed.post", record }) }, "Bluesky post");
    },
  },
  // Canal de powerpricenow (gasolina y coche) y canal de la luz (bot de comparadortarifaluz.es, BOT_LUZ_*).
  telegram: canalTelegram("TELEGRAM_BOT_TOKEN", "TELEGRAM_CANAL"),
  telegramLuz: canalTelegram("BOT_LUZ_TOKEN", "BOT_LUZ_CANAL"),
};

/** Publicación en un canal de Telegram con el bot de `varToken` (administrador del canal `varCanal`, «@nombre»). */
function canalTelegram(varToken, varCanal) {
  return {
    activa: (e) => e[varToken] && e[varCanal],
    async publicar({ clave, texto, html, png, botones }) {
      const token = process.env[varToken], canal = process.env[varCanal];
      // En Telegram las etiquetas no sirven: en su lugar, la invitación a compartir el canal. Los enlaces van en
      // botones grandes bajo el mensaje (el objetivo del canal es llevar visitas a las webs).
      const cuerpo = `${texto.replace(/\n*#.*$/, "")}\n\n📲 ¿Te sirve? Compártelo: t.me/${canal.replace(/^@/, "")}`;
      const teclado = botones.map((fila) => fila.map((b) => ({ ...b, url: conUtm(b.url, "telegram", clave) })));
      // Y un botón al bot que responde preguntas: el de la luz o el de gasolineras.
      const bot = await usuarioBot(/^(luz|consejo)/.test(clave) ? process.env.BOT_LUZ_TOKEN : process.env.TELEGRAM_BOT_TOKEN);
      if (bot) teclado.push([{ text: /^(luz|consejo)/.test(clave) ? "🤖 Pregúntale al bot: tu mejor tarifa" : "🤖 Pregúntale al bot: la más barata cerca de ti", url: `https://t.me/${bot}` }]);
      const api = `https://api.telegram.org/bot${token}`;
      if (png) {
        const form = new FormData();
        form.append("chat_id", canal);
        form.append("caption", cuerpo);
        if (html) form.append("parse_mode", "HTML");
        form.append("reply_markup", JSON.stringify({ inline_keyboard: teclado }));
        form.append("photo", new Blob([png], { type: "image/png" }), "grafico.png");
        await pedir(`${api}/sendPhoto`, { method: "POST", body: form }, "Telegram");
      } else {
        const opciones = { chat_id: canal, text: cuerpo, parse_mode: html ? "HTML" : undefined, link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: teclado } };
        await pedir(`${api}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opciones) }, "Telegram");
      }
    },
  };
}

/** Nombre de usuario de un bot de Telegram (sin @), o null si no hay token o falla. */
async function usuarioBot(token) {
  if (!token) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    return (await r.json()).result?.username ?? null;
  } catch {
    return null;
  }
}

// ---------------- Qué toca publicar ----------------

const leer = (u) => JSON.parse(readFileSync(u, "utf8"));
const precios = (f) => {
  const u = new URL(`precios/${f}.json`, DATA);
  return existsSync(u) ? leer(u).precios : null;
};

function publicacionLuz(hoy) {
  const manana = sumarDias(hoy, 1);
  const p = precios(manana);
  if (!p || p.filter((v) => v != null).length < 23) return null;
  const barata = franja(p, 2), cara = franja(p, 2, true);
  return {
    clave: "luz",
    fecha: manana,
    redes: ["x", "bluesky", "telegramLuz"], // en powerpricenow no: su canal es solo de gasolina y coche
    texto: textoLuz(manana, p, precios(hoy)),
    svg: imagenLuz(manana, p),
    alt: `Gráfico de barras del precio de la luz (PVPC) hora a hora del ${fechaLarga(manana)}. Lo más barato, de ${hh(barata.inicio)} a ${hh(barata.inicio + 2)} h; lo más caro, de ${hh(cara.inicio)} a ${hh(cara.inicio + 2)} h.`,
    enlace: `${LUZ}/precio-luz-manana/`,
    // Botones bajo la imagen en Telegram, también hacia la otra web.
    botones: [
      [{ text: "⚡ Ver el precio hora a hora", url: `${LUZ}/precio-luz-manana/` }],
      [{ text: "🧺 ¿Cuánto cuesta poner la lavadora?", url: `${LUZ}/cuanto-gasta/lavadora/` }],
      [{ text: "⛽ Gasolineras más baratas hoy", url: `${PPN}/precio-gasolina-hoy/` }],
    ],
  };
}

function publicacionCarburantes(hoy) {
  const dir = new URL("carburantes/resumen/", DATA);
  const u = new URL(`${hoy}.json`, dir);
  if (!existsSync(u)) return null;
  const resumen = leer(u);
  // Para comparar: el resumen de hace una semana o, si falta, el anterior más cercano.
  const previos = readdirSync(dir).filter((f) => f.endsWith(".json") && f.slice(0, 10) <= sumarDias(hoy, -7)).sort();
  const anterior = previos.length ? leer(new URL(previos.at(-1), dir)) : null;
  const nombres = leer(new URL("provincias.json", DATA)).provincias;
  return {
    clave: "carburantes",
    fecha: hoy,
    redes: ["x", "bluesky", "telegram"],
    texto: textoCarburantes(resumen, anterior, nombres),
    svg: imagenCarburantes(resumen, anterior, nombres),
    alt: `Precio medio en España el ${fechaLarga(hoy)}: gasolina 95 a ${num(resumen.nacional.g95.media)} €/l y diésel a ${num(resumen.nacional.diesel.media)} €/l, con las provincias más baratas y más caras.`,
    enlace: `${PPN}/precio-gasolina-hoy/`,
    botones: [
      [{ text: "⛽ Las gasolineras más baratas de España", url: `${PPN}/precio-gasolina-hoy/` }],
      [{ text: "🗺️ Mapa: la más barata cerca de ti", url: `${PPN}/mapa-gasolineras/` }],
      [{ text: "📍 Por provincia", url: `${PPN}/gasolineras-baratas/` }, { text: "🚚 Diésel", url: `${PPN}/precio-gasoil-hoy/` }],
    ],
  };
}

async function main() {
  const args = process.argv.slice(2);
  const simular = args.includes("--simular");
  const forzar = args.includes("--forzar") ? args[args.indexOf("--forzar") + 1] : null;
  const { fecha: hoy, hora } = madrid();

  // Franjas (hora de Madrid). La luz de mañana, por la tarde (Red Eléctrica la da hacia las 20:15); la gasolina,
  // desde las 11, cuando el Ministerio ya tiene los precios del día. El resto solo va a los canales de Telegram
  // (scripts/redes-canales.mjs). Franjas anchas: GitHub lanza los horarios hasta 4 horas tarde y con franjas cortas la
  // gasolina y la provincia se perdían casi todos los días. El workflow redes.yml se lanza a esas horas; el build diario, por la tarde.
  const toca = (clave, desde, hasta) => forzar ? forzar === clave : simular || (hora >= desde && hora <= hasta);
  const candidatas = [];
  if (toca("luz-hoy", 7, 11)) candidatas.push(publicacionLuzHoy(hoy, imagenLuz));
  if (toca("consejo", 12, 16)) candidatas.push(await publicacionConsejo(hoy));
  if (toca("coche", 9, 22)) candidatas.push(publicacionCoche(hoy));
  if (toca("provincia", 12, 22)) candidatas.push(await publicacionProvincia(hoy));
  if (toca("promo", 17, 22)) candidatas.push(publicacionPromo(hoy) ?? (simular ? publicacionPromo("2026-12-11") : null));
  if (toca("luz", 18, 23)) candidatas.push(publicacionLuz(hoy) ?? (simular ? publicacionLuz(sumarDias(hoy, -1)) : null));
  if (toca("carburantes", 10, 22)) candidatas.push(publicacionCarburantes(hoy) ?? (simular ? publicacionCarburantes(readdirSync(new URL("carburantes/resumen/", DATA)).sort().at(-1).slice(0, 10)) : null));

  const sharp = (await import("sharp")).default;
  if (simular) {
    const dir = args.find((a, i) => i > 0 && args[i - 1] === "--simular" && !a.startsWith("--")) ?? "redes-prueba";
    mkdirSync(dir, { recursive: true });
    for (const c of candidatas.filter(Boolean)) {
      if (c.svg) writeFileSync(`${dir}/${c.clave}.png`, await sharp(Buffer.from(c.svg)).png().toBuffer());
      console.log(`--- ${c.clave} (${c.fecha}) → ${(c.redes ?? Object.keys(REDES)).join(", ")} · ${longitudX(c.texto)}/280 en X ---\n${c.texto}\n\nBotones de Telegram:\n${c.botones.map((f) => f.map((b) => `[${b.text}] ${conUtm(b.url, "telegram", c.clave)}`).join("  ")).join("\n")}\n`);
    }
    return;
  }

  const activas = Object.entries(REDES).filter(([, r]) => r.activa(process.env));
  if (!activas.length) return console.log("Redes: ninguna configurada (faltan los secretos); no se publica nada.");
  const estado = existsSync(ESTADO) ? leer(ESTADO) : {};
  let fallos = 0;
  for (const c of candidatas.filter(Boolean)) {
    const pendientes = activas.filter(([nombre]) => (!c.redes || c.redes.includes(nombre)) && estado[c.clave]?.[nombre] !== c.fecha);
    if (!pendientes.length) continue;
    if (pendientes.some(([n]) => n === "x") && longitudX(c.texto) > 280) throw new Error(`Texto de ${c.clave} demasiado largo para X (${longitudX(c.texto)})`);
    const png = c.svg ? await sharp(Buffer.from(c.svg)).png().toBuffer() : null;
    for (const [nombre, red] of pendientes) {
      try {
        await red.publicar({ ...c, png });
        (estado[c.clave] ??= {})[nombre] = c.fecha;
        writeFileSync(ESTADO, JSON.stringify(estado, null, 1) + "\n");
        console.log(`Redes: ${c.clave} del ${c.fecha} publicado en ${nombre}.`);
      } catch (e) {
        fallos++;
        console.log(`::warning::Redes: ${c.clave} en ${nombre} ha fallado (se reintenta en la próxima ejecución): ${e.message}`);
      }
    }
  }
  if (fallos) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();

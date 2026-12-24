// Worker de ComparadorTarifaLuz.
//  - Sirve la web estática (binding ASSETS).
//  - Cron: trae el PVPC de mañana (ESIOS si hay token, si no REData), lo guarda en D1 y publica en el canal de Telegram la luz de hoy y la de mañana (canal.ts).
//  - GET  /api/precios/AAAA-MM-DD  precios de un día (404 si aún no se han publicado).
//  - GET  /widget/precio-luz    recuadro con el precio de hoy para otras webs (widget.ts, /insertar/).
//  - GET  /api/pvgis?…             proxy de PVGIS con caché en D1 por coordenadas redondeadas.
//  - POST /api/contacto            petición de estudio solar con consentimiento → D1 + aviso al instalador.
//  - GET/POST /panel               panel protegido con el estado de cada contacto.

import { hoyMadrid, horaMadrid, sumarDias } from "../../web/src/lib/formato";
import { ponerPrecioManana } from "./precio-manana";
import { lanzar, tareaDe } from "./tareas";
import { widgetPrecio } from "./widget";
import { MARCA, minutosMadrid, publicarCanal, type Clave } from "./canal";
import { atender, mensajeAviso, mensajeHoraBarata, secretoWebhook, telegram as llamarTelegram, type DatosBot, type EntornoBot } from "./bot";

// Tipos mínimos de Cloudflare (sin dependencia de @cloudflare/workers-types).
interface D1Result<T> { results: T[] }
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}
interface D1 { prepare(sql: string): D1Stmt }
interface Env {
  ASSETS: { fetch(r: Request): Promise<Response> };
  DB: D1;
  ZONA_INSTALADOR: string;
  ESIOS_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_AVISOS?: string;
  PANEL_USUARIO?: string;
  PANEL_CLAVE?: string;
  /** Bot de Telegram de la web (bot.ts). Lo pone .github/workflows/bots.yml desde los secretos de GitHub. */
  BOT_LUZ_TOKEN?: string;
  /** Token de GitHub para lanzar los flujos a su hora (tareas.ts). Sin él no se lanza nada. */
  TAREAS_TOKEN?: string;
}
interface Ctx { waitUntil(p: Promise<unknown>): void }

type Precios = (number | null)[];

const json = (cuerpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...extra } });

// ---------------- Precios ----------------

/** Agrupa una serie horaria por fecha local y hora de reloj. Solo devuelve días completos. */
function agrupar(valores: { value: number; datetime: string }[], divisor: number): Record<string, Precios> {
  const acc: Record<string, { s: number; n: number }[]> = {};
  for (const v of valores) {
    const f = v.datetime.slice(0, 10);
    const h = Number(v.datetime.slice(11, 13));
    (acc[f] ??= [])[h] = acc[f][h] ? { s: acc[f][h].s + v.value, n: acc[f][h].n + 1 } : { s: v.value, n: 1 };
  }
  const out: Record<string, Precios> = {};
  for (const [f, horas] of Object.entries(acc)) {
    if (horas.filter(Boolean).length < 23) continue;
    out[f] = Array.from({ length: 24 }, (_, h) => (horas[h] ? Math.round((horas[h].s / horas[h].n / divisor) * 1e5) / 1e5 : null));
  }
  return out;
}

async function deRedata(fecha: string): Promise<Precios | null> {
  const url = `https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real?start_date=${fecha}T00:00&end_date=${fecha}T23:59&time_trunc=hour`;
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) return null;
  const j = (await r.json()) as { included?: { id: string; type: string; attributes: { values: { value: number; datetime: string }[] } }[] };
  const serie = j.included?.find((i) => i.id === "1001" || i.type === "PVPC");
  return serie ? (agrupar(serie.attributes.values, 1000)[fecha] ?? null) : null;
}

/** ESIOS, indicador 1001 (PVPC 2.0TD), geo_id 8741 = península. Requiere token. */
async function deEsios(fecha: string, token: string): Promise<Precios | null> {
  const url = `https://api.esios.ree.es/indicators/1001?start_date=${fecha}T00:00&end_date=${fecha}T23:59&geo_ids[]=8741`;
  const r = await fetch(url, { headers: { Accept: "application/json; application/vnd.esios-api-v1+json", "x-api-key": token } });
  if (!r.ok) return null;
  const j = (await r.json()) as { indicator?: { values: { value: number; datetime: string }[] } };
  if (!j.indicator) return null;
  // ESIOS devuelve la hora en local con desfase; se normaliza a "AAAA-MM-DDTHH" local.
  const valores = j.indicator.values.map((v) => ({ value: v.value, datetime: v.datetime }));
  return agrupar(valores, 1000)[fecha] ?? null;
}

async function obtenerDia(env: Env, fecha: string): Promise<{ precios: Precios; fuente: string } | null> {
  if (env.ESIOS_TOKEN) {
    const p = await deEsios(fecha, env.ESIOS_TOKEN).catch(() => null);
    if (p) return { precios: p, fuente: "esios" };
  }
  const p = await deRedata(fecha).catch(() => null);
  return p ? { precios: p, fuente: "redata" } : null;
}

async function guardarDia(env: Env, fecha: string, precios: Precios, fuente: string) {
  await env.DB.prepare(
    "INSERT INTO precios (fecha, precios, fuente, descargado) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(fecha) DO UPDATE SET precios = ?2, fuente = ?3, descargado = ?4",
  ).bind(fecha, JSON.stringify(precios), fuente, new Date().toISOString()).run();
}

// ---------------- Telegram ----------------

async function telegram(env: Env, chat: string | undefined, texto: string) {
  if (!env.TELEGRAM_BOT_TOKEN || !chat) return false;
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true }),
  });
  return r.ok;
}

// ---------------- Cron ----------------

/** Trae y guarda el precio de mañana. Si aún no está publicado, se reintenta en el siguiente disparo. */
async function cron(env: Env) {
  const manana = sumarDias(hoyMadrid(), 1);
  if (await env.DB.prepare("SELECT 1 AS si FROM precios WHERE fecha = ?1").bind(manana).first()) return;
  const dia = await obtenerDia(env, manana);
  if (dia) await guardarDia(env, manana, dia.precios, dia.fuente);
}

/** El precio de hoy y el de mañana, en el canal de Telegram (canal.ts). */
async function canal(env: Env, momento: Date) {
  if (!env.BOT_LUZ_TOKEN) return;
  const e = entornoBot(env, "https://comparadortarifaluz.es/");
  await publicarCanal({
    token: env.BOT_LUZ_TOKEN,
    precios: e.precios,
    festivos: async () => (await e.datos()).festivos,
    reclamar: async (fecha, m) => !!(await env.DB.prepare("UPDATE precios SET publicado_telegram = publicado_telegram | ?2 WHERE fecha = ?1 AND (publicado_telegram & ?2) = 0 RETURNING fecha").bind(fecha, m).first()),
    soltar: async (fecha, m) => void (await env.DB.prepare("UPDATE precios SET publicado_telegram = publicado_telegram & ~?2 WHERE fecha = ?1").bind(fecha, m).run()),
    enGithub: async (clave, fecha) => {
      const r = await fetch("https://raw.githubusercontent.com/pedro2521997/comparadortarifaluz/main/data/redes.json").catch(() => null);
      const j = r?.ok ? ((await r.json().catch(() => null)) as Record<string, { telegramLuz?: string }> | null) : null;
      return j?.[clave]?.telegramLuz === fecha;
    },
  }, momento);
}

/** GET /api/canal: la última fecha publicada de cada mensaje, para que GitHub no lo repita. */
async function estadoCanal(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT fecha, publicado_telegram AS p FROM precios ORDER BY fecha DESC LIMIT 5").all<{ fecha: string; p: number }>();
  const ultima = (k: Clave) => results.find((x) => x.p & MARCA[k])?.fecha ?? null;
  return json({ luz: ultima("luz"), "luz-hoy": ultima("luz-hoy") }, 200, { "Cache-Control": "no-store" });
}

/** Lanza en GitHub lo que toca a esta hora: publicar en Telegram, construir la web o el catálogo de la CNMC. */
async function tareas(env: Env, momento: Date) {
  if (!env.TAREAS_TOKEN) return;
  const hayManana = !!(await env.DB.prepare("SELECT 1 AS si FROM precios WHERE fecha = ?1").bind(sumarDias(hoyMadrid(), 1)).first());
  const flujo = tareaDe(momento, hayManana);
  if (flujo) await lanzar(flujo, env.TAREAS_TOKEN);
}

// ---------------- Bot de Telegram ----------------

let datosBot: { cuando: number; datos: DatosBot } | null = null;

function entornoBot(env: Env, origen: string): EntornoBot {
  return {
    token: env.BOT_LUZ_TOKEN!,
    web: "https://comparadortarifaluz.es",
    async datos() {
      // Se guarda en memoria del Worker una hora: cambia una vez al día con el build.
      if (!datosBot || Date.now() - datosBot.cuando > 3600e3) {
        const r = await env.ASSETS.fetch(new Request(new URL("/datos/bot.json", origen)));
        datosBot = { cuando: Date.now(), datos: (await r.json()) as DatosBot };
      }
      return datosBot.datos;
    },
    async precios(fecha) {
      const fila = await env.DB.prepare("SELECT precios FROM precios WHERE fecha = ?1").bind(fecha).first<{ precios: string }>();
      if (fila) return JSON.parse(fila.precios) as Precios;
      const dia = fecha <= sumarDias(hoyMadrid(), 1) ? await obtenerDia(env, fecha).catch(() => null) : null;
      if (!dia) return null;
      await guardarDia(env, fecha, dia.precios, dia.fuente);
      return dia.precios;
    },
    avisos: {
      alta: async (chat) => void (await env.DB.prepare("INSERT INTO bot_avisos (chat, alta, ultimo) VALUES (?1, ?2, '') ON CONFLICT(chat) DO NOTHING").bind(chat, new Date().toISOString()).run()),
      baja: async (chat) => void (await env.DB.prepare("DELETE FROM bot_avisos WHERE chat = ?1").bind(chat).run()),
      esta: async (chat) => !!(await env.DB.prepare("SELECT 1 AS si FROM bot_avisos WHERE chat = ?1").bind(chat).first()),
    },
    // La tabla se crea con la primera alta; mientras no existe, nadie está apuntado.
    hora: {
      alta: async (chat) => {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS bot_hora (chat INTEGER PRIMARY KEY, alta TEXT NOT NULL, ultimo TEXT NOT NULL DEFAULT '')").run();
        await env.DB.prepare("INSERT INTO bot_hora (chat, alta, ultimo) VALUES (?1, ?2, '') ON CONFLICT(chat) DO NOTHING").bind(chat, new Date().toISOString()).run();
      },
      baja: async (chat) => void (await env.DB.prepare("DELETE FROM bot_hora WHERE chat = ?1").bind(chat).run().catch(() => {})),
      esta: async (chat) => !!(await env.DB.prepare("SELECT 1 AS si FROM bot_hora WHERE chat = ?1").bind(chat).first().catch(() => null)),
    },
  };
}

async function webhookBot(req: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (!env.BOT_LUZ_TOKEN || req.method !== "POST") return json({ error: "No encontrado" }, 404);
  if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== (await secretoWebhook(env.BOT_LUZ_TOKEN))) return json({ error: "No autorizado" }, 401);
  const update = await req.json();
  // Telegram solo necesita el 200: la respuesta al usuario se manda aparte.
  ctx.waitUntil(atender(entornoBot(env, req.url), update as Parameters<typeof atender>[1]).catch(() => {}));
  return json({ ok: true });
}

/** Aviso diario del bot: precio de mañana a los suscritos. Por tandas (el Worker tiene un límite de peticiones). */
async function avisosBot(env: Env) {
  if (!env.BOT_LUZ_TOKEN) return;
  const manana = sumarDias(hoyMadrid(), 1);
  const e = entornoBot(env, "https://comparadortarifaluz.es/");
  if (!(await env.DB.prepare("SELECT 1 AS si FROM precios WHERE fecha = ?1").bind(manana).first())) return;
  await repartir(env, "bot_avisos", manana, () => mensajeAviso(e));
}

/** Aviso de la hora barata a quien lo ha pedido, un cuarto de hora antes de que empiece. */
async function avisosHora(env: Env, momento: Date) {
  if (!env.BOT_LUZ_TOKEN) return;
  const hoy = hoyMadrid(momento);
  const e = entornoBot(env, "https://comparadortarifaluz.es/");
  const p = await e.precios(hoy);
  const m = p && mensajeHoraBarata(e, p, minutosMadrid(momento));
  if (m) await repartir(env, "bot_hora", hoy, async () => m);
}

async function repartir(env: Env, tabla: "bot_avisos" | "bot_hora", fecha: string, mensaje: () => ReturnType<typeof mensajeAviso>) {
  const { results } = await env.DB.prepare(`SELECT chat FROM ${tabla} WHERE ultimo < ?1 LIMIT 35`).bind(fecha).all<{ chat: number }>();
  if (!results.length) return;
  const r = await mensaje();
  for (const { chat } of results) {
    const envio = await llamarTelegram(env.BOT_LUZ_TOKEN!, "sendMessage", { chat_id: chat, text: r.texto, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: r.teclado } });
    // 403: el usuario ha bloqueado el bot → se borra. Otros errores: se reintenta en el siguiente disparo.
    if (envio.status === 403) await env.DB.prepare(`DELETE FROM ${tabla} WHERE chat = ?1`).bind(chat).run();
    else if (envio.ok) await env.DB.prepare(`UPDATE ${tabla} SET ultimo = ?2 WHERE chat = ?1`).bind(chat, fecha).run();
  }
}

// ---------------- PVGIS ----------------

async function pvgis(url: URL, env: Env): Promise<Response> {
  const num = (k: string, min: number, max: number) => {
    const v = Number(url.searchParams.get(k));
    return Number.isFinite(v) && v >= min && v <= max ? v : null;
  };
  const lat = num("lat", 27, 44.5), lon = num("lon", -18.5, 4.5), angle = num("angle", 0, 60), aspect = num("aspect", -180, 180);
  if (lat === null || lon === null || angle === null || aspect === null) return json({ error: "Parámetros fuera de rango" }, 400);
  const clave = `${lat.toFixed(1)},${lon.toFixed(1)},${angle},${aspect}`;
  const cache = await env.DB.prepare("SELECT datos FROM pvgis_cache WHERE clave = ?1").bind(clave).first<{ datos: string }>();
  if (cache) return new Response(cache.datos, { headers: { "Content-Type": "application/json", "X-Cache": "HIT" } });
  const q = new URLSearchParams({
    lat: lat.toFixed(1), lon: lon.toFixed(1), peakpower: "1", loss: "14", angle: String(angle), aspect: String(aspect),
    startyear: "2023", endyear: "2023", pvcalculation: "1", outputformat: "json",
  });
  const r = await fetch(`https://re.jrc.ec.europa.eu/api/v5_3/seriescalc?${q}`);
  if (!r.ok) return json({ error: "PVGIS no responde" }, 502);
  const j = (await r.json()) as { outputs: { hourly: { time: string; P: number }[] } };
  // Solo lo necesario: hora y potencia (reduce el tamaño ~80 %).
  const datos = JSON.stringify({ outputs: { hourly: j.outputs.hourly.map((h) => ({ time: h.time, P: h.P })) } });
  await env.DB.prepare("INSERT OR REPLACE INTO pvgis_cache (clave, datos, creado) VALUES (?1, ?2, ?3)").bind(clave, datos, new Date().toISOString()).run();
  return new Response(datos, { headers: { "Content-Type": "application/json", "X-Cache": "MISS" } });
}

// ---------------- Contactos ----------------

const CONSENTIMIENTO = {
  estudio: "Acepto que mis datos se envíen al instalador colaborador para que me contacte con un estudio.",
  futuro: "Acepto que ComparadorTarifaLuz guarde mis datos para avisarme cuando haya un instalador en mi zona.",
};

async function contacto(req: Request, env: Env): Promise<Response> {
  let d: Record<string, unknown>;
  try {
    d = await req.json();
  } catch {
    return json({ error: "JSON no válido" }, 400);
  }
  const txt = (k: string, max: number) => (typeof d[k] === "string" ? (d[k] as string).trim().slice(0, max) : "");
  const nombre = txt("nombre", 80), contactoTxt = txt("contacto", 120), cp = txt("cp", 5), resumen = txt("resumen", 600);
  const tipo = d.tipo === "futuro" ? "futuro" : "estudio";
  if (d.consentimiento !== true) return json({ error: "Falta el consentimiento" }, 400);
  if (!nombre || !/^\d{5}$/.test(cp)) return json({ error: "Faltan datos" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactoTxt) && !/^\+?[\d\s]{9,15}$/.test(contactoTxt)) return json({ error: "Contacto no válido" }, 400);
  const enZona = env.ZONA_INSTALADOR.split(",").some((z) => cp.startsWith(z.trim()));
  if (tipo === "estudio" && !enZona) return json({ error: "Fuera de zona" }, 400);

  const ahora = new Date().toISOString();
  const anio = ahora.slice(0, 4);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM contactos WHERE codigo LIKE ?1").bind(`LST-${anio}-%`).first<{ n: number }>();
  const codigo = `LST-${anio}-${String((n?.n ?? 0) + 1).padStart(4, "0")}`;
  await env.DB.prepare(
    "INSERT INTO contactos (codigo, creado, tipo, nombre, contacto, cp, resumen, consentimiento, actualizado) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?2)",
  ).bind(codigo, ahora, tipo, nombre, contactoTxt, cp, resumen, `${CONSENTIMIENTO[tipo]} (${ahora})`).run();

  if (tipo === "estudio") {
    await telegram(env, env.TELEGRAM_AVISOS, `☀️ Nuevo contacto ${codigo}\n${nombre} · ${contactoTxt} · CP ${cp}\n${resumen}\nPanel: https://comparadortarifaluz.es/panel`);
  }
  return json({ codigo });
}

// ---------------- Panel ----------------

const ESTADOS = ["nuevo", "contactado", "visita", "presupuesto", "firmado", "perdido"];

function autorizado(req: Request, env: Env): boolean {
  if (!env.PANEL_USUARIO || !env.PANEL_CLAVE) return false;
  const h = req.headers.get("Authorization") ?? "";
  return h === `Basic ${btoa(`${env.PANEL_USUARIO}:${env.PANEL_CLAVE}`)}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

async function panel(req: Request, env: Env): Promise<Response> {
  if (!autorizado(req, env)) return new Response("Acceso restringido", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Panel ComparadorTarifaLuz"' } });
  if (req.method === "POST") {
    const f = await req.formData();
    const codigo = String(f.get("codigo") ?? "");
    const estado = String(f.get("estado") ?? "");
    const notas = String(f.get("notas") ?? "").slice(0, 1000);
    if (ESTADOS.includes(estado)) {
      await env.DB.prepare("UPDATE contactos SET estado = ?1, notas = ?2, actualizado = ?3 WHERE codigo = ?4").bind(estado, notas, new Date().toISOString(), codigo).run();
    }
    return Response.redirect(new URL("/panel", req.url).toString(), 303);
  }
  const { results } = await env.DB.prepare("SELECT * FROM contactos ORDER BY id DESC LIMIT 500").all<Record<string, string>>();
  const filas = results.map((c) => `<tr><td><strong>${esc(c.codigo)}</strong><br><small>${esc(c.creado.slice(0, 10))} · ${esc(c.tipo)}</small></td>
    <td>${esc(c.nombre)}<br>${esc(c.contacto)}<br>CP ${esc(c.cp)}</td><td><small>${esc(c.resumen)}</small></td>
    <td><form method="post"><input type="hidden" name="codigo" value="${esc(c.codigo)}">
    <select name="estado">${ESTADOS.map((e) => `<option ${e === c.estado ? "selected" : ""}>${e}</option>`).join("")}</select>
    <textarea name="notas" rows="2">${esc(c.notas)}</textarea><button>Guardar</button></form></td></tr>`).join("");
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Panel de contactos</title>
  <style>body{font:15px system-ui;margin:24px;color:#101f1e;background:#f3f1ec}table{border-collapse:collapse;width:100%;background:#fff}td{border-bottom:1px solid #afc4bf;padding:8px;vertical-align:top}textarea{width:100%}button{background:#104336;color:#fff;border:0;border-radius:8px;padding:6px 12px}</style>
  <h1>Contactos (${results.length})</h1><table>${filas}</table></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// ---------------- Hoy, mañana y ayer desde medianoche ----------------
// El build de la tarde deja en /dia-siguiente/ esas tres páginas tal como serán al día siguiente, con la
// fecha en /dia-siguiente/fecha.txt. Cuando en Madrid ya es ese día, se sirven en lugar de las del build,
// que hablarían de ayer como si fuera hoy hasta que llegue el build de medianoche (GitHub lo lanza con
// horas de retraso). /dia-siguiente/ no se puede visitar directamente.

const VIVAS = new Set(["/precio-luz-hoy/", "/precio-luz-manana/", "/precio-luz-ayer/"]);

async function paginaViva(req: Request, url: URL, env: Env): Promise<Response | null> {
  if (url.pathname.startsWith("/dia-siguiente/")) {
    const no = await env.ASSETS.fetch(new Request(new URL("/404.html", url)));
    return new Response(no.body, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  if (!VIVAS.has(url.pathname) || (req.method !== "GET" && req.method !== "HEAD")) return null;
  const f = await env.ASSETS.fetch(new Request(new URL("/dia-siguiente/fecha.txt", url)));
  if (!f.ok || (await f.text()).trim() !== hoyMadrid()) return null;
  const r = await env.ASSETS.fetch(new Request(new URL(`/dia-siguiente${url.pathname}`, url), req));
  return r.ok || r.status === 304 ? r : null;
}

/** «Mañana» con el precio oficial puesto en el HTML si el build aún llevaba la previsión (Google lo lee sin ejecutar nada). */
async function mananaConPrecio(req: Request, url: URL, env: Env, viva: Response | null): Promise<Response | null> {
  if (url.pathname !== "/precio-luz-manana/" || req.method !== "GET") return viva;
  const fecha = sumarDias(hoyMadrid(), 1);
  const fila = await env.DB.prepare("SELECT precios FROM precios WHERE fecha = ?1").bind(fecha).first<{ precios: string }>();
  if (!fila) return viva;
  // Sin las cabeceras del navegador: un 304 no traería el HTML que hay que cambiar.
  const limpia = new Request(url);
  const base = (await paginaViva(limpia, url, env)) ?? (await env.ASSETS.fetch(limpia));
  if (!base.ok) return viva;
  const html = ponerPrecioManana(await base.text(), fecha, JSON.parse(fila.precios) as Precios);
  if (!html) return viva; // el build ya trae el precio (o es de otro día)
  const cabeceras = new Headers(base.headers);
  for (const c of ["ETag", "Last-Modified", "Content-Length", "Content-Encoding"]) cabeceras.delete(c);
  return new Response(html, { headers: cabeceras });
}

// ---------------- Entrada ----------------

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    try {
      const fecha = url.pathname.match(/^\/api\/precios\/(\d{4}-\d{2}-\d{2})\/?$/);
      if (fecha) {
        const fila = await env.DB.prepare("SELECT precios, fuente, descargado FROM precios WHERE fecha = ?1").bind(fecha[1]).first<{ precios: string; fuente: string; descargado: string }>();
        if (!fila) return json({ error: "Aún no publicado" }, 404, { "Cache-Control": "no-store" });
        return json({ fecha: fecha[1], precios: JSON.parse(fila.precios), fuente: fila.fuente, descargado: fila.descargado }, 200, { "Cache-Control": "public, max-age=600" });
      }
      if (url.pathname === "/api/telegram/luz") return await webhookBot(req, env, ctx);
      if (/^\/widget\/precio-luz\/?$/.test(url.pathname)) {
        const fecha = hoyMadrid();
        const precios = await entornoBot(env, req.url).precios(fecha).catch(() => null);
        return new Response(widgetPrecio(fecha, precios, horaMadrid(), url.searchParams.get("tema") === "oscuro"), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": precios ? "public, max-age=300" : "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors *" },
        });
      }
      if (url.pathname === "/api/canal") return await estadoCanal(env);
      if (url.pathname === "/api/pvgis") return await pvgis(url, env);
      if (url.pathname === "/api/contacto" && req.method === "POST") return await contacto(req, env);
      if (url.pathname.startsWith("/panel")) return await panel(req, env);
      if (url.pathname.startsWith("/api/")) return json({ error: "No encontrado" }, 404);
      const base = await paginaViva(req, url, env);
      // Si algo falla al poner el precio, se sirve la página tal cual.
      const viva = await mananaConPrecio(req, url, env, base).catch(() => base);
      if (viva) return viva;
    } catch (e) {
      return json({ error: "Error interno" }, 500);
    }
    return env.ASSETS.fetch(req);
  },

  async scheduled(evento: { scheduledTime: number }, env: Env, ctx: Ctx) {
    const momento = new Date(evento.scheduledTime);
    // El precio de mañana y los avisos del bot, solo por la tarde (18:00-22:45 UTC); las tareas, a cualquier hora.
    const tarde = momento.getUTCHours() >= 18 && momento.getUTCHours() <= 22;
    const precio = tarde ? cron(env).catch(() => {}) : Promise.resolve();
    ctx.waitUntil(precio.then(() => Promise.allSettled([canal(env, momento), avisosHora(env, momento), tarde ? avisosBot(env) : null, tareas(env, momento)])));
  },
};

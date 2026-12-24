// Los dos mensajes del precio en el canal de Telegram, publicados por el Worker a su hora: «la luz de hoy» a las 7:30 y
// «la luz de mañana» en cuanto Red Eléctrica la da (20:15-20:30). GitHub lanza sus horarios con horas de retraso y
// algún día el mensaje de la tarde se perdió; ahora queda de reserva (scripts/redes.mjs pregunta antes a /api/canal).
import { ekwh, fechaLarga, hh, hoyMadrid, sumarDias } from "../../web/src/lib/formato";
import { notasDia, tablaHoras, mejorFranjaBot, telegram, type Precios } from "./bot";

export const CANAL = "@comparadortarifaluz";
const WEB = "https://comparadortarifaluz.es";
export type Clave = "luz" | "luz-hoy";
/** Marca de cada mensaje en precios.publicado_telegram (se suman). */
export const MARCA: Record<Clave, number> = { luz: 1, "luz-hoy": 2 };

const media = (p: Precios) => {
  const v = p.filter((x): x is number => x != null);
  return v.reduce((a, b) => a + b, 0) / v.length;
};

/** «▲ 12 % frente a hoy» */
export function cambio(p: Precios, antes: Precios | null, cuando: string): string {
  if (!antes) return "";
  const d = (media(p) / media(antes) - 1) * 100;
  return !Number.isFinite(d) ? "" : Math.abs(d) < 1 ? ` (igual que ${cuando})` : ` (${d > 0 ? "▲" : "▼"} ${Math.round(Math.abs(d))} % frente a ${cuando})`;
}

export function mensajeCanal(clave: Clave, fecha: string, p: Precios, antes: Precios | null, festivos: string[]) {
  const hoy = clave === "luz-hoy";
  const b = mejorFranjaBot(p, 2)!, c = mejorFranjaBot(p, 2, 0, true)!;
  const url = (ruta: string) => `${WEB}${ruta}?utm_source=telegram&utm_medium=social&utm_campaign=${clave}`;
  return {
    texto: [
      `${hoy ? "☀️ <b>La luz hoy" : "🌙 <b>La luz mañana"}, ${fechaLarga(fecha)}</b>`,
      ``,
      `🟢 Más barata: ${hh(b.inicio)}–${hh(b.inicio + 2)} (${ekwh(b.media)})`,
      `🔴 Más cara: ${hh(c.inicio)}–${hh(c.inicio + 2)} (${ekwh(c.media)})`,
      `📊 Media: ${ekwh(media(p))}${cambio(p, antes, hoy ? "ayer" : "hoy")}`,
      ...notasDia(fecha, p, festivos),
      tablaHoras(p, null),
      `Tarifa regulada (PVPC), sin impuestos. Datos de Red Eléctrica.`,
      `📲 ¿Te sirve? Compártelo: t.me/${CANAL.slice(1)}`,
    ].join("\n"),
    teclado: [
      [{ text: "📈 Gráfico y mejores horas", url: url(hoy ? "/precio-luz-hoy/" : "/precio-luz-manana/") }],
      [{ text: "🏆 ¿Pagas de más? Compara tu tarifa", url: url("/comparador/") }],
    ],
  };
}

const RELOJ = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Minutos desde medianoche en Madrid. */
export function minutosMadrid(momento: Date): number {
  const [h, m] = RELOJ.format(momento).split(":").map(Number);
  return h! * 60 + m!;
}
/** Qué mensaje puede salir a esta hora. Franja ancha: si un intento falla, vale el siguiente cuarto de hora. */
export function claveDe(momento: Date): Clave | null {
  const m = minutosMadrid(momento);
  return m >= 7 * 60 + 30 && m < 11 * 60 ? "luz-hoy" : m >= 19 * 60 ? "luz" : null;
}

export interface EntornoCanal {
  token: string;
  precios: (fecha: string) => Promise<Precios | null>;
  festivos: () => Promise<string[]>;
  /** Apunta el mensaje como publicado. false si ya lo estaba. */
  reclamar: (fecha: string, marca: number) => Promise<boolean>;
  soltar: (fecha: string, marca: number) => Promise<void>;
  /** ¿Lo ha publicado ya GitHub? (data/redes.json) */
  enGithub: (clave: Clave, fecha: string) => Promise<boolean>;
}

export async function publicarCanal(e: EntornoCanal, momento: Date): Promise<Clave | null> {
  const clave = claveDe(momento);
  if (!clave) return null;
  const hoy = hoyMadrid(momento);
  const fecha = clave === "luz" ? sumarDias(hoy, 1) : hoy;
  const p = await e.precios(fecha);
  if (!p || p.filter((x) => x != null).length < 23) return null;
  if (!(await e.reclamar(fecha, MARCA[clave]))) return null;
  if (await e.enGithub(clave, fecha)) return null;
  const antes = await e.precios(sumarDias(fecha, -1)).catch(() => null);
  const m = mensajeCanal(clave, fecha, p, antes, await e.festivos().catch(() => []));
  const r = await telegram(e.token, "sendMessage", { chat_id: CANAL, text: m.texto, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: m.teclado } }).catch(() => null);
  if (r?.ok) return clave;
  // Telegram lo ha rechazado: queda libre para el siguiente intento o para GitHub.
  console.log(`Canal, ${clave}: ${r?.status ?? "sin conexión"} ${r?.json.description ?? ""}`);
  await e.soltar(fecha, MARCA[clave]);
  return null;
}

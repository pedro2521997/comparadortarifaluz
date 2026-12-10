// Registra en Telegram el webhook, los comandos y la descripción de un bot. Lo usa .github/workflows/bots.yml.
//   node scripts/bots-webhook.mjs luz|gasolineras <token>
import { createHash } from "node:crypto";

const [cual, token] = process.argv.slice(2);
const BOTS = {
  luz: {
    url: "https://comparadortarifaluz.es/api/telegram/luz",
    comandos: [
      ["hoy", "Precio de la luz hoy, hora a hora"],
      ["manana", "Precio de la luz mañana"],
      ["ahora", "¿Ahora es buen momento para gastar luz?"],
      ["tarifa", "La tarifa más barata para tu consumo"],
      ["aparatos", "Cuánto cuesta usar un aparato"],
      ["avisos", "Aviso diario con el precio de mañana"],
      ["guias", "Guías para pagar menos"],
      ["menu", "Menú"],
    ],
    corta: "Precio de la luz hora a hora, la tarifa más barata para ti y cuánto cuesta poner la lavadora. Datos oficiales.",
    larga: "Te digo el precio de la luz de hoy y de mañana hora a hora, si ahora es buen momento para poner la lavadora, qué tarifa te sale más barata según tu consumo y lo que cuesta cada aparato. Datos oficiales de Red Eléctrica y de las compañías, de comparadortarifaluz.es.",
  },
  gasolineras: {
    url: "https://powerpricenow.com/api/telegram/gasolineras",
    comandos: [
      ["start", "Gasolineras más baratas cerca de ti"],
      ["hoy", "Precio medio de la gasolina y el diésel hoy"],
      ["menu", "Menú"],
    ],
    corta: "Mándame tu ubicación y te digo las gasolineras más baratas a tu alrededor. Precios oficiales de hoy.",
    larga: "Gasolineras más baratas cerca de ti, en tu municipio, provincia o código postal, con el precio de hoy del Ministerio y cómo llegar. Cada tarde publico también la luz y los carburantes en el canal @powerpricenow.",
  },
};
const b = BOTS[cual];
for (const x of Object.values(BOTS)) if (x.corta.length > 120 || x.larga.length > 512) throw new Error(`Descripción demasiado larga: ${x.corta}`);
if (!b || !token) throw new Error("Uso: node scripts/bots-webhook.mjs luz|gasolineras <token>");

const secreto = createHash("sha256").update(`webhook:${token}`).digest("hex").slice(0, 48);
async function api(metodo, cuerpo) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${metodo}: ${j.description}`);
  console.log(`${metodo}: ok`);
}
await api("setWebhook", { url: b.url, secret_token: secreto, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
await api("setMyCommands", { commands: b.comandos.map(([command, description]) => ({ command, description })), language_code: "" });
// Las descripciones no son imprescindibles: si Telegram las rechaza, se avisa y el bot sigue funcionando.
for (const [metodo, cuerpo] of [["setMyShortDescription", { short_description: b.corta }], ["setMyDescription", { description: b.larga }]])
  await api(metodo, cuerpo).catch((e) => console.log(`::warning::${e.message}`));

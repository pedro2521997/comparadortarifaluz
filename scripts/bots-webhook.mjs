// Registra en Telegram el webhook, los comandos y la descripción del bot. Lo usa .github/workflows/bots.yml.
//   node scripts/bots-webhook.mjs <token>
import { createHash } from "node:crypto";

const [token] = process.argv.slice(2);
const b = {
  url: "https://comparadortarifaluz.es/api/telegram/luz",
  comandos: [
    ["hoy", "Precio de la luz hoy, hora a hora"],
    ["manana", "Precio de la luz mañana"],
    ["ahora", "¿Ahora es buen momento para gastar luz?"],
    ["tarifa", "La tarifa más barata para tu consumo"],
    ["aparatos", "Cuánto cuesta usar un aparato"],
    ["semana", "La luz en los últimos 7 días"],
    ["avisos", "Avisos: precio de mañana y hora barata"],
    ["guias", "Guías para pagar menos"],
    ["menu", "Menú"],
  ],
  corta: "Precio de la luz hora a hora, la tarifa más barata para ti y cuánto cuesta poner la lavadora. Datos oficiales.",
  larga: "Te digo el precio de la luz de hoy y de mañana hora a hora, si ahora es buen momento para poner la lavadora, qué tarifa te sale más barata según tu consumo y lo que cuesta cada aparato. Datos oficiales de Red Eléctrica y de las compañías, de comparadortarifaluz.es.",
};
if (b.corta.length > 120 || b.larga.length > 512) throw new Error(`Descripción demasiado larga: ${b.corta}`);
if (!token) throw new Error("Uso: node scripts/bots-webhook.mjs <token>");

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

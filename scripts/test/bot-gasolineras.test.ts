// El bot de gasolineras contra los datos que deja el build de la web global (apps/global/dist/data/bot-es).
// Sin ese build (por ejemplo en CI antes de construir) las pruebas con datos se saltan.
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error: módulo JS sin tipos
import { atender, distancia, norm } from "../../apps/worker-global/src/bot.js";

const DIST = new URL("../../apps/global/dist", import.meta.url);
const hayDatos = existsSync(new URL("../../apps/global/dist/data/bot-es/indice.json", import.meta.url));

type Cuerpo = { text: string; reply_markup?: { inline_keyboard?: { text: string; url?: string; callback_data?: string }[][]; keyboard?: unknown } };
let enviados: { metodo: string; cuerpo: Cuerpo }[] = [];
const e = {
  token: "T",
  assets: async (ruta: string) => {
    const f = new URL(`.${ruta}`, DIST.href + "/");
    return existsSync(f) ? new Response(readFileSync(f)) : new Response("", { status: 404 });
  },
};
const msg = (x: object) => ({ message: { chat: { id: 9, type: "private" }, ...x } });
const ultimo = () => enviados.filter((x) => x.metodo === "sendMessage")[0].cuerpo;

beforeEach(() => {
  enviados = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    enviados.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(init.body) });
    return new Response("{}");
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("bot de gasolineras", () => {
  it("distancia y normalización", () => {
    expect(distancia(40.4168, -3.7038, 41.3874, 2.1686)).toBeGreaterThan(495);
    expect(distancia(40.4168, -3.7038, 41.3874, 2.1686)).toBeLessThan(510);
    expect(norm(" Ávila ")).toBe("avila");
  });

  it.skipIf(!hayDatos)("con la ubicación da las más baratas cerca, con enlaces y cómo llegar", async () => {
    await atender(e, msg({ location: { latitude: 40.4168, longitude: -3.7038 } }));
    const t = ultimo().text;
    expect(t).toContain("Gasolineras más baratas cerca de ti");
    expect(t).toContain("Gasolina 95");
    expect(t).toContain("utm_source=telegram");
    expect(t).toContain("google.com/maps/dir");
    expect(t.length).toBeLessThan(4096);
    expect(ultimo().reply_markup!.inline_keyboard![0][0].url).toContain("/es/mapa-gasolineras/?b=");
  });

  it.skipIf(!hayDatos)("busca por municipio, provincia y código postal", async () => {
    await atender(e, msg({ text: "Getafe" }));
    expect(ultimo().text).toContain("en Getafe");
    enviados = [];
    await atender(e, msg({ text: "sevilla" }));
    expect(ultimo().text).toMatch(/Sevilla|¿Cuál/);
    enviados = [];
    await atender(e, msg({ text: "28045" }));
    expect(ultimo().text).toContain("28045");
    enviados = [];
    await atender(e, msg({ text: "Asturias" }));
    expect(ultimo().text).toContain("Asturias");
    expect(ultimo().text).toContain("de media");
  });

  it.skipIf(!hayDatos)("resumen de hoy, saludo con botón de ubicación y texto que no entiende", async () => {
    await atender(e, msg({ text: "/hoy" }));
    expect(ultimo().text).toContain("Gasolina y diésel hoy en España");
    enviados = [];
    await atender(e, msg({ text: "/start" }));
    expect(enviados.filter((x) => x.metodo === "sendMessage")[1].cuerpo.reply_markup!.keyboard).toBeTruthy();
    enviados = [];
    await atender(e, msg({ text: "zzqx" }));
    expect(ultimo().text).toContain("No lo encuentro");
  });
});

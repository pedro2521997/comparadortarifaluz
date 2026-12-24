// Mensajes del precio en el canal de Telegram que publica el Worker (apps/worker/src/canal.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cambio, claveDe, mensajeCanal, publicarCanal, type EntornoCanal } from "../../apps/worker/src/canal";
import { franjaDeDia, mensajeHoraBarata, type EntornoBot } from "../../apps/worker/src/bot";

const P = Array.from({ length: 24 }, (_, h) => (h === 14 || h === 15 ? 0.06 : h === 20 || h === 21 ? 0.3 : 0.15));
const TARDE = new Date("2026-12-23T19:30:00Z"), MANANA = new Date("2026-12-23T06:30:00Z");

function montar(opciones: { status?: number; github?: boolean; precios?: (number | null)[] | null } = {}) {
  const enviados: { chat_id: string; text: string }[] = [];
  let marcas = 0;
  vi.stubGlobal("fetch", async (_u: string, i: { body: string }) => (enviados.push(JSON.parse(i.body)), new Response("{}", { status: opciones.status ?? 200 })));
  const e: EntornoCanal = {
    token: "T",
    precios: async () => (opciones.precios === undefined ? P : opciones.precios),
    festivos: async () => [],
    reclamar: async (_f, m) => (marcas & m ? false : ((marcas |= m), true)),
    soltar: async (_f, m) => void (marcas &= ~m),
    enGithub: async () => !!opciones.github,
  };
  return { e, enviados, marcas: () => marcas };
}
afterEach(() => vi.unstubAllGlobals());

describe("canal de Telegram desde el Worker", () => {
  it("el mensaje lleva franjas, comparación, tabla y enlaces, y cabe en Telegram", () => {
    const m = mensajeCanal("luz", "2026-12-25", P, P.map((x) => x * 1.25), ["2026-12-25"]);
    expect(m.texto).toContain("La luz mañana, viernes");
    expect(m.texto).toContain("Más barata: 14:00–16:00 (0,060 €/kWh)");
    expect(m.texto).toContain("▼ 20 % frente a hoy");
    expect(m.texto).toContain("2 horas por debajo de 0,08");
    expect(m.texto).toContain("Festivo nacional");
    expect(m.texto.length).toBeLessThan(4096);
    expect(m.teclado[0]![0]!.url).toContain("/precio-luz-manana/?utm_source=telegram");
  });
  it("compara bien los extremos", () => {
    expect(cambio(P, null, "hoy")).toBe("");
    expect(cambio(P, P, "hoy")).toContain("igual que hoy");
  });
  it("cada mensaje, a su hora de Madrid, también en verano", () => {
    expect(claveDe(MANANA)).toBe("luz-hoy");
    expect(claveDe(new Date("2026-07-23T05:30:00Z"))).toBe("luz-hoy");
    expect(claveDe(TARDE)).toBe("luz");
    expect(claveDe(new Date("2026-12-23T12:00:00Z"))).toBeNull();
    expect(claveDe(new Date("2026-12-23T23:30:00Z"))).toBeNull();
  });
  it("publica una sola vez cada mensaje", async () => {
    const t = montar();
    expect(await publicarCanal(t.e, MANANA)).toBe("luz-hoy");
    expect(await publicarCanal(t.e, MANANA)).toBeNull();
    expect(await publicarCanal(t.e, TARDE)).toBe("luz");
    expect(t.enviados).toHaveLength(2);
    expect(t.marcas()).toBe(3);
  });
  it("no publica si ya lo hizo GitHub o si faltan precios", async () => {
    const g = montar({ github: true });
    expect(await publicarCanal(g.e, TARDE)).toBeNull();
    expect(g.enviados).toHaveLength(0);
    for (const precios of [null, P.map((x, h) => (h < 5 ? null : x))]) {
      const s = montar({ precios });
      expect(await publicarCanal(s.e, TARDE)).toBeNull();
      expect(s.marcas()).toBe(0);
    }
  });
  it("si Telegram falla, queda libre para reintentar", async () => {
    const t = montar({ status: 500 });
    expect(await publicarCanal(t.e, TARDE)).toBeNull();
    expect(t.marcas()).toBe(0);
  });
});

describe("aviso de la hora barata", () => {
  const e = { web: "https://comparadortarifaluz.es" } as EntornoBot;
  it("elige horas en las que se está despierto", () => {
    const noche = P.map((x, h) => (h < 6 ? 0.01 : x));
    expect(franjaDeDia(noche)!.inicio).toBe(14);
    expect(franjaDeDia(P.map((x, h) => (h >= 22 ? 0.01 : x)))!.inicio).toBeLessThanOrEqual(21);
  });
  it("solo avisa justo antes de que empiece", () => {
    expect(mensajeHoraBarata(e, P, 13 * 60 + 30)).toBeNull();
    expect(mensajeHoraBarata(e, P, 13 * 60 + 45)!.texto).toContain("de 14:00 a 16:00");
    expect(mensajeHoraBarata(e, P, 14 * 60 + 30)).toBeNull();
  });
});

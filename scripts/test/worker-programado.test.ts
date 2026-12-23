// El cron del Worker de principio a fin, con la base de datos y la red simuladas.
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../apps/worker/src/index";

async function disparar(hora: string, extra: Record<string, string> = {}, manana = true) {
  vi.useFakeTimers({ now: new Date(hora), toFake: ["Date"] });
  const pedidas: string[] = [];
  vi.stubGlobal("fetch", async (u: string) => (pedidas.push(String(u)), new Response(null, { status: 204 })));
  const consulta = { bind: () => consulta, first: async () => (manana ? { si: 1, publicado_telegram: 1 } : null), all: async () => ({ results: [] }), run: async () => {} };
  const esperas: Promise<unknown>[] = [];
  await worker.scheduled({ scheduledTime: Date.parse(hora) }, { DB: { prepare: () => consulta }, ...extra } as never, { waitUntil: (p) => void esperas.push(p) });
  await Promise.all(esperas);
  return pedidas;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("cron del Worker", () => {
  it("sin TAREAS_TOKEN no llama a GitHub", async () => {
    expect(await disparar("2026-12-23T06:30:00Z")).toEqual([]);
  });
  it("con TAREAS_TOKEN lanza lo que toca y nada fuera de hora", async () => {
    const t = { TAREAS_TOKEN: "x" };
    expect((await disparar("2026-12-23T06:30:00Z", t))[0]).toContain("/redes.yml/");
    expect((await disparar("2026-12-23T04:00:00Z", t))[0]).toContain("/tarifas.yml/");
    expect(await disparar("2026-12-23T09:00:00Z", t)).toEqual([]);
  });
  it("por la mañana no pide a Red Eléctrica el precio de mañana; por la tarde, sí", async () => {
    expect(await disparar("2026-12-23T09:00:00Z", {}, false)).toEqual([]);
    expect((await disparar("2026-12-23T18:15:00Z", {}, false))[0]).toContain("apidatos.ree.es");
  });
});

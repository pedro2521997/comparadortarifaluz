// Textos propios de tarifas y compañías (data/textos/). No falla porque una oferta cambie: eso solo retira su texto, y aquí se avisa.
// Después de revisar textos: HUELLAS=1 npx vitest run scripts/test/textos-propios.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aparatos, tarifas } from "../../apps/web/src/lib/datos";
import { leer } from "../../apps/web/src/lib/leer-textos";
import { marcas, slugTarifa } from "../../apps/web/src/lib/catalogo";
import { huellaCompania, huellaTarifa, mismaOferta, textoCompania, textoTarifa, TEXTOS_COMPANIA, TEXTOS_TARIFA } from "../../apps/web/src/lib/textos-propios";

const conFicha = tarifas.filter((t) => t.tipo !== "pvpc");

if (process.env.HUELLAS) {
  const orden = <T>(o: [string, T][]) => Object.fromEntries(o.sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(
    new URL("../../data/textos/huellas.json", import.meta.url),
    JSON.stringify(
      {
        tarifas: orden(conFicha.filter((t) => TEXTOS_TARIFA.has(slugTarifa(t))).map((t) => [slugTarifa(t), huellaTarifa(t)])),
        companias: orden(marcas().filter((m) => TEXTOS_COMPANIA.has(m.slug)).map((m) => [m.slug, huellaCompania(m)])),
      },
      null,
      1,
    ) + "\n",
  );
}

describe("textos propios", () => {
  it("bien escritos: con párrafos, respuestas y sin repetir ninguno", () => {
    const ejemplos = leer(readFileSync(new URL("../../data/textos/aparatos.txt", import.meta.url), "utf8"));
    expect(aparatos.filter((a) => !ejemplos.get(a.slug)?.titulo).map((a) => a.slug)).toEqual([]);
    const todos = [...TEXTOS_TARIFA, ...TEXTOS_COMPANIA, ...ejemplos];
    const vistos = new Map<string, string>();
    for (const [s, x] of todos) {
      expect(x.parrafos.length, s).toBeGreaterThan(1);
      expect(x.preguntas.every((q) => q.p && q.r), s).toBe(true);
      for (const p of [...x.parrafos, ...x.preguntas.map((q) => q.r)]) {
        expect(vistos.get(p), `${s} repite un texto`).toBeUndefined();
        vistos.set(p, s);
      }
    }
    for (const [s, x] of TEXTOS_COMPANIA) expect(x.fuente?.url, s).toMatch(/^https:\/\//);
  });
  it("ninguna variable se queda sin rellenar", () => {
    for (const t of conFicha) {
      const x = textoTarifa(t);
      if (x) expect(JSON.stringify(x), slugTarifa(t)).not.toMatch(/[{}](?!["\],}])\w|undefined|NaN|Infinity/);
    }
    const sin = conFicha.filter((t) => !textoTarifa(t)).map(slugTarifa);
    const sinCompania = marcas().filter((m) => !textoCompania(m)?.preguntas.length).map((m) => m.slug);
    if (sin.length || sinCompania.length) console.warn(`Textos por escribir o revisar: ${[...sin, ...sinCompania].join(", ")}`);
  });
  it("un cambio de condiciones o de precio retira el texto; uno pequeño, no", () => {
    const t = conFicha.find((x) => x.tipo === "fijo")!;
    const h = huellaTarifa(t);
    expect(mismaOferta(h, huellaTarifa({ ...t, energia: { p1: t.energia!.p1 * 1.05, p2: t.energia!.p2 * 1.05, p3: t.energia!.p3 * 1.05 } }))).toBe(true);
    expect(mismaOferta(h, huellaTarifa({ ...t, energia: { p1: t.energia!.p1 * 1.4, p2: t.energia!.p2, p3: t.energia!.p3 } }))).toBe(false);
    expect(mismaOferta(h, huellaTarifa({ ...t, permanencia_meses: t.permanencia_meses + 12 }))).toBe(false);
  });
});

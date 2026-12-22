import { describe, expect, it } from "vitest";
import { previsionDe } from "../../apps/web/src/lib/prevision";
import { bloquePrevision } from "../../apps/web/src/lib/bloque-precios";
import { enRueda } from "../../apps/web/src/lib/relacionados";
import { ponerPrecioManana } from "../../apps/worker/src/precio-manana";

const dia = (fecha: string, p: number) => ({ fecha, precios: Array.from({ length: 24 }, (_, h) => p + h / 1000) });
// Jueves 17 a martes 22 de diciembre de 2026 (19 y 20, fin de semana)
const DIAS = [dia("2026-12-17", 0.1), dia("2026-12-18", 0.2), dia("2026-12-19", 0.9), dia("2026-12-20", 0.9), dia("2026-12-21", 0.3), dia("2026-12-22", 0.4)];

describe("previsión de mañana", () => {
  it("usa los tres últimos días del mismo tipo, sin mezclar laborables y fines de semana", () => {
    const p = previsionDe("2026-12-23", DIAS, new Set())!;
    expect(p.base).toEqual(["2026-12-18", "2026-12-21", "2026-12-22"]);
    expect(p.precios[0]).toBeCloseTo(0.3);
  });
  it("sin tres días comparables no inventa nada", () => {
    expect(previsionDe("2026-12-26", DIAS, new Set())).toBeNull();
  });
});

describe("el Worker cambia la previsión por el precio oficial", () => {
  const p = previsionDe("2026-12-23", DIAS, new Set())!;
  const html = `<title>Viejo</title><meta name="description" content="Desc vieja"><meta property="og:title" content="Viejo"><p class="lead" data-lead-prevision data-astro-cid-x>Se espera</p><div class="precio-dia" data-modo="manana" data-fecha="2026-12-23" data-prevision aria-live="polite">${bloquePrevision("2026-12-23", p.precios, p.base)}</div><div data-mientras data-astro-cid-x>días</div>`;
  const oficial = Array.from({ length: 24 }, (_, h) => (h === 4 ? 0.05 : 0.2));

  it("pone precio, título, descripción y entradilla", () => {
    const s = ponerPrecioManana(html, "2026-12-23", oficial)!;
    expect(s).not.toMatch(/es una previsión|<!--prevision|data-prevision|Viejo|Desc vieja|Se espera/i);
    expect(s.match(/mañana por horas, 23 de diciembre de 2026/g)).toHaveLength(2);
    expect(s).toContain("0,050 €/kWh");
    expect(s).toContain("<div data-mientras hidden");
  });
  it("no toca la página de otro día ni la que ya trae el precio", () => {
    expect(ponerPrecioManana(html, "2026-12-24", oficial)).toBeNull();
    expect(ponerPrecioManana("<title>x</title>", "2026-12-23", oficial)).toBeNull();
  });
});

describe("enlaces relacionados en rueda", () => {
  it("todos reciben los mismos enlaces y nadie se enlaza a sí mismo", () => {
    const l = ["a", "b", "c", "d", "e"];
    const r = l.flatMap((x) => enRueda(l, (y) => y === x, 2));
    for (const x of l) expect(r.filter((y) => y === x)).toHaveLength(2);
    expect(enRueda(l, (y) => y === "e", 9)).toEqual(["a", "b", "c", "d"]);
  });
});

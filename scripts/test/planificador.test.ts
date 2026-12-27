// Cuentas de las tarjetas interactivas de precio de la luz hoy y mañana.
import { describe, expect, it } from "vitest";
import { calendario, costeDesde, decidir, duracion, MARCADOR_VACIO, mejorInicio, resolver, tiraHoras } from "../../apps/web/src/lib/planificador";
import { termometro, tendencia, USOS } from "../../apps/web/src/lib/usos";
import { dias } from "../../apps/web/src/lib/datos";
import { sumarDias } from "../../apps/web/src/lib/formato";

// Barato de 12 a 15 h, caro de 20 a 22 h.
const p = Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 15 ? 0.05 : h >= 20 && h < 22 ? 0.3 : 0.15));
const lavadora = { id: "l", nombre: "Lavadora", kwh: 1, horas: 2 };

describe("planificador", () => {
  it("coste de un uso repartido en sus horas, con impuestos", () => {
    expect(costeDesde(p, 12, lavadora, 1.2)).toBeCloseTo(0.06);
    expect(costeDesde(p, 23, lavadora, 1.2)).toBeNull();
    expect(costeDesde([...p.slice(0, 2), null, ...p.slice(3)], 1, lavadora, 1)).toBeNull();
  });
  it("mejor y peor hora de inicio", () => {
    expect(mejorInicio(p, lavadora, 1)!.inicio).toBe(12);
    expect(mejorInicio(p, lavadora, 1, 0, true)!.inicio).toBe(20);
    expect(mejorInicio(p, lavadora, 1, 23)).toBeNull();
  });
  it("esperar solo si se ahorra de verdad", () => {
    expect(decidir(p, lavadora, 1, 9)).toMatchObject({ esperar: true, mejor: { inicio: 12 } });
    expect(decidir(p, lavadora, 1, 12)!.esperar).toBe(false);
    expect(decidir(p, { ...lavadora, kwh: 0.1 }, 1, 9)!.esperar).toBe(false);
    // De noche mira también el día siguiente.
    expect(decidir([...p, ...p], lavadora, 1, 20)!.mejor.inicio).toBe(36);
    expect(decidir(p, lavadora, 1, 23)).toBeNull();
  });
  it("tira, duración, calendario y marcador", () => {
    expect(tiraHoras(p, { inicio: 12, horas: 2, ahora: 5 }).match(/tira__h--sel/g)).toHaveLength(2);
    expect(duracion(130)).toBe("2 h 10 min");
    expect(duracion(60)).toBe("1 h");
    expect(calendario("2026-12-28", [{ inicio: 22, horas: 2, titulo: "x", detalle: "y" }])).toContain("DTEND;TZID=Europe/Madrid:20261228T235900");
    const m = resolver({ ...MARCADOR_VACIO, pendientes: { a: "sube", b: "baja" } }, "a", "sube");
    expect(m).toEqual({ pendientes: { b: "baja" }, aciertos: 1, total: 1, racha: 1 });
    expect(resolver(m, "b", "sube")).toMatchObject({ aciertos: 1, total: 2, racha: 0 });
    expect(resolver(m, "c", "sube")).toBe(m);
  });
  it("estadísticas del último año con los datos reales", () => {
    const f = dias.at(-1)!.fecha;
    const t = termometro(f)!;
    expect(t.masCaros).toBeGreaterThanOrEqual(0);
    expect(t.masCaros).toBeLessThanOrEqual(1);
    const s = tendencia(sumarDias(f, 1))!;
    expect(s.suben).toBeLessThanOrEqual(s.veces);
    expect(USOS.every((u) => u.kwh > 0 && u.horas > 0)).toBe(true);
  });
});

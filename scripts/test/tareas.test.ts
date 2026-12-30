import { describe, expect, it } from "vitest";
import { lanzar, tareaDe } from "../../apps/worker/src/tareas";

describe("tareas a su hora (Worker)", () => {
  it("usa la hora de Madrid en invierno y en verano", () => {
    expect(tareaDe(new Date("2026-12-23T06:30:00Z"), false)).toBe("redes"); // 7:30
    expect(tareaDe(new Date("2027-07-01T05:30:00Z"), false)).toBe("redes"); // 7:30
    expect(tareaDe(new Date("2027-07-01T06:15:00Z"), false)).toBeNull();
    expect(tareaDe(new Date("2026-12-23T04:00:00Z"), false)).toBe("tarifas"); // 5:00
    expect(tareaDe(new Date("2026-12-23T12:15:00Z"), false)).toBe("diario"); // 13:15
  });
  it("la luz de mañana solo se lanza si ya hay precio, y hay repaso", () => {
    const h2030 = new Date("2026-12-23T19:30:00Z");
    expect(tareaDe(h2030, false)).toBeNull();
    expect(tareaDe(h2030, true)).toBe("redes");
    expect(tareaDe(new Date("2026-12-23T20:30:00Z"), true)).toBe("redes");
  });
  it("cada tarea sale una vez por hueco con un cron de 15 minutos", () => {
    const dia = Array.from({ length: 96 }, (_, i) => tareaDe(new Date(Date.parse("2026-12-22T23:00:00Z") + i * 900e3), true)).filter(Boolean);
    expect(dia.filter((x) => x === "tarifas")).toHaveLength(1);
    expect(dia.filter((x) => x === "diario")).toHaveLength(2);
    expect(dia.filter((x) => x === "redes")).toHaveLength(5);
  });
  it("reintenta si GitHub falla, pero no si el token no vale", async () => {
    const con = (estados: number[]) => {
      const urls: string[] = [];
      const f = (async (u: string) => (urls.push(u), new Response(null, { status: estados[urls.length - 1] }))) as unknown as typeof fetch;
      return { f, urls };
    };
    const a = con([502, 204]);
    expect(await lanzar("redes", "x", a.f)).toBe(true);
    expect(a.urls).toHaveLength(2);
    expect(a.urls[0]).toMatch(/\/actions\/workflows\/redes\.yml\/dispatches$/);
    const b = con([401, 204]);
    expect(await lanzar("redes", "x", b.f)).toBe(false);
    expect(b.urls).toHaveLength(1);
  });
});

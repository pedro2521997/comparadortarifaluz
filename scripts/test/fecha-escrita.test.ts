import { describe, expect, it } from "vitest";
import { fechaDeTexto } from "../../apps/web/src/lib/formato";

describe("fechas escritas a mano", () => {
  it("siempre día, mes y año", () => {
    for (const t of ["01/02/2026", "1/2/26", "1-2-2026", "01.02.2026", "01022026", " 1 2 2026 "]) expect(fechaDeTexto(t)).toBe("2026-02-01");
  });
  it("rechaza lo que no es una fecha", () => {
    for (const t of ["", "31/02/2026", "12/25/2026", "1/2", "ayer"]) expect(fechaDeTexto(t)).toBeNull();
  });
});

// Recuadro del precio de la luz para otras webs (apps/worker/src/widget.ts).
import { describe, expect, it } from "vitest";
import { widgetPrecio } from "../../apps/worker/src/widget";

const P = Array.from({ length: 24 }, (_, h) => (h === 14 || h === 15 ? 0.06 : h === 20 || h === 21 ? 0.3 : 0.15));

describe("recuadro para insertar", () => {
  it("da el precio de ahora, las franjas y la fuente, sin JavaScript ni recursos externos", () => {
    const h = widgetPrecio("2026-12-25", P, 14);
    expect(h).toContain("Viernes, 25 de diciembre de 2026");
    expect(h).toContain("Ahora: <strong>0,060 €/kWh");
    expect(h).toContain("de 20:00 a 22:00 (0,300 €/kWh)");
    expect(h.match(/<rect/g)).toHaveLength(24);
    expect(h).toContain("Red Eléctrica");
    expect(h).toContain('content="noindex"');
    expect(h).not.toMatch(/<script|<link|src=/);
  });
  it("aguanta la hora que falta en marzo, los precios negativos y el día sin datos", () => {
    const raro = P.map((x, h) => (h === 2 ? null : h === 3 ? -0.01 : x));
    const h = widgetPrecio("2027-03-28", raro, 2);
    expect(h).not.toMatch(/NaN|undefined|height="-/);
    expect(h.match(/<rect/g)).toHaveLength(23);
    expect(widgetPrecio("2026-12-25", null, 5)).toContain("aún no está disponible");
  });
});

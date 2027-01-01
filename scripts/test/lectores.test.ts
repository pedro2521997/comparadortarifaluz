// Lectura diaria de precios en las webs de las compañías (scripts/leer-webs.mjs, scripts/lib/lectores.mjs).
// Los textos de webs.json son extractos de las páginas reales: node scripts/extractos-webs.mjs
import { describe, expect, it } from "vitest";
import { porRevisar } from "@lst/tarifa";
import manuales from "../../data/tarifas-manuales.json";
import webs from "./webs.json";
// @ts-expect-error módulo .mjs sin tipos
import { LECTORES, textoDe } from "../lib/lectores.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { aplicar, potenciaBoe } from "../leer-webs.mjs";

const HOY = "2026-12-28";
const tarifa = (id: string) => (manuales.tarifas as any[]).find((t) => t.id === id);

describe("lectores", () => {
  it("cada lector tiene su tarifa y su extracto", () => {
    for (const id of Object.keys(LECTORES)) {
      expect(tarifa(id), id).toBeDefined();
      expect(webs, id).toHaveProperty(id);
    }
  });
  it.each(Object.entries(webs))("%s lee los precios de su página", (id, { texto, lee }) => {
    expect(JSON.parse(JSON.stringify(LECTORES[id](texto)))).toEqual(lee);
  });
  it("precios comprobados a mano el 28/12/2026", () => {
    const lee = (id: string) => LECTORES[id]((webs as any)[id].texto);
    expect(lee("endesa-conecta-luz")).toMatchObject({ energia: { p1: 0.144433 }, potencia: { p1: 0.093666 }, descuento: { pct: 0.1, meses: 12 } });
    expect(lee("pepeenergy-estable")).toMatchObject({ energia: { p1: 0.1199 }, potencia: { p1: 0.1334, p2: 0.0595 }, cuota_fija_mes: 3.31 });
    expect(lee("factorenergia-respira").energia).toEqual({ p1: 0.3234, p2: 0.2767, p3: 0.2093 });
    expect(lee("nexus-luz-eficiente").energia).toEqual({ p1: 0.2189, p2: 0.1661, p3: 0.0956 });
    expect(lee("totalenergies-a-tu-aire-siempre-4000").energia.p1).toBe(0.219);
    expect(lee("som-energia-periodos").energia).toEqual({ p1: 0.31, p2: 0.218, p3: 0.197 });
    expect(lee("bonarea-triple")).toEqual({ energia: { p1: 0.2, p2: 0.15, p3: 0.125 }, potencia: { p1: 0.11, p2: 0.11 } });
    expect(lee("lumisa-3")).toMatchObject({ energia: { p1: 0.269271 }, descuento: { pct: 0.15, meses: 12 }, conDescuento: 0.22888 });
    expect(lee("silleda-eficiente").energia).toEqual({ p1: 0.207734, p2: 0.181916, p3: 0.164151 });
  });
  it("si la página ya no es la misma, falla en lugar de inventar", () => {
    for (const [id, leer] of Object.entries(LECTORES) as [string, (t: string) => unknown][]) {
      expect(() => leer("Página en mantenimiento. Desde 0,1234 €/kWh"), id).toThrow();
    }
  });
  it("textoDe quita etiquetas, scripts y entidades", () => {
    expect(textoDe("<p>Potencia &le; 10&nbsp;kW</p><script>0,1</script> <b>0,2</b> &euro;/d&#xED;a")).toBe(" Potencia ≤ 10 kW 0,2 €/día");
  });
});

describe("aplicar una lectura", () => {
  // Con precios fijos: si estos tests dependieran del precio de hoy, un cambio real pararía la publicación diaria.
  const t = { ...tarifa("pepeenergy-estable"), tipo: "fijo", energia: { p1: 0.12, p2: 0.12, p3: 0.12 }, potencia: { p1: 0.1334, p2: 0.0595 }, cuota_fija_mes: 3.31, notas: "", info: {} };
  const leido = { energia: { p1: 0.125, p2: 0.125, p3: 0.125 }, potencia: { p1: 0.1334, p2: 0.0595 }, cuota_fija_mes: 3.31 };
  it("pone el precio nuevo y la fecha", () => {
    const n = aplicar(t, leido, HOY);
    expect([n.energia.p1, n.fecha_comprobacion, n.lectura_diaria]).toEqual([0.125, HOY, true]);
  });
  it("no acepta saltos raros sin permiso", () => {
    const loco = { ...leido, energia: { p1: 0.24, p2: 0.24, p3: 0.24 } };
    expect(() => aplicar(t, loco, HOY)).toThrow(/un precio cambia/);
    expect(aplicar(t, loco, HOY, true).energia.p1).toBe(0.24);
    expect(() => aplicar(t, { ...leido, energia: { p1: 12, p2: 12, p3: 12 } }, HOY, true)).toThrow(/fuera de lo normal/);
  });
  it("la potencia «al precio del BOE» sale de los valores regulados", () => {
    expect(potenciaBoe("2026-12-28")).toEqual({ p1: 0.0759, p2: 0.00199 });
    expect(aplicar({ ...t, tipo: "indexada", energia: null, indexada: { margen_kwh: 0 }, potencia: { p1: 0.08, p2: 0.002 } }, { potencia: "boe", cuota_fija_mes: 6.08 }, "2026-12-28").potencia).toEqual({ p1: 0.0759, p2: 0.00199 });
  });
  it("avisa si aparece o cambia un descuento", () => {
    expect(() => aplicar(t, { ...leido, descuento: { pct: 0.2, meses: 12 } }, HOY)).toThrow(/descuento/);
  });
  it("no pierde decimales si la web los redondea", () => {
    const potencia = { p1: 0.075903, p2: 0.001987 };
    expect(aplicar({ ...t, potencia }, { ...leido, potencia: { p1: 0.0759, p2: 0.002 } }, HOY).potencia).toEqual(potencia);
    expect(aplicar({ ...t, potencia }, { ...leido, potencia: { p1: 0.0769, p2: 0.002 } }, HOY).potencia.p1).toBe(0.0769);
  });
});

describe("por revisar", () => {
  const base = { ...tarifa("pepeenergy-estable"), fecha_comprobacion: "2026-12-20", info: {} };
  it("las de lectura diaria, a los 7 días; las copiadas a mano, a los 45", () => {
    expect(porRevisar({ ...base, lectura_diaria: true }, "2026-12-27")).toBe(false);
    expect(porRevisar({ ...base, lectura_diaria: true }, "2026-12-29")).toBe(true);
    expect(porRevisar({ ...base, lectura_diaria: false }, "2026-12-29")).toBe(false);
  });
  it("las copiadas a mano, en cuanto caduca la oferta", () => {
    const t = { ...base, lectura_diaria: false, info: { validez: "Oferta válida hasta el 31/12/2026" } };
    expect(porRevisar(t, "2026-12-31")).toBe(false);
    expect(porRevisar(t, "2027-01-01")).toBe(true);
  });
  it("las de la CNMC, también, aunque escriba la fecha de otra forma", () => {
    const t = (validez: string) => ({ ...base, origen: "cnmc" as const, lectura_diaria: false, info: { validez } });
    const diciembre = t("Oferta válida desde 24-sept-2026 hasta 31-dic-2026");
    expect(porRevisar(diciembre, "2026-12-31")).toBe(false);
    expect(porRevisar(diciembre, "2027-01-01")).toBe(true);
    const enero = t("Oferta válida desde 03-nov-2026 hasta 11-ene-2027");
    expect(porRevisar(enero, "2027-01-11")).toBe(false);
    expect(porRevisar(enero, "2027-01-12")).toBe(true);
    expect(porRevisar(t("Oferta válida desde 01-dic-2026 hasta 30-sept-2026"), "2026-12-21")).toBe(true);
  });
});

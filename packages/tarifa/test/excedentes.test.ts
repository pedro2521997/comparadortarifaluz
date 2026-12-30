import { describe, expect, it } from "vitest";
import regulados from "../../../data/regulados.json";
import festivosJson from "../../../data/festivos.json";
import {
  calcularFactura,
  generarExcedentes,
  precioExcedentes,
  precioExcedentesDeTexto,
  type Lectura,
  type Tarifa,
  type Regulados,
} from "../src/index";

const festivos = new Set(festivosJson.fechas);
const ctx = { regulados: regulados as Regulados, festivos };

const tarifa = (extra: Partial<Tarifa> = {}): Tarifa => ({
  id: "fija", comercializadora: "X", nombre: "Fija", tipo: "fijo",
  potencia: { p1: 0.1, p2: 0.01 }, energia: { p1: 0.12, p2: 0.12, p3: 0.12 },
  cuota_fija_mes: 0, permanencia_meses: 0, servicios_obligatorios: [],
  url_fuente: "", fecha_comprobacion: "2026-10-01", comision: false, url_contratar: "",
  ...extra,
});

function plano(desde: string, dias: number, kwh: number, horas = [...Array(24).keys()]): Lectura[] {
  const out: Lectura[] = [];
  const base = Date.parse(desde + "T00:00:00Z");
  for (let d = 0; d < dias; d++) {
    const fecha = new Date(base + d * 86_400_000).toISOString().slice(0, 10);
    for (const h of horas) out.push({ fecha, hora: h, kwh });
  }
  return out;
}

describe("precio de excedentes en la letra pequeña", () => {
  it("lee €/kWh y €/MWh", () => {
    expect(precioExcedentesDeTexto("Precio energía excedentaria del autoconsumo 0,06 €/kWh. Requiere…")).toBe(0.06);
    expect(precioExcedentesDeTexto("la energía excedentaria será compensada a un precio fijo de 40€/MWh.")).toBe(0.04);
    expect(precioExcedentesDeTexto("compensación de excedentes a 0.05 euros/kWh")).toBe(0.05);
  });
  it("no confunde otros precios", () => {
    expect(precioExcedentesDeTexto("Término de energía 0,173673 €/kWh. Para autoconsumo con excedentes hasta 15 kW.")).toBeNull();
    expect(precioExcedentesDeTexto(undefined)).toBeNull();
  });
  it("PVPC al mercado; el dato explícito manda sobre las notas", () => {
    expect(precioExcedentes(tarifa({ tipo: "pvpc" }))).toEqual({ tipo: "mercado" });
    expect(precioExcedentes(tarifa({ excedente_eur_kwh: 0.07, notas: "excedentes a 0,05 €/kWh" }))).toEqual({ tipo: "fijo", eurKwh: 0.07 });
    expect(precioExcedentes(tarifa())).toBeNull();
  });
});

describe("compensación en la factura", () => {
  const consumo = plano("2026-06-01", 30, 0.5); // 360 kWh → 43,2 € de energía

  it("descuenta los excedentes a su precio y rebaja el total", () => {
    const t = tarifa({ excedente_eur_kwh: 0.05 });
    const sin = calcularFactura(consumo, t, { p1: 4, p2: 4 }, ctx);
    const exc = plano("2026-06-01", 30, 0.5, [11, 12, 13, 14]); // 60 kWh → 3 €
    const con = calcularFactura(consumo, t, { p1: 4, p2: 4 }, { ...ctx, excedentes: exc });
    expect(con.excedentesKwh).toBeCloseTo(60, 6);
    expect(con.compensacion).toBeCloseTo(3, 2);
    expect(con.energia).toBe(sin.energia);
    expect(sin.total - con.total).toBeGreaterThan(3); // más el impuesto eléctrico y el IVA de esos 3 €
    expect(sin.total - con.total).toBeLessThan(3 * 1.06 * 1.22);
    expect(con.excedentesSinPrecio).toBe(false);
  });

  it("la compensación de un mes no pasa de la energía de ese mes", () => {
    const t = tarifa({ excedente_eur_kwh: 0.1 });
    const exc = plano("2026-06-01", 30, 5, [12]); // 150 kWh × 0,1 = 15 € > energía
    const poco = plano("2026-06-01", 30, 0.1); // 72 kWh → 8,64 €
    const f = calcularFactura(poco, t, { p1: 4, p2: 4 }, { ...ctx, excedentes: exc });
    expect(f.compensacion).toBeCloseTo(f.energia, 2);
    expect(f.avisos.some((a) => a.includes("no se compensa"))).toBe(true);
  });

  it("con batería virtual, lo que sobra en un mes baja el total de los siguientes", () => {
    const t = tarifa({ excedente_eur_kwh: 0.1, bateria_virtual: {} });
    const poco = plano("2026-06-01", 61, 0.1); // 7,2–7,4 kWh al mes → unos 8,7 € de energía
    const exc = plano("2026-06-01", 30, 5, [12]); // solo junio: 15 €
    const c = { ...ctx, excedentes: exc };
    const sin = calcularFactura(poco, t, { p1: 4, p2: 4 }, c);
    const con = calcularFactura(poco, t, { p1: 4, p2: 4 }, { ...c, bateriaVirtual: true });
    expect(sin.bateria).toBe(0);
    expect(con.bateria).toBeCloseTo(15 - 72 * 0.12, 2);
    expect(sin.total - con.total).toBeCloseTo(con.bateria, 2);
    // Una tarifa sin batería no cambia, y el saldo que llega el último mes aún no se ha usado.
    expect(calcularFactura(poco, tarifa({ excedente_eur_kwh: 0.1 }), { p1: 4, p2: 4 }, { ...c, bateriaVirtual: true }).total).toBe(sin.total);
    expect(calcularFactura(plano("2026-06-01", 30, 0.1), t, { p1: 4, p2: 4 }, { ...c, bateriaVirtual: true }).bateria).toBe(0);
  });

  it("la batería virtual no deja la factura en negativo ni depende del mes en que empieza el año", () => {
    const t = tarifa({ excedente_eur_kwh: 0.06, bateria_virtual: {} });
    const anio = (desde: string, hasta: string, kwhVertidos: number) =>
      calcularFactura(plano(desde, 365, 0.15), t, { p1: 4, p2: 4 }, { ...ctx, excedentes: generarExcedentes({ desde, hasta, anualKwh: kwhVertidos }), bateriaVirtual: true });
    expect(anio("2025-07-01", "2026-06-30", 50000).total).toBeCloseTo(0, 1);
    const enero = anio("2025-01-01", "2025-12-31", 4000), julio = anio("2025-07-01", "2026-06-30", 4000);
    expect(enero.bateria).toBeGreaterThan(20);
    expect(Math.abs(enero.bateria - julio.bateria)).toBeLessThan(3);
  });

  it("sin precio publicado: se calcula sin compensar y se avisa", () => {
    const exc = plano("2026-06-01", 30, 0.5, [12]);
    const f = calcularFactura(consumo, tarifa(), { p1: 4, p2: 4 }, { ...ctx, excedentes: exc });
    expect(f.compensacion).toBe(0);
    expect(f.excedentesSinPrecio).toBe(true);
  });

  it("PVPC: excedentes al precio del mercado de cada hora", () => {
    const pvpc = Object.fromEntries([...Array(30).keys()].map((d) => [`2026-06-${String(d + 1).padStart(2, "0")}`, Array(24).fill(0.15)]));
    const spot = Object.fromEntries(Object.keys(pvpc).map((f) => [f, Array(24).fill(0.04)]));
    const exc = plano("2026-06-01", 30, 1, [12]); // 30 kWh × 0,04 = 1,2 €
    const f = calcularFactura(consumo, tarifa({ tipo: "pvpc", potencia: null, energia: null }), { p1: 4, p2: 4 }, {
      ...ctx, pvpc, mercado: { spot, ajustes: {} }, excedentes: exc,
    });
    expect(f.compensacion).toBeCloseTo(1.2, 2);
  });
});

describe("reparto solar de unos excedentes anuales", () => {
  it("suma lo pedido, solo de día y más en verano", () => {
    const l = generarExcedentes({ desde: "2026-01-01", hasta: "2026-12-31", anualKwh: 1500 });
    const total = l.reduce((a, x) => a + x.kwh, 0);
    expect(total).toBeCloseTo(1500, 0);
    expect(l.every((x) => x.hora >= 6 && x.hora <= 21)).toBe(true);
    const mes = (m: string) => l.filter((x) => x.fecha.slice(5, 7) === m).reduce((a, x) => a + x.kwh, 0);
    expect(mes("07")).toBeGreaterThan(mes("12") * 2);
  });
});

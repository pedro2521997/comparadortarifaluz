import { describe, expect, it } from "vitest";
import regulados from "../../../data/regulados.json";
import festivosJson from "../../../data/festivos.json";
import {
  calcularFactura,
  compararTarifas,
  periodoEnergia,
  repartoPorPeriodos,
  desplazarPuntaAValle,
  mejorFranja,
  nivelesDelDia,
  type Lectura,
  type Tarifa,
  type Regulados,
} from "../src/index";

const festivos = new Set(festivosJson.fechas);
const ctx = { regulados: regulados as Regulados, festivos };

const fija: Tarifa = {
  id: "fija", comercializadora: "X", nombre: "Fija", tipo: "fijo",
  potencia: { p1: 0.1, p2: 0.01 }, energia: { p1: 0.12, p2: 0.12, p3: 0.12 },
  cuota_fija_mes: 0, permanencia_meses: 0, servicios_obligatorios: [],
  url_fuente: "", fecha_comprobacion: "2026-10-01", comision: false, url_contratar: "",
};

function mesPlano(desde: string, dias: number, kwh = 0.5): Lectura[] {
  const out: Lectura[] = [];
  const base = Date.parse(desde + "T00:00:00Z");
  for (let d = 0; d < dias; d++) {
    const fecha = new Date(base + d * 86_400_000).toISOString().slice(0, 10);
    for (let h = 0; h < 24; h++) out.push({ fecha, hora: h, kwh });
  }
  return out;
}

describe("periodos 2.0TD", () => {
  it("lunes laborable", () => {
    expect(periodoEnergia("2026-10-19", 7, festivos)).toBe(3);
    expect(periodoEnergia("2026-10-19", 8, festivos)).toBe(2);
    expect(periodoEnergia("2026-10-19", 10, festivos)).toBe(1);
    expect(periodoEnergia("2026-10-19", 14, festivos)).toBe(2);
    expect(periodoEnergia("2026-10-19", 18, festivos)).toBe(1);
    expect(periodoEnergia("2026-10-19", 22, festivos)).toBe(2);
  });
  it("fin de semana y festivo nacional son valle todo el día", () => {
    expect(periodoEnergia("2026-10-18", 12, festivos)).toBe(3); // domingo
    expect(periodoEnergia("2026-10-12", 12, festivos)).toBe(3); // lunes, 12 de octubre
  });
});

describe("factura", () => {
  it("descuenta la energía a ciertas horas, como Sun Club (45 % de 12 a 18 h)", () => {
    const ls = mesPlano("2026-10-01", 31); // 0,5 kWh cada hora: 93 kWh de 12 a 18 h
    const pot = { p1: 4.6, p2: 4.6 };
    const sin = calcularFactura(ls, fija, pot, ctx);
    const con = calcularFactura(ls, { ...fija, descuento_horas: { pct: 0.45, desde: 12, hasta: 18 } }, pot, ctx);
    expect(con.kwhConDescuento).toBeCloseTo(93, 6);
    expect(con.descuentoHoras).toBeCloseTo(93 * 0.12 * 0.45, 2);
    expect(sin.energia - con.energia).toBeCloseTo(con.descuentoHoras, 1);
    expect(sin.total - con.total).toBeCloseTo(con.descuentoHoras * 1.0511 * 1.21, 1);
    expect(sin.descuentoHoras).toBe(0);
  });
  it("aplica la rebaja de impuestos del 22 de marzo al 31 de mayo de 2026", () => {
    const abril = calcularFactura(mesPlano("2026-04-01", 30), fija, { p1: 4.6, p2: 4.6 }, ctx);
    expect(abril.iva / abril.baseIva).toBeCloseTo(0.1, 3);
    expect(abril.iee).toBeCloseTo(0.36, 2); // 0,5 %, pero como mínimo 1 € por MWh: 360 kWh
    const junio = calcularFactura(mesPlano("2026-06-01", 30), fija, { p1: 4.6, p2: 4.6 }, ctx);
    expect(junio.iva / junio.baseIva).toBeCloseTo(0.21, 3);
    expect(junio.iee / (junio.potencia + junio.energia + junio.bonoSocial)).toBeCloseTo(0.0511, 3);
    // El IVA reducido es solo hasta 10 kW.
    const grande = calcularFactura(mesPlano("2026-04-01", 30), fija, { p1: 11, p2: 11 }, ctx);
    expect(grande.iva / grande.baseIva).toBeCloseTo(0.21, 3);
  });
  it("calcula a mano un mes plano con IVA del 21 %", () => {
    // Octubre de 2026: 31 días, 0,5 kWh cada hora = 372 kWh
    const f = calcularFactura(mesPlano("2026-10-01", 31), fija, { p1: 4.6, p2: 4.6 }, ctx);
    const potencia = (4.6 * 0.1 + 4.6 * 0.01) * 31;
    const energia = 372 * 0.12;
    const bono = 0.024658 * 31;
    const iee = 0.0511269632 * (potencia + energia + bono);
    const alquiler = 0.02663 * 31;
    const base = potencia + energia + bono + iee + alquiler;
    expect(f.dias).toBe(31);
    expect(f.kwh).toBeCloseTo(372);
    expect(f.potencia).toBeCloseTo(potencia, 2);
    expect(f.energia).toBeCloseTo(energia, 2);
    expect(f.total).toBeCloseTo(base * 1.21, 1);
  });

  it("aplica el IVA vigente cada día (10 % en abril de 2026)", () => {
    const abril = calcularFactura(mesPlano("2026-04-01", 30), fija, { p1: 3.3, p2: 3.3 }, ctx);
    expect(abril.iva / abril.baseIva).toBeCloseTo(0.1, 3);
    const mixto = calcularFactura(mesPlano("2026-05-17", 30), fija, { p1: 3.3, p2: 3.3 }, ctx);
    const tipo = mixto.iva / mixto.baseIva;
    expect(tipo).toBeGreaterThan(0.1);
    expect(tipo).toBeLessThan(0.21);
  });

  it("valora la PVPC hora a hora y avisa de los huecos", () => {
    const pvpc: Tarifa = { ...fija, id: "pvpc", tipo: "pvpc", potencia: null, energia: null };
    const lect = mesPlano("2026-10-19", 2, 1);
    const precios = { "2026-10-19": new Array(24).fill(0.1), "2026-10-20": new Array(24).fill(0.2) };
    const f = calcularFactura(lect, pvpc, { p1: 3.3, p2: 3.3 }, { ...ctx, pvpc: precios });
    expect(f.energia).toBeCloseTo(24 * 0.1 + 24 * 0.2, 2);
    const hueco = calcularFactura(lect, pvpc, { p1: 3.3, p2: 3.3 }, { ...ctx, pvpc: { "2026-10-19": new Array(24).fill(0.1) } });
    expect(hueco.horasSinPrecio).toBe(24);
    expect(hueco.avisos.join(" ")).toMatch(/sin precio/);
  });
});

describe("comparador", () => {
  it("ordena solo por precio y deja detrás las tarifas por revisar", () => {
    const cara: Tarifa = { ...fija, id: "cara", energia: { p1: 0.2, p2: 0.2, p3: 0.2 }, comision: true };
    const barataSinComprobar: Tarifa = { ...fija, id: "barata", energia: { p1: 0.05, p2: 0.05, p3: 0.05 }, fecha_comprobacion: null };
    const r = compararTarifas(mesPlano("2026-10-01", 7), [cara, barataSinComprobar, fija], { p1: 3.3, p2: 3.3 }, ctx, "2026-10-21");
    expect(r.map((x) => x.tarifa.id)).toEqual(["fija", "cara", "barata"]);
  });
});

describe("análisis", () => {
  it("reparto por periodos y desplazamiento de consumo", () => {
    const lect = mesPlano("2026-10-19", 5); // lunes a viernes
    const rep = repartoPorPeriodos(lect, festivos);
    expect(rep.porcentaje[1]).toBeCloseTo(8 / 24);
    const movido = desplazarPuntaAValle(lect, festivos, 0.1);
    const total = movido.reduce((a, l) => a + l.kwh, 0);
    expect(total).toBeCloseTo(60);
    expect(repartoPorPeriodos(movido, festivos).porcentaje[1]).toBeCloseTo((8 / 24) * 0.9);
  });
  it("mejor franja de horas", () => {
    const precios = [5, 4, 3, 2, 1, 1, 2, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9];
    expect(mejorFranja(precios, 2)?.inicio).toBe(4);
    expect(mejorFranja(precios, 3)?.inicio).toBe(3);
    expect(nivelesDelDia(precios)[4]).toBe("barata");
    expect(nivelesDelDia(precios)[10]).toBe("cara");
  });
});

describe("perfiles y promociones", () => {
  it("el perfil sintético suma el consumo pedido y respeta el reparto de la factura", async () => {
    const { generarLecturas } = await import("../src/index");
    const l = generarLecturas({ desde: "2025-10-01", hasta: "2026-09-30", anualKwh: 3500, tipo: "estandar", festivos, porPeriodo: { 1: 1000, 2: 1000, 3: 1500 } });
    expect(l).toHaveLength(365 * 24 - 1); // el día del cambio de marzo tiene 23 horas
    expect(l.reduce((a, x) => a + x.kwh, 0)).toBeCloseTo(3500, 0);
    const rep = repartoPorPeriodos(l, festivos);
    expect(rep.kwh[3]).toBeCloseTo(1500, 0);
  });

  it("junta varias facturas: cada una en sus días y el resto según la época", async () => {
    const { lecturasDeFacturas } = await import("../src/index");
    const o = { hasta: "2026-12-29", tipo: "estandar" as const, festivos };
    const suma = (l: { kwh: number }[]) => l.reduce((a, x) => a + x.kwh, 0);
    const kwh = { 1: 90, 2: 80, 3: 130 };
    // Sin fecha: los kWh por día, pasados a un año.
    const sinFecha = lecturasDeFacturas([{ dias: 30, kwh }], o);
    expect(sinFecha.diasCubiertos).toBe(0);
    expect(suma(sinFecha.lecturas)).toBeCloseTo((300 / 30) * 365, 0);
    // De enero: esos días gastan lo de la factura y el resto del año, menos que en enero.
    const enero = lecturasDeFacturas([{ desde: "2026-01-01", dias: 31, kwh }], o);
    expect(enero.diasCubiertos).toBe(31);
    const rep = repartoPorPeriodos(enero.lecturas.filter((x) => x.fecha.startsWith("2026-01")), festivos);
    for (const p of [1, 2, 3] as const) expect(rep.kwh[p]).toBeCloseTo(kwh[p], 1);
    expect(suma(enero.lecturas)).toBeLessThan((300 / 31) * 365 * 0.92);
    // Con otra de mayo, cada una conserva lo suyo; una de otro año cuenta en los mismos días de este.
    const dos = lecturasDeFacturas([{ desde: "2025-05-01", dias: 31, kwh: { 1: 30, 2: 30, 3: 40 } }, { desde: "2026-01-01", dias: 31, kwh }], o);
    expect(dos.diasCubiertos).toBe(62);
    expect(suma(dos.lecturas.filter((x) => x.fecha.startsWith("2026-01")))).toBeCloseTo(300, 0);
    expect(suma(dos.lecturas.filter((x) => x.fecha.startsWith("2026-05")))).toBeGreaterThan(90);
    expect(suma(dos.lecturas.filter((x) => x.fecha.startsWith("2026-05")))).toBeLessThan(110);
  });

  it("reparte en horas los totales mensuales sin cambiar la punta, el llano y el valle de cada mes", async () => {
    const { lecturasDeMeses } = await import("../src/index");
    const meses = [{ mes: "2026-02", kwh: { 1: 96.584, 2: 60.817, 3: 206.954 } }, { mes: "2026-03", kwh: { 1: 102.709, 2: 75.241, 3: 204.505 } }];
    const l = lecturasDeMeses(meses, "estandar", festivos);
    expect([l[0].fecha, l[l.length - 1].fecha]).toEqual(["2026-02-01", "2026-03-31"]);
    for (const m of meses) {
      const rep = repartoPorPeriodos(l.filter((x) => x.fecha.startsWith(m.mes)), festivos);
      for (const p of [1, 2, 3] as const) expect(rep.kwh[p]).toBeCloseTo(m.kwh[p], 2);
    }
  });

  it("descuenta la promoción solo si se pide y no cobra el bono social si va incluido", () => {
    const conPromo: Tarifa = { ...fija, info: { descuento_energia: { pct: 0.5, meses: 12 }, incluye_bono_social: true } };
    const lect = mesPlano("2026-10-01", 31);
    const sin = calcularFactura(lect, conPromo, { p1: 3.3, p2: 3.3 }, ctx);
    const con = calcularFactura(lect, conPromo, { p1: 3.3, p2: 3.3 }, { ...ctx, promociones: true });
    expect(sin.bonoSocial).toBe(0);
    expect(con.energia).toBeCloseTo(sin.energia / 2, 2);
  });
});

describe("análisis de consumo y facturas por ciclo", () => {
  it("resume el consumo y detecta el consumo base", async () => {
    const { analizarConsumo } = await import("../src/index");
    const lect = mesPlano("2026-10-01", 31, 0.5);
    const r = analizarConsumo(lect, festivos);
    expect(r.kwh).toBeCloseTo(372);
    expect(r.dias).toBe(31);
    expect(r.baseKw).toBeCloseTo(0.5);
    expect(r.porMes).toEqual([{ mes: "2026-10", kwh: 372, dias: 31 }]);
    expect(r.porDiaSemana.every((x) => Math.abs(x - 12) < 1e-9)).toBe(true);
  });
  it("divide las facturas por el día de corte", async () => {
    const { facturasPorCiclo } = await import("../src/index");
    const lect = mesPlano("2026-08-01", 61, 0.5); // 1 ago – 30 sep
    const fs = facturasPorCiclo(lect, fija, { p1: 3.3, p2: 3.3 }, ctx, 15);
    expect(fs.map((f) => f.ciclo.desde)).toEqual(["2026-07-15", "2026-08-15", "2026-09-15"]);
    expect(fs[1].completo).toBe(true);
    expect(fs[1].dias).toBe(31);
    expect(fs[0].completo).toBe(false);
    const total = fs.reduce((a, f) => a + f.kwh, 0);
    expect(total).toBeCloseTo(61 * 24 * 0.5);
  });
});

describe("zona fiscal y bono social", () => {
  it("Canarias no paga IVA hasta 10 kW y Ceuta y Melilla pagan IPSI del 1 %", () => {
    const lect = mesPlano("2026-10-01", 31);
    const can = calcularFactura(lect, fija, { p1: 4.6, p2: 4.6 }, { ...ctx, zona: "canarias" });
    expect(can.iva).toBe(0);
    const cym = calcularFactura(lect, fija, { p1: 4.6, p2: 4.6 }, { ...ctx, zona: "ceuta_melilla" });
    expect(cym.iva / cym.baseIva).toBeCloseTo(0.01, 4);
  });
  it("el bono social descuenta potencia y energía de la PVPC dentro del límite", () => {
    const pvpc: Tarifa = { ...fija, id: "pvpc", tipo: "pvpc", potencia: null, energia: null };
    const lect = mesPlano("2026-10-01", 31, 0.2); // 4,8 kWh/día: algo por encima del límite diario (1.587 / 365 = 4,35)
    const precios = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`2026-10-${String(i + 1).padStart(2, "0")}`, new Array(24).fill(0.15)]));
    const sin = calcularFactura(lect, pvpc, { p1: 3.3, p2: 3.3 }, { ...ctx, pvpc: precios });
    const con = calcularFactura(lect, pvpc, { p1: 3.3, p2: 3.3 }, { ...ctx, pvpc: precios, bonoSocial: { descuento: 0.425, limiteAnualKwh: 1587 } });
    const dentro = Math.min(1, 1587 / 365 / 4.8);
    expect(con.descuentoBonoSocial).toBeCloseTo(0.425 * (sin.potencia + sin.energia * dentro), 1);
    expect(con.total).toBeLessThan(sin.total);
    // A otras tarifas no se les aplica
    const f = calcularFactura(lect, fija, { p1: 3.3, p2: 3.3 }, { ...ctx, bonoSocial: { descuento: 0.425, limiteAnualKwh: 1587 } });
    expect(f.descuentoBonoSocial).toBe(0);
  });
});

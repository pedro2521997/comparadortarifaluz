import { describe, expect, it } from "vitest";
import { decodificar, leerConsumos, leerConMapeo, primerasLineas, numero, fechaISO, horaDecimal } from "../src/index";

// Ficheros de ejemplo sintéticos con la forma de cada fuente. Sustituir por ficheros reales
// anonimizados en cuanto se reúnan (Fase 0).
const CUPS = "ES0021000000000000AB0F";

function filas(dias: string[], fmt: (fecha: string, h: number, kwh: string) => string, horas = 24) {
  const out: string[] = [];
  for (const f of dias) for (let h = 1; h <= horas; h++) out.push(fmt(f, h, (0.1 + h / 100).toFixed(3).replace(".", ",")));
  return out;
}

describe("utilidades", () => {
  it("lee números con coma o punto decimal", () => {
    expect(numero("0,123")).toBeCloseTo(0.123);
    expect(numero("0.123")).toBeCloseTo(0.123);
    expect(numero("1.234,5")).toBeCloseTo(1234.5);
    expect(numero("1,234.5")).toBeCloseTo(1234.5);
  });
  it("lee fechas en varios formatos", () => {
    expect(fechaISO("2026/01/05")).toBe("2026-01-05");
    expect(fechaISO("05/01/2026")).toBe("2026-01-05");
    expect(fechaISO("2026-01-05 13:00")).toBe("2026-01-05");
    expect(fechaISO("hola")).toBeNull();
  });
  it("lee horas", () => {
    expect(horaDecimal("01:00")).toBe(1);
    expect(horaDecimal("24")).toBe(24);
    expect(horaDecimal("00:15")).toBe(0.25);
    expect(horaDecimal("2026/01/05 13:00")).toBe(13);
  });
});

describe("Datadis", () => {
  const texto = ["CUPS;Fecha;Hora;Consumo_kWh;Metodo_obtencion", ...filas(["2026/01/05", "2026/01/06"], (f, h, k) => `${CUPS};${f};${String(h).padStart(2, "0")}:00;${k};Real`)].join("\n");
  it("detecta columnas y convierte la hora 1–24 en 0–23", () => {
    const r = leerConsumos(texto);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas).toHaveLength(48);
    expect(r.lecturas[0]).toEqual({ fecha: "2026-01-05", hora: 0, kwh: 0.11 });
    expect(r.lecturas[23].hora).toBe(23);
    expect(r.cups).toBe(CUPS);
    expect(r.desde).toBe("2026-01-05");
    expect(r.hasta).toBe("2026-01-06");
  });
  it("maneja la hora 25 del cambio de octubre", () => {
    const t = ["CUPS;Fecha;Hora;Consumo_kWh;Metodo_obtencion", ...filas(["2026/10/25"], (f, h, k) => `${CUPS};${f};${h}:00;${k};Real`, 25)].join("\n");
    const r = leerConsumos(t);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas).toHaveLength(25);
    expect(r.lecturas.filter((l) => l.hora === 2)).toHaveLength(2);
    expect(r.lecturas[24].hora).toBe(23);
    expect(r.avisos.join(" ")).toMatch(/hora 25/);
  });
  it("maneja el día de 23 horas de marzo", () => {
    const t = ["CUPS;Fecha;Hora;Consumo_kWh", ...filas(["2026/03/29"], (f, h, k) => `${CUPS};${f};${h};${k}`, 23)].join("\n");
    const r = leerConsumos(t);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas.map((l) => l.hora)).not.toContain(2);
    expect(r.lecturas[22].hora).toBe(23);
  });
});

describe("e-distribución (AE_kWh, fecha dd/mm/aaaa)", () => {
  const texto = ["CUPS;Fecha;Hora;AE_kWh;REAL/ESTIMADO", ...filas(["05/01/2026"], (f, h, k) => `${CUPS};${f};${h};${k};R`)].join("\r\n");
  it("lee el fichero", () => {
    const r = leerConsumos(texto);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas).toHaveLength(24);
    expect(r.lecturas[5]).toEqual({ fecha: "2026-01-05", hora: 5, kwh: 0.16 });
  });
});

describe("i-DE con comillas y BOM", () => {
  const texto = "﻿" + ['"CUPS";"Fecha";"Hora";"Consumo_kWh";"Metodo_obtencion"', ...filas(["2026/02/02"], (f, h, k) => `"${CUPS}";"${f}";"${h}";"${k}";"R"`)].join("\n");
  it("lee el fichero", () => {
    const r = leerConsumos(texto);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.lecturas).toHaveLength(24);
  });
});

describe("fichero con comas, punto decimal, fecha y hora juntas, hora 0–23", () => {
  const lineas = ["date,consumption (kWh)"];
  for (let h = 0; h < 24; h++) lineas.push(`2026-01-05 ${String(h).padStart(2, "0")}:00,0.${String(h + 10)}`);
  it("lee el fichero", () => {
    const r = leerConsumos(lineas.join("\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas).toHaveLength(24);
    expect(r.lecturas[0]).toEqual({ fecha: "2026-01-05", hora: 0, kwh: 0.1 });
  });
});

describe("cuartohorario en Wh", () => {
  const lineas = ["Fecha;Hora;Energia_Wh"];
  for (let q = 1; q <= 96; q++) {
    const h = Math.floor(q / 4);
    const m = (q % 4) * 15;
    lineas.push(`05/01/2026;${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")};25`);
  }
  it("agrupa a horas y pasa a kWh", () => {
    const r = leerConsumos(lineas.join("\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas).toHaveLength(24);
    expect(r.lecturas.every((l) => Math.abs(l.kwh - 0.1) < 1e-9)).toBe(true);
  });
});

describe("ficheros abiertos y guardados con Excel o Numbers", () => {
  const datadis = ["CUPS;Fecha;Hora;Consumo_kWh;Metodo_obtencion", ...filas(["2026/01/05", "2026/01/20"], (f, h, k) => `${CUPS};${f};${String(h).padStart(2, "0")}:00;${k};Real`)];
  const horas = (t: string) => {
    const r = leerConsumos(t);
    expect(r.ok).toBe(true);
    return r.ok ? r : null;
  };
  const utf16 = (t: string, marca: boolean, le = true) => {
    const b = [...(marca ? "\ufeff" : "") + t].flatMap((c) => (le ? [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8] : [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255]));
    return new Uint8Array(b);
  };
  it("lee UTF-16 con y sin marca, UTF-8 y Windows-1252", () => {
    const t = datadis.join("\r\n");
    for (const b of [utf16(t, true), utf16(t, false), utf16(t, true, false), utf16(t, false, false), new TextEncoder().encode(t)]) {
      expect(horas(decodificar(b))?.lecturas).toHaveLength(48);
    }
    expect(decodificar(new Uint8Array([0x64, 0xed, 0x61]))).toBe("día");
  });
  it("explica qué hacer con un ZIP, un Excel o un PDF", () => {
    expect(() => decodificar(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow(/descomprímelo/);
    expect(() => decodificar(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toThrow(/PDF/);
  });
  it("entiende mm/dd/aa y horas AM/PM de un ordenador en inglés", () => {
    const ls = ["CUPS,Fecha,Hora,Consumo_kWh"];
    for (const d of ["1/5/26", "1/20/26"]) for (let h = 0; h < 24; h++) ls.push(`${CUPS},${d},${h % 12 || 12}:00:00 ${h < 12 ? "AM" : "PM"},0.2`);
    const r = horas(ls.join("\n"));
    expect(r?.lecturas).toHaveLength(48);
    expect([r?.desde, r?.hasta]).toEqual(["2026-01-05", "2026-01-20"]);
    expect(r?.lecturas[13]).toEqual({ fecha: "2026-01-05", hora: 13, kwh: 0.2 });
  });
  it("lee cada línea metida en una sola celda", () => {
    expect(horas(datadis.map((l) => `"${l}"`).join("\r"))?.lecturas).toHaveLength(48);
  });
  it("lee cabeceras en inglés y en catalán y las franjas «00:00 - 01:00»", () => {
    const f = (cab: string) => [cab, ...Array.from({ length: 24 }, (_, h) => `${CUPS};05/01/2026;${String(h).padStart(2, "0")}:00 - ${String(h + 1).padStart(2, "0")}:00;0,2`)].join("\n");
    for (const cab of ["cups;date;time;consumptionKWh", "CUPS;Data;Hora;AE_kWh"]) expect(horas(f(cab))?.lecturas.map((l) => l.hora)).toEqual(Array.from({ length: 24 }, (_, h) => h));
  });
  it("dice qué falla cuando no se lee nada", () => {
    const error = (t: string) => {
      const r = leerConsumos(t);
      return r.ok ? "" : r.error;
    };
    expect(error("Fecha;Consumo_kWh\n2026/01/05;4,2\n2026/01/06;5,1")).toMatch(/por días/);
    expect(error("Fecha;Hora;Consumo_kWh\nayer;1;4,2")).toMatch(/«ayer»/);
    expect(error("Fecha;Hora;Consumo_kWh\n2026/01/05;1;nada")).toMatch(/«nada»/);
  });
  it("tapa el CUPS en las líneas que se pueden mandar", () => {
    expect(primerasLineas(datadis.join("\n"))).not.toContain(CUPS.slice(6));
  });
});

describe("consumo mensual de Datadis", () => {
  const cab = "CUPS;Fecha;Valle;Llano;Punta;Energia_vertida_kWh;Energia_generada_kWh;Energia_autoconsumida_kWh;Consumo_Anual";
  it("reconoce los totales por mes y no los toma por horas", () => {
    const r = leerConsumos([cab, `${CUPS};2026/02;206,954;60,817;96,584;;;;;`, `${CUPS};2026/01;252,429;79,842;136,104;12,5;;;;`, `${CUPS};2026/03;;;;;;;;`].join("\n"));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/mensual/);
    expect(r.cabecera).toBeUndefined(); // no se piden columnas que no existen
    expect(r.mensual).toEqual([
      { mes: "2026-01", kwh: { 1: 136.104, 2: 79.842, 3: 252.429 }, vertida: 12.5 },
      { mes: "2026-02", kwh: { 1: 96.584, 2: 60.817, 3: 206.954 }, vertida: 0 },
    ]);
  });
  it("entiende los meses como los reescribe una hoja de cálculo", () => {
    for (const mes of ["01/2026", "ene-26", "2026-01"]) {
      const r = leerConsumos([cab, `${CUPS};${mes};252,429;79,842;136,104;;;;`].join("\n"));
      expect(!r.ok && r.mensual?.[0].mes).toBe("2026-01");
    }
  });
});

describe("formato desconocido", () => {
  const texto = ["col1;col2;col3", "05/01/2026;1;0,2", "05/01/2026;2;0,3"].join("\n");
  it("pide el mapeo manual en lugar de fallar en silencio", () => {
    const r = leerConsumos(texto);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cabecera).toEqual(["col1", "col2", "col3"]);
    expect(r.muestra?.length).toBe(2);
  });
  it("lee con el mapeo que indica el usuario", () => {
    const r = leerConMapeo(texto, { separador: ";", filaCabecera: 0, colFecha: 0, colHora: 1, colKwh: 2, colCups: -1, unidad: "kWh" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.lecturas.map((l) => l.kwh)).toEqual([0.2, 0.3]);
  });
});

describe("autoconsumo", () => {
  it("lee la energía vertida (AS_kWh) de Datadis sin confundirla con el consumo", () => {
    const cab = "CUPS;Fecha;Hora;AE_kWh;AS_kWh;AE_AUTOCONS_kWh;REAL/ESTIMADO";
    const ls = [];
    for (let h = 1; h <= 24; h++) ls.push(`${CUPS};2026/06/01;${h};0,300;${h >= 12 && h <= 15 ? "1,000" : "0,000"};0,100;R`);
    const r = leerConsumos([cab, ...ls].join("\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lecturas.reduce((a, x) => a + x.kwh, 0)).toBeCloseTo(7.2, 6);
    expect(r.excedentes?.length).toBe(4);
    expect(r.excedentes?.[0]).toEqual({ fecha: "2026-06-01", hora: 11, kwh: 1 });
  });
  it("sin vertidos no devuelve excedentes", () => {
    const cab = "CUPS;Fecha;Hora;AE_kWh;AS_kWh";
    const ls = [];
    for (let h = 1; h <= 24; h++) ls.push(`${CUPS};2026/06/01;${h};0,300;0,000`);
    const r = leerConsumos([cab, ...ls].join("\n"));
    expect(r.ok && r.excedentes).toBeFalsy();
  });
});

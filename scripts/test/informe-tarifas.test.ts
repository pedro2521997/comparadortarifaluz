// Informe mensual de tarifas y datos abiertos (apps/web/src/lib/informe-calculo.ts, data/catalogos/).
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { aCsv, calcular, compararFotos, mediana, resumir, usoDe, type DatosPrecio, type Foto } from "../../apps/web/src/lib/informe-calculo";
import { sumarDias } from "../../apps/web/src/lib/formato";
import { contratable } from "../../apps/web/src/lib/uso";
import { fotoDe } from "../archivar-catalogo.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { MAX_BAJAS } from "../controlar-catalogo.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { haCaducado } from "../lib/cnmc.mjs";

const D = new URL("../../data/", import.meta.url);
const leer = (r: string) => JSON.parse(readFileSync(new URL(r, D), "utf8"));
const E = { id: "medio", nombre: "Hogar medio", anual: 3000, p1: 4.6, p2: 4.6 };
const FECHA = "2026-12-23";
const desde = sumarDias(FECHA, -364);
const datos: DatosPrecio = {
  dias: readdirSync(new URL("precios/", D)).map((f) => f.slice(0, 10)).filter((f) => f >= desde && f <= FECHA).map((f) => leer(`precios/${f}.json`)),
  regulados: leer("regulados.json"),
  festivos: new Set(leer("festivos.json").fechas),
  ajustes: Object.fromEntries(Object.entries(leer("mercado-ajustes.json").meses).map(([m, v]: any) => [m, v.ajuste_eur_kwh])),
};

const pvpc = { id: "pvpc", comercializadora: "Comercializadora de referencia", nombre: "PVPC", tipo: "pvpc", potencia: null, energia: null, cuota_fija_mes: 0, permanencia_meses: 0, servicios_obligatorios: [], url_fuente: "", fecha_comprobacion: FECHA, comision: false, url_contratar: "" };
const oferta = (id: string, precio: number, extra: any = {}) => ({ ...pvpc, id, nombre: id, tipo: "fijo", potencia: { p1: 0.09, p2: 0.09 }, energia: { p1: precio, p2: precio, p3: precio }, ...extra });
const foto = (...ts: any[]): Foto => ({ fecha: FECHA, tarifas: [pvpc, ...ts] });

describe("a quién va dirigida cada oferta", () => {
  it("separa negocios, requisitos, solar y coche eléctrico de las de cualquier hogar", () => {
    const u = (nombre: string, limitaciones = "Válida para cualquier consumidor") => usoDe(oferta(nombre, 0.1, { info: { limitaciones } }) as any);
    expect(u("Plan Fijo", "Oferta válida solo para comercios o negocios")).toBe("negocio");
    expect(u("Sin Horarios", "Válida sólo para consumidores no domésticos")).toBe("negocio");
    expect(u("Tarifa Honesta Premium Plus", "Válida para nuevos clientes que cumplen ciertos requisitos (ver detalle de la oferta)")).toBe("requisitos");
    expect(u("OCTOPUS SOLAR")).toBe("solar");
    expect(u("OCTOPUS GO (Vehículo eléctrico)")).toBe("coche");
    expect(u("Tarifa", "Válida sólo para consumidores domésticos")).toBe("hogar");
    expect(u("Tarifa", "Válida para consumidores domésticos y pequeños negocios")).toBe("hogar");
  });
});

describe("ofertas con límites de zona o de potencia", () => {
  const con = (info: object) => oferta("t", 0.1, { info }) as any;
  it("las que solo se venden en Canarias solo salen a quien vive allí", () => {
    expect(contratable(con({ solo_en: ["canarias"] }), E)).toBe(false);
    expect(contratable(con({ solo_en: ["canarias"] }), { ...E, zona: "peninsula" })).toBe(false);
    expect(contratable(con({ solo_en: ["canarias"] }), { ...E, zona: "canarias" })).toBe(true);
  });
  it("las de más de 10 kW no salen a un hogar de 4,6 kW", () => {
    expect(contratable(con({ potencia_min_kw: 10 }), E)).toBe(false);
    expect(contratable(con({ potencia_min_kw: 10 }), { ...E, p1: 12, p2: 12 })).toBe(true);
  });
});

describe("resumen del mes", () => {
  it("no cuenta las ofertas que un hogar normal no puede contratar", () => {
    const f = foto(
      oferta("abierta", 0.2),
      oferta("requisitos", 0.05, { info: { limitaciones: "que cumplen ciertos requisitos" } }),
      oferta("mucho consumo", 0.05, { info: { consumo_min_kwh: 5000 } }),
      oferta("poco consumo", 0.05, { info: { consumo_max_kwh: 2000 } }),
      oferta("servicio sin precio", 0.05, { info: { servicio_sin_precio: true } }),
      oferta("sin comprobar", 0.05, { fecha_comprobacion: "2026-01-01" }),
    );
    const r = resumir(calcular(f, E, datos), E);
    expect(r.ofertas).toBe(1);
    expect(r.masBarata.tarifa.id).toBe("abierta");
    expect(r.ganan).toHaveLength(0);
  });
  it("falla si faltan días de precios en lugar de dar una cifra incompleta", () => {
    expect(() => calcular(foto(oferta("a", 0.1)), E, { ...datos, dias: datos.dias.slice(1) })).toThrow(/364 días/);
  });
  it("mediana", () => {
    expect(mediana([3, 1, 2])).toBe(2);
    expect(mediana([4, 1, 2, 3])).toBe(2.5);
  });
});

describe("cambios entre dos meses", () => {
  const antes = foto(oferta("sube", 0.1), oferta("baja", 0.2), oferta("igual", 0.15), oferta("retirada", 0.1), oferta("otra", 0.1, { nombre: "Nombre viejo" }));
  const ahora = foto(oferta("sube", 0.13), oferta("baja", 0.17), oferta("igual", 0.15), oferta("nueva", 0.1), oferta("otra", 0.2, { nombre: "Nombre nuevo" }));
  const c = compararFotos(antes, ahora, E, datos);
  it("solo compara la misma oferta en las dos fotos", () => {
    expect(c.todos.map((x) => x.fila.tarifa.id).sort()).toEqual(["baja", "igual", "sube"]);
    expect(c.suben.map((x) => x.fila.tarifa.id)).toEqual(["sube"]);
    expect(c.bajan.map((x) => x.fila.tarifa.id)).toEqual(["baja"]);
    expect(c.iguales.map((x) => x.fila.tarifa.id)).toEqual(["igual"]);
  });
  it("sin cambios de precio, la diferencia es cero aunque hayan pasado meses", () => {
    expect(c.iguales[0].pct).toBe(0);
  });
});

describe("descargas", () => {
  it("el CSV usa ; y coma decimal, protege comillas y no deja fórmulas", () => {
    expect(aCsv([{ a: 1.5, b: 'x;"y"', c: null, d: "=1+1" }])).toBe('\uFEFFa;b;c;d\r\n1,5;"x;""y""";;\'=1+1\r\n');
  });
});

describe("fotos guardadas", () => {
  it("una tarifa a mano solo entra si su precio se comprobó ese mes", () => {
    const mano = (id: string, fecha_comprobacion: string) => oferta(id, 0.1, { fecha_comprobacion });
    const f = fotoDe({ actualizado: "2026-11-15", tarifas: [{ ...pvpc, fecha_comprobacion: "2026-10-21" }] }, { tarifas: [mano("vieja", "2026-10-21"), mano("al-dia", "2026-11-03")] });
    expect(f.tarifas.map((t: any) => t.id)).toEqual(["pvpc", "al-dia"]);
  });
  it("no entran las ofertas de la CNMC que ya han caducado", () => {
    const cnmc = (id: string, hasta: string) => oferta(id, 0.1, { origen: "cnmc", info: { validez: `Oferta válida desde 01-dic-2026 hasta ${hasta}` } });
    const f = fotoDe({ actualizado: "2027-01-02", tarifas: [pvpc, cnmc("caducada", "31-dic-2026"), cnmc("vigente", "31-ene-2027")] }, { tarifas: [] });
    expect(f.tarifas.map((t: any) => t.id)).toEqual(["pvpc", "vigente"]);
  });
  it("cada foto está en el fichero de su mes, con PVPC y sin identificadores repetidos", () => {
    const ficheros = readdirSync(new URL("catalogos/", D));
    expect(ficheros.length).toBeGreaterThanOrEqual(2);
    for (const f of ficheros) {
      const c = leer(`catalogos/${f}`);
      expect(c.fecha.slice(0, 7)).toBe(f.slice(0, 7));
      expect(c.tarifas.filter((t: any) => t.tipo === "pvpc")).toHaveLength(1);
      expect(new Set(c.tarifas.map((t: any) => t.id)).size).toBe(c.tarifas.length);
      for (const t of c.tarifas) if (t.tipo !== "pvpc") expect(t.fecha_comprobacion.slice(0, 7), t.id).toBe(f.slice(0, 7));
    }
  });
  it("hay foto del catálogo publicado (si falla: node scripts/archivar-catalogo.mjs)", () => {
    const { actualizado, tarifas } = leer("tarifas.json");
    // Con muchas ofertas caducadas sin renovar, la foto espera (scripts/importar-cnmc.mjs).
    if (tarifas.filter((t: any) => haCaducado(t, actualizado)).length > MAX_BAJAS * tarifas.length) return;
    expect(existsSync(new URL(`catalogos/${actualizado.slice(0, 7)}.json`, D))).toBe(true);
  });
});

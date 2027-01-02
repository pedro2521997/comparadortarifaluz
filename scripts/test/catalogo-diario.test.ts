import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { conservarCaducadas, distinguirNombres, validaHasta } from "../lib/cnmc.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { controlar, resumenMd } from "../controlar-catalogo.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { redirecciones } from "../redirecciones-fichas.mjs";

const t = (n: number, energia = 0.12, extra = {}) => ({
  id: `cnmc-${n}`, origen: "cnmc", comercializadora: "ACME", nombre: `Tarifa ${n}`,
  energia: { p1: energia, p2: energia, p3: energia }, potencia: { p1: 0.09, p2: 0.02 }, cuota_fija_mes: 0, servicio_mes: 0, ...extra,
});
const cat = (tarifas: unknown[]) => ({ tarifas });
const base = Array.from({ length: 40 }, (_, i) => t(i));

describe("controles del catálogo diario", () => {
  it("un día normal se publica: alguna alta, alguna baja y subidas pequeñas", () => {
    const r = controlar(cat(base), cat([t(0, 0.13), ...base.slice(1, 38), t(99)]));
    expect(r.motivos).toEqual([]);
    expect([r.altas.length, r.bajas.length, r.cambios.length]).toEqual([1, 2, 1]);
    expect(resumenMd(r)).toContain("0.12 / 0.12 / 0.12 → 0.13 / 0.13 / 0.13");
  });
  it("no se publica si desaparecen muchas, como el 1/11/2026", () => {
    expect(controlar(cat(base), cat(base.slice(0, 25))).motivos[0]).toMatch(/Desaparecen 15 de 40/);
  });
  it("no se publica si un precio se dispara o se desploma", () => {
    expect(controlar(cat(base), cat([t(0, 0.2), ...base.slice(1)])).motivos).toHaveLength(1);
    expect(controlar(cat(base), cat([t(0, 0.05), ...base.slice(1)])).motivos).toHaveLength(1);
  });
  it("un porcentaje alto sobre una potencia casi nula no cuenta", () => {
    const con = (p2: number) => t(0, 0.12, { potencia: { p1: 0.002, p2 } });
    expect(controlar(cat([con(0.002), ...base.slice(1)]), cat([con(0.004), ...base.slice(1)])).motivos).toEqual([]);
  });
  it("avisa, sin parar la publicación, si una compañía entera se va o si vuelve una que leemos en su web", () => {
    const de = (n: number, comercializadora: string) => t(n, 0.12, { comercializadora });
    const antes = cat([...base, de(100, "ENI PLENITUDE IBERIA, S.L."), de(101, "OTRA, S.L.")]);
    const r = controlar(antes, cat([...base, de(102, "NEXUS ENERGIA SA")]), [], [de(1, "ENI PLENITUDE IBERIA, S.L."), de(2, "Nexus Energía")]);
    expect(r.motivos).toEqual([]);
    expect(r.avisos).toHaveLength(2);
    expect(r.avisos[0]).toMatch(/^OTRA, S\.L\. ya no tiene/);
    expect(r.avisos[1]).toMatch(/NEXUS ENERGIA SA/);
    expect(resumenMd(r)).toContain("**Avisos (2)**");
  });
  it("no se publica si la CNMC no contesta o devuelve un catálogo vacío", () => {
    expect(controlar(cat(base), cat(base), [{ problemas: ["La CNMC no responde: oferta"] }]).motivos).toHaveLength(1);
    expect(controlar(cat(base), cat([])).motivos.length).toBeGreaterThan(0);
  });
});

describe("ofertas caducadas, como el 1/1/2027", () => {
  const con = (n: number, hasta: string, extra = {}) => t(n, 0.12, { info: { validez: `Oferta válida desde 01-sept-2026 hasta ${hasta}` }, ...extra });
  const cad = Array.from({ length: 15 }, (_, i) => con(100 + i, "31-dic-2026"));
  const ids = (l: any[]) => l.map((x) => x.id);
  it("entiende la fecha de la CNMC", () => {
    expect([validaHasta(con(1, "31-dic-2026")), validaHasta(con(1, "30-sept-2026")), validaHasta(t(1))]).toEqual(["2026-12-31", "2026-09-30", null]);
  });
  it("se guardan 15 días; no las vigentes que desaparecen ni las que ya se han renovado", () => {
    expect(conservarCaducadas([...base, ...cad], base, "2027-01-15")).toHaveLength(15);
    expect(conservarCaducadas([...base, ...cad], base, "2027-01-16")).toHaveLength(0);
    expect(conservarCaducadas([con(1, "31-ene-2027"), t(2)], [], "2027-01-02")).toEqual([]);
    expect(ids(conservarCaducadas(cad.slice(0, 2), [t(500, 0.12, { nombre: "TARIFA 100" })], "2027-01-02"))).toEqual(["cnmc-101"]);
  });
  it("no paran el catálogo, pero sí que falten ofertas vigentes o que casi todas estén caducadas", () => {
    const dia = (tarifas: unknown[]) => ({ actualizado: "2027-01-02", tarifas });
    expect(controlar(cat([...base, ...cad]), dia([...base, ...cad])).motivos).toEqual([]);
    expect(controlar(cat([...base, ...cad]), dia(base)).motivos).toEqual([]);
    expect(controlar(cat([...base, ...cad]), dia([...base.slice(0, 25), ...cad])).motivos[0]).toMatch(/Desaparecen 15 de 55/);
    expect(controlar(cat(cad), dia([...base.slice(0, 10), ...cad])).motivos[0]).toMatch(/Solo hay 10/);
  });
  it("una oferta renovada con otro número no es una compañía nueva", () => {
    const r = controlar(cat([...base, cad[0]]), { actualizado: "2027-01-02", tarifas: [...base, { ...t(900), nombre: cad[0]!.nombre }] }, [], [t(1)]);
    expect(r.avisos).toEqual([]);
  });
});

describe("redirecciones de las fichas retiradas", () => {
  const reglas = "/viejo/ /nuevo/ 301\n/tarifas/acme-vuelve/ /tarifas/ 301\n/tarifas/acme-a-mano/ /guias/ 301\n";
  const hay = { tarifas: ["acme-luz-hogar-uno", "acme-vuelve"], comercializadoras: ["acme", "acme-luz"] };
  const r = redirecciones(reglas, hay, {
    tarifas: ["acme-luz-hogar-uno", "acme-luz-hogar-dos", "acme-a-mano", "otra-fija"],
    comercializadoras: ["acme", "otra"],
  });
  it("manda cada ficha a su compañía o al listado", () => {
    expect(r).toContain("/tarifas/acme-luz-hogar-dos/ /comercializadoras/acme-luz/ 301");
    expect(r).toContain("/tarifas/otra-fija/ /tarifas/ 301");
    expect(r).toContain("/comercializadoras/otra/ /comercializadoras/ 301");
  });
  it("respeta lo puesto a mano y quita la regla de lo que ha vuelto", () => {
    expect(r).toContain("/viejo/ /nuevo/ 301");
    expect(r.match(/\/tarifas\/acme-a-mano\//g)).toHaveLength(1);
    expect(r).not.toContain("acme-vuelve");
    expect(r).not.toContain("/tarifas/acme-luz-hogar-uno/");
  });
});

describe("ofertas que se llaman igual", () => {
  const t = (id: number, nombre: string, extra: any = {}) => ({ comercializadora: "ADX RENOVABLES, S.L.", nombre, tipo: "fijo", ...extra, info: { cnmc_id: id, consumo_min_kwh: null, consumo_max_kwh: 999999, ...extra.info } });
  const nombres = (...ts: any[]) => distinguirNombres(ts).map((x: any) => x.nombre);
  it("distingue por el tipo de precio las que solo cambian en una mayúscula", () => {
    expect(nombres(t(7001, "Luz fija 24h", { tipo: "periodos" }), t(6779, "Luz Fija 24h"), t(1, "Otra"))).toEqual(["Luz fija 24h (3 periodos)", "Luz Fija 24h (precio único)", "Otra"]);
  });
  it("por el tramo de consumo si lo tienen y, si no hay otra cosa, por el número", () => {
    expect(nombres(t(1, "Fácil", { info: { consumo_max_kwh: 5000 } }), t(2, "Fácil", { info: { consumo_min_kwh: 5000 } }))).toEqual(["Fácil (hasta 5.000 kWh/año)", "Fácil (desde 5.000 kWh/año)"]);
    expect(nombres(t(1, "Fácil"), t(2, "Fácil"))).toEqual(["Fácil (oferta 1)", "Fácil (oferta 2)"]);
  });
  it("«Plan» y «Plan +» son dos nombres distintos", () => {
    expect(nombres(t(1, "Plan"), t(2, "Plan +"))).toEqual(["Plan", "Plan +"]);
  });
});

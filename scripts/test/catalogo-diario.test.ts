import { describe, expect, it } from "vitest";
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

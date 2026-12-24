// Lectura automática de los precios regulados de 2027 en el BOE, con trozos de los textos reales de 2026.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { vigenteEn, type Regulados } from "../../packages/tarifa/src/regulados";
// @ts-expect-error script sin tipos
import { aplicar, comprobar, leerBono, leerCargos, leerPeajes, normasDe } from "../regulados-boe.mjs";

const json = (f: string) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url), "utf8"));
const P6 = [1, 2, 3, 4, 5, 6].map((n) => `<td>Periodo ${n}</td>`).join("");
const PEAJES = `<table><tr><td>Término de potencia del peaje de transporte (€/kW año)</td>${P6}</tr><tr><td>2.0 TD</td><td>3,233054</td><td>0,003283</td></tr></table>
<table><tr><td>Término de potencia del peaje de transporte y distribución (€/kW año)</td>${P6}</tr><tr><td>2.0 TD</td><td>23,324952</td><td>0,443770</td></tr><tr><td>3.0 TD</td><td>14,935084</td></tr></table>
<table><tr><td>Término de energía del peaje de transporte y distribución (€/kWh)</td>${P6}</tr><tr><td>2.0 TD</td><td>0,033261</td><td>0,016409</td><td>0,000077</td></tr></table>`;
const CARGOS = `<p>Término de potencia de los cargos (euros/kW año)</p>${P6}<td>1</td><td>4,379461</td><td>0,281653</td><td>2</td><td>5,441843</td>
<p>Término de energía de los cargos (euros/kWh)</p>${P6}<td>1</td><td>0,064292</td><td>0,012858</td><td>0,003215</td><td>2</td>`;

describe("precios regulados del BOE", () => {
  it("reconoce las tres normas por su título y descarta las parecidas", () => {
    expect(normasDe("Resolución de 18 de diciembre de 2026, de la CNMC, por la que se establecen los valores de los peajes de acceso a las redes de transporte y distribución de electricidad de aplicación a partir del 1 de enero de 2027.")).toEqual(["peajes"]);
    expect(normasDe("Orden TED/1/2026, por la que se establecen los precios de los cargos del sistema eléctrico para el ejercicio 2027 y por la que se aprueba el reparto de las cantidades a financiar relativas al bono social")).toEqual(["cargos", "bono"]);
    expect(normasDe("Resolución por la que se establecen los peajes de acceso a las redes de transporte, redes locales y regasificación para el año de gas 2027")).toEqual([]);
    expect(normasDe("Resolución por la que se establecen los valores de los peajes de acceso a las redes de transporte y distribución de electricidad de 2026")).toEqual([]);
  });
  it("lee los valores de los hogares, no los de otras tarifas", () => {
    expect(leerPeajes(PEAJES)).toEqual({ potencia: { p1: 23.324952, p2: 0.44377 }, energia: { p1: 0.033261, p2: 0.016409, p3: 0.000077 } });
    expect(leerCargos(CARGOS)).toEqual({ potencia: { p1: 4.379461, p2: 0.281653 }, energia: { p1: 0.064292, p2: 0.012858, p3: 0.003215 } });
    expect(leerBono("el valor de la actividad de comercialización será de 6,979247 €/CUPS")).toBe(6.979247);
    expect(() => leerPeajes("<p>otra cosa</p>")).toThrow();
  });
  it("rechaza cifras lejos de las propuestas", () => {
    expect(() => comprobar({ p1: 2.3 }, { p1: 23 }, "x")).toThrow();
    expect(() => comprobar(4.6, 4.5, "x")).not.toThrow();
  });
  it("al aprobarse, los precios de 2027 rigen desde el 1 de enero y los de 2026 no cambian", () => {
    const cambios = { ...json("cambios-2027.json"), aprobado: { peajes: "BOE-A-1", cargos: "BOE-A-2", bono: "BOE-A-3" } };
    const r = json("regulados.json") as Regulados, antes = json("regulados.json") as Regulados;
    aplicar(cambios, r);
    aplicar(cambios, r); // repetirlo no duplica nada
    for (const k of ["pvpc_potencia_eur_kw_dia", "peajes_cargos_energia_eur_kwh", "bono_social_eur_dia"] as const) {
      const [lista, vieja] = [r[k]!, antes[k]!];
      expect(lista.filter((v) => v.vigente_desde === "2027-01-01")).toHaveLength(1);
      const [a, b] = [vigenteEn(lista as never[], "2026-12-31"), vigenteEn(vieja as never[], "2026-12-31")] as { valor: Record<string, number>; exacto: boolean }[];
      expect([a!.valor.valor, a!.valor.p1, a!.exacto]).toEqual([b!.valor.valor, b!.valor.p1, true]);
      expect(vigenteEn(lista as never[], "2027-01-01").exacto).toBe(true);
    }
    const e = vigenteEn(r.peajes_cargos_energia_eur_kwh!, "2027-02-01").valor;
    expect(e.p1).toBeCloseTo(cambios.energia_eur_kwh["2027"].peaje.p1 + cambios.energia_eur_kwh["2027"].cargo.p1, 6);
  });
  it("con solo una de las dos normas de peajes y cargos no toca el precio", () => {
    const r = json("regulados.json");
    aplicar({ ...json("cambios-2027.json"), aprobado: { peajes: "BOE-A-1", cargos: null, bono: null } }, r);
    expect(r).toEqual(json("regulados.json"));
  });
});

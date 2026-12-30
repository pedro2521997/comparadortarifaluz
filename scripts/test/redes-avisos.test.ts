// Avisos del canal que solo salen cuando hay algo que contar (scripts/redes-avisos.mjs).
import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { diferenciaAnual, publicacionAviso, publicacionDia, publicacionMes, publicacionTarifas } from "../redes-avisos.mjs";

const plano = (v: number) => Array.from({ length: 24 }, () => v);
/** Precios de mentira: 0,20 todos los días salvo los que se indiquen. */
const leer = (raros: Record<string, number> = {}) => (f: string) => plano(raros[f] ?? 0.2);
const oferta = (id: string, anual: number, e = 0.12) => ({ n: id, m: "Marca", url: `/tarifas/${id}/`, anual, e: [e, e, e], p: [0.09, 0.09], c: 0 });
const canal = (ofertas: any[], mes: any = null) => ({ referencia: { anual: 3000, potencia: 4.6 }, impuestos: 1.15, kwh: { p1: 900, p2: 800, p3: 1300 }, ofertas, mes });
const LISTA = [oferta("a", 600), oferta("b", 610), oferta("c", 620), oferta("d", 630)];
const base = () => publicacionTarifas("2027-01-11", canal(LISTA)).recordar;
const MARTES = "2027-01-12", VIERNES = "2027-01-15";

describe("día excepcional", () => {
  it("avisa del más barato y del más caro del mes, y calla en un día normal", () => {
    expect(publicacionDia("2027-02-10", null, leer({ "2027-02-11": 0.1 })).texto).toContain("más barata del último mes");
    expect(publicacionDia("2027-02-10", null, leer({ "2027-02-11": 0.1 })).texto).toContain("un 50 % menos");
    expect(publicacionDia("2027-02-10", null, leer({ "2027-02-11": 0.3 })).texto).toContain("más cara del último mes");
    expect(publicacionDia("2027-02-10", null, leer())).toBeNull();
    expect(publicacionDia("2027-02-10", null, leer({ "2027-02-11": 0.19 }))).toBeNull();
  });
  it("recomienda horas en las que se está despierto", () => {
    const noche = Array.from({ length: 24 }, (_, h) => (h < 6 ? 0.1 : h >= 14 && h < 17 ? 0.25 : 0.4));
    const { texto } = publicacionDia("2027-02-10", null, (f: string) => (f === "2027-02-11" ? noche : plano(0.2)));
    expect(texto).toContain("mejor de 14:00 a 17:00");
  });
  it("no insiste varios días seguidos ni publica sin el precio de mañana", () => {
    const l = leer({ "2027-02-11": 0.3 });
    expect(publicacionDia("2027-02-10", "2027-02-08", l)).toBeNull();
    expect(publicacionDia("2027-02-10", "2027-02-06", l)).not.toBeNull();
    expect(publicacionDia("2027-02-10", null, (f: string) => (f === "2027-02-11" ? null : plano(0.2)))).toBeNull();
  });
});

describe("resumen del mes", () => {
  const c = canal(LISTA, { mes: "2026-12", kwh: 280, pvpc: 62.4, mejor: { n: "Fija", m: "Marca", url: "/tarifas/fija/", total: 51.2 } });
  it("compara la regulada con la fija más barata y el mes con el anterior", () => {
    const { texto, clave } = publicacionMes("2027-01-01", c, null, (f: string) => plano(f === "2026-12-20" ? 0.1 : f < "2026-12" ? 0.25 : 0.2));
    expect(clave).toBe("mes");
    expect(texto).toContain("en diciembre");
    expect(texto).toContain("ha ganado la tarifa fija, por 11,20 €");
    expect(texto).toMatch(/un 21 % menos que en noviembre/);
    expect(texto).toContain("más barato: domingo 20 de diciembre");
  });
  it("sale una vez, los primeros días y solo con los datos de ese mes", () => {
    expect(publicacionMes("2027-01-02", c, "2027-01-01", leer())).toBeNull();
    expect(publicacionMes("2027-01-04", c, null, leer())).toBeNull();
    expect(publicacionMes("2027-02-01", c, "2027-01-01", leer())).toBeNull();
  });
});

describe("cambios en las tarifas", () => {
  it("la primera vez solo toma nota", () => {
    const r = publicacionTarifas(MARTES, canal(LISTA));
    expect(r.publicacion).toBeNull();
    expect(r.recordar.lider).toBe("/tarifas/a/");
  });
  it("pasa los precios a euros al año con impuestos", () => {
    expect(diferenciaAnual([0.1, 0.1, 0.1, 0.09, 0.09, 0], [0.11, 0.11, 0.11, 0.09, 0.09, 1], canal(LISTA))).toBeCloseTo((30 + 12) * 1.15, 6);
  });
  it("anuncia la nueva más barata si es por un precio, no si se mueve sola", () => {
    const baja = publicacionTarifas(MARTES, canal([oferta("c", 550, 0.1), ...LISTA.slice(0, 2)]), base());
    expect(baja.publicacion.texto).toContain("nueva tarifa fija más barata");
    expect(baja.alPublicar.lider).toBe("/tarifas/c/");
    const sola = publicacionTarifas(MARTES, canal([LISTA[1], LISTA[0], LISTA[2], LISTA[3]]), base());
    expect(sola.publicacion).toBeNull();
    expect(sola.recordar.lider).toBe("/tarifas/b/");
  });
  it("enseña subidas y bajadas, y calla con un cambio pequeño o una sola subida", () => {
    const r = publicacionTarifas(MARTES, canal([LISTA[0], oferta("b", 541, 0.1), LISTA[2], oferta("d", 700, 0.14)]), base());
    expect(r.publicacion.texto).toMatch(/Bajan[\s\S]*Marca · b<\/a>: 69 € menos[\s\S]*Suben[\s\S]*Marca · d<\/a>: 69 € más/);
    expect(r.publicacion.texto.length).toBeLessThan(4096);
    expect(publicacionTarifas(MARTES, canal([LISTA[0], oferta("b", 609, 0.1195), LISTA[2], LISTA[3]]), base()).publicacion).toBeNull();
    expect(publicacionTarifas(MARTES, canal([...LISTA.slice(0, 3), oferta("d", 700, 0.14)]), base()).publicacion).toBeNull();
  });
  it("los viernes espera, y lo que no se publica no se olvida", () => {
    const c = canal([oferta("c", 550, 0.1), ...LISTA.slice(0, 2)]);
    const viernes = publicacionTarifas(VIERNES, c, base());
    expect(viernes.publicacion).toBeNull();
    expect(publicacionTarifas("2027-01-16", c, viernes.recordar).publicacion.texto).toContain("nueva tarifa fija más barata");
  });
  it("si falta media lista, calla y no apunta nada", () => {
    expect(publicacionTarifas(MARTES, canal([LISTA[3]]), base())).toEqual({ publicacion: null, recordar: null });
  });
});

describe("como mucho un aviso al día", () => {
  const pedir = async () => canal([oferta("c", 550, 0.1), ...LISTA.slice(0, 2)]);
  it("el de mañana va primero; con uno publicado, ninguno más", async () => {
    const l = leer({ "2027-01-13": 0.3 });
    expect((await publicacionAviso(MARTES, 20, { tarifas: base() }, pedir, l)).clave).toBe("aviso-dia");
    expect((await publicacionAviso(MARTES, 18, { tarifas: base() }, pedir, l)).clave).toBe("tarifas");
    expect(await publicacionAviso(MARTES, 20, { tarifas: { ...base(), telegramLuz: MARTES } }, pedir, l)).toBeNull();
    expect(await publicacionAviso(MARTES, 20, { compartir: { telegramLuz: MARTES } }, pedir, l)).toBeNull();
  });
  it("si la web no responde, no pasa nada", async () => {
    expect(await publicacionAviso(MARTES, 18, {}, async () => null, leer())).toBeNull();
  });
});

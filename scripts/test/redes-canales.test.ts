import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { publicacionLuzHoy, publicacionConsejo, publicacionCoche, diaSemana, precios } from "../redes-canales.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { imagenLuz } from "../redes.mjs";
import { readdirSync } from "node:fs";

const ultimo = readdirSync(new URL("../../data/precios/", import.meta.url)).filter((f) => f.endsWith(".json")).sort().at(-1)!.slice(0, 10);

describe("publicaciones de los canales", () => {
  it("la luz de hoy: solo al canal de la luz, con imagen y franjas", () => {
    const c = publicacionLuzHoy(ultimo, imagenLuz);
    expect(c.redes).toEqual(["telegramLuz"]);
    expect(c.svg).toContain("Precio de la luz hoy");
    expect(c.texto).toMatch(/Lo más barato: de \d\d:00 a \d\d:00/);
    expect(c.texto.length).toBeLessThan(1000); // pie de foto de Telegram: 1024
  });

  it("miércoles: una guía del repositorio, sin pedir nada a la red", async () => {
    let f = ultimo;
    while (diaSemana(f) !== 3) f = new Date(Date.parse(`${f}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
    const c = await publicacionConsejo(f);
    expect(c.html).toBe(true);
    expect(c.texto).toMatch(/^📚 <b>.+<\/b>/);
    expect(c.botones[0][0].url).toMatch(/\/guias\/[a-z0-9-]+\/$/);
  });

  it("domingo: resumen de la semana si hay dos semanas de precios", async () => {
    let f = ultimo;
    while (diaSemana(f) !== 0) f = new Date(Date.parse(`${f}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
    expect(precios(f)).toBeTruthy();
    const c = await publicacionConsejo(f);
    expect(c.texto).toMatch(/La luz esta semana|📚/);
  });
});

describe("canal de powerpricenow", () => {
  it("tiene contenido propio los siete días, sin depender de la red", () => {
    for (let i = 0; i < 7; i++) {
      const f = new Date(Date.parse("2026-12-14T12:00:00Z") + i * 864e5).toISOString().slice(0, 10);
      const c = publicacionCoche(f);
      expect(c.redes).toEqual(["telegram"]);
      expect(c.texto.length).toBeGreaterThan(80);
      expect(c.texto).not.toMatch(/NaN|undefined|null/);
    }
  });
});

import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { publicacionLuzHoy, publicacionConsejo, publicacionPromo, diaSemana, precios } from "../redes-canales.mjs";
// @ts-expect-error módulo .mjs sin tipos
import { conUtm, imagenLuz } from "../redes.mjs";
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

  it("ningún consejo publica una clave de cifras sin resolver", async () => {
    // Tres años de miércoles: pasa por todas las guías de la rotación.
    for (let i = 0, d = Date.parse("2026-12-23T12:00:00Z"); i < 160; i++, d += 7 * 864e5) {
      const c = await publicacionConsejo(new Date(d).toISOString().slice(0, 10));
      expect(c.texto).not.toContain("{{");
    }
  });

  it("domingo: resumen de la semana si hay dos semanas de precios", async () => {
    let f = ultimo;
    while (diaSemana(f) !== 0) f = new Date(Date.parse(`${f}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
    expect(precios(f)).toBeTruthy();
    const c = await publicacionConsejo(f);
    expect(c.texto).toMatch(/La luz esta semana|📚/);
  });

  it("solo invita al canal de gasolina los viernes", () => {
    expect(publicacionPromo("2026-12-11").redes).toEqual(["telegramLuz"]);
    expect(publicacionPromo("2026-12-11").clave).toBe("promo-gasolina");
    expect(publicacionPromo("2026-12-12")).toBeNull();
  });

  it("los domingos invita a compartir el canal, con un texto distinto cada semana del mes", () => {
    const c = ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24"].map((f) => publicacionPromo(f));
    expect(c.every((x) => x.clave === "compartir" && x.redes.join() === "telegramLuz")).toBe(true);
    expect(new Set(c.map((x) => x.texto)).size).toBe(4);
    const [whatsapp, telegram] = c[0].botones.flat().map((b: { url: string }) => new URL(conUtm(b.url, "telegram", c[0].clave)));
    expect(whatsapp.searchParams.get("text")).toMatch(/ https:\/\/t\.me\/comparadortarifaluz$/);
    expect(telegram.searchParams.get("url")).toBe("https://t.me/comparadortarifaluz");
    expect(telegram.href).not.toContain("utm_");
  });
});

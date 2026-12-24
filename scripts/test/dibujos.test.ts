// Cada dibujo de la web tiene fichero y texto alternativo, y cada guía el suyo.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const RAIZ = new URL("../../", import.meta.url);
const dibujos: Record<string, Record<string, string>> = JSON.parse(readFileSync(new URL("data/dibujos.json", RAIZ), "utf8"));

describe("dibujos", () => {
  it("cada guía tiene su dibujo", () => {
    const guias = readdirSync(new URL("apps/web/src/guias/", RAIZ)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));
    expect(guias.filter((g) => !dibujos.guias![g])).toEqual([]);
  });
  it("todos tienen fichero, sin código ni enlaces externos, y un texto alternativo corto", () => {
    for (const [tipo, lista] of Object.entries(dibujos))
      for (const [nombre, alt] of Object.entries(lista)) {
        const f = new URL(`apps/web/public/dibujos/${tipo}/${nombre}.svg`, RAIZ);
        expect(existsSync(f), nombre).toBe(true);
        expect(readFileSync(f, "utf8")).not.toMatch(/<script|<foreignObject|\son\w+=|(href|src)="(?!#)/i);
        expect(alt.length, nombre).toBeGreaterThan(10);
        expect(alt.length, nombre).toBeLessThan(126);
      }
  });
});

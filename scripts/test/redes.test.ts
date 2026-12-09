import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sin tipos
import { firmaOAuth, longitudX, textoLuz, textoCarburantes, franja } from "../redes.mjs";

describe("redes sociales", () => {
  it("firma OAuth 1.0a como el ejemplo de la documentación de X", () => {
    const params = {
      include_entities: "true",
      status: "Hello Ladies + Gentlemen, a signed OAuth request!",
      oauth_consumer_key: "xvz1evFS4wEEPTGEFPHBog",
      oauth_nonce: "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
      oauth_signature_method: "HMAC-SHA1",
      oauth_timestamp: "1318622958",
      oauth_token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
      oauth_version: "1.0",
    };
    const firma = firmaOAuth("POST", "https://api.twitter.com/1.1/statuses/update.json", params, "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw", "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE");
    expect(firma).toBe("hCtSmYh+iHYCEqBWrE7C7hYmtUk=");
  });

  it("cuenta emojis como 2 y enlaces como 23", () => {
    expect(longitudX("hola")).toBe(4);
    expect(longitudX("💡")).toBe(2);
    expect(longitudX("ver https://powerpricenow.com/es/precio-gasolina-hoy/")).toBe(4 + 23);
  });

  it("la luz cabe en un tuit incluso con aviso de precio bajo", () => {
    const p = Array.from({ length: 24 }, (_, h) => (h === 14 ? 0.012 : 0.1 + h / 100));
    expect(franja(p, 2)!.inicio).toBe(0);
    const t = textoLuz("2026-12-10", p, p);
    expect(t).toContain("jueves 10 de diciembre");
    expect(t).toContain("A las 14 h baja a 0,012 €/kWh");
    expect(longitudX(t)).toBeLessThanOrEqual(280);
  });

  it("la gasolina deja fuera Canarias, Ceuta y Melilla y cabe en un tuit", () => {
    const prov = (g95: number, diesel: number) => ({ g95: { media: g95, n: 100 }, diesel: { media: diesel, n: 100 } });
    const resumen = {
      fecha: "2026-12-09",
      nacional: { g95: { media: 1.458, n: 10000 }, diesel: { media: 1.682, n: 10000 } },
      provincias: { "35": prov(1.1, 1.0), "31": prov(1.414, 1.65), "25": prov(1.416, 1.63), "07": prov(1.557, 1.75) },
    };
    const nombres = { "35": { nombre: "Las Palmas" }, "31": { nombre: "Navarra" }, "25": { nombre: "Lleida" }, "07": { nombre: "Illes Balears" } };
    const t = textoCarburantes(resumen, { ...resumen, fecha: "2026-12-02" }, nombres);
    expect(t).not.toContain("Las Palmas");
    expect(t).toContain("Navarra (gasolina 1,414) y Lleida (diésel 1,630)");
    expect(t).toContain("en 7 días");
    expect(longitudX(t)).toBeLessThanOrEqual(280);
  });
});

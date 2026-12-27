// Qué imagen lleva cada página al compartirla.
import { describe, expect, it } from "vitest";
import { dibujoDeRuta, diasConImagen, imagenCompartir } from "../../apps/web/src/lib/compartir-imagen";

describe("imagen para compartir", () => {
  it("la de la página, la de su sección o la de la portada", () => {
    expect(dibujoDeRuta("/")).toBe("paginas/portada");
    expect(dibujoDeRuta("/guias/bono-social/")).toBe("guias/bono-social");
    expect(dibujoDeRuta("/herramientas/bono-social/")).toBe("paginas/herramientas-bono-social");
    expect(dibujoDeRuta("/tarifas/una-cualquiera/")).toBe("paginas/tarifas");
    expect(dibujoDeRuta("/cookies/")).toBe("paginas/portada");
  });
  it("el gráfico del día, solo si hay precios", () => {
    const dia = diasConImagen.at(-1)!.fecha;
    expect(imagenCompartir("/precio-luz-hoy/", dia).src).toBe(`/compartir/dia/${dia}.png`);
    expect(imagenCompartir("/precio-luz-manana/", "2099-01-01").src).toBe("/compartir/paginas/precio-luz-manana.png");
  });
});

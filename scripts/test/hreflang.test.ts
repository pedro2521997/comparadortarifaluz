import { describe, expect, it } from "vitest";
import { alternativas } from "../../apps/web/src/lib/hreflang";
// Grupo acordado con powerpricenow.com, que está en otro repositorio y tiene una copia de este fichero.
// Si cambia una URL de «hoy» o «mañana», hay que actualizar la lista en los dos: si las dos webs no se enlazan
// igual, Google ignora el grupo entero.
import acordado from "./hreflang-acordado.json";

const orden = (xs: { lang: string; href: string }[]) => [...xs].sort((a, b) => a.lang.localeCompare(b.lang));

describe("hreflang recíproco con powerpricenow.com", () => {
  it.each(["hoy", "manana"] as const)("esta web genera el grupo acordado (%s)", (pag) => {
    expect(orden(alternativas(pag))).toEqual(orden(acordado[pag]));
  });
});

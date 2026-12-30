// A quién va dirigida cada oferta. Lo usan el ranking, la portada, el comparador, el bot y los informes, para que
// «la más barata» signifique lo mismo en toda la web: una oferta que puede contratar cualquier hogar.
import type { Tarifa } from "@lst/tarifa";

/** Según lo que declara la comercializadora en la CNMC y el nombre de la oferta. */
export type Uso = "hogar" | "negocio" | "requisitos" | "solar" | "coche";
export const USO_TEXTO: Record<Uso, string> = {
  hogar: "Cualquier hogar",
  negocio: "Solo negocios",
  requisitos: "Con requisitos o plazas limitadas",
  solar: "Con placas solares",
  coche: "Con coche eléctrico",
};

const ZONAS = { baleares: "Baleares", canarias: "Canarias", ceuta_melilla: "Ceuta y Melilla" };
export const zonasTexto = (z: (keyof typeof ZONAS)[]) => z.map((x) => ZONAS[x]).join(", ");

export function usoDe(t: Tarifa): Uso {
  const limite = t.info?.limitaciones ?? "";
  if (/no dom[eé]sticos|solo para comercios/i.test(limite) || /\b(pyme|empresas?)\b/i.test(t.nombre)) return "negocio";
  if (/ciertos requisitos/i.test(limite)) return "requisitos";
  if (/\bsolar\b|bater[ií]a virtual/i.test(t.nombre)) return "solar";
  if (/veh[ií]culo el[eé]ctrico|recarga/i.test(t.nombre)) return "coche";
  return "hogar";
}

/** Por qué una factura puede ser más barata que todo el catálogo. */
export const PAGAS_MENOS =
  "Suele ser por un precio contratado hace tiempo que ya no se ofrece, un descuento temporal o un saldo a favor (placas, bono social, regularización). Antes de cambiar, mira hasta cuándo te mantienen esas condiciones.";

export interface Hogar {
  /** kWh al año */
  anual: number;
  p1: number;
  p2: number;
  /** Tiene placas solares: entran las ofertas solares */
  placas?: boolean;
  /** Tiene coche eléctrico: entran las ofertas para recargarlo */
  coche?: boolean;
  /** Dónde vive; si no se sabe, la península */
  zona?: string;
}

/** ¿Puede contratarla ese hogar? Mira a quién va dirigida y sus límites de potencia y consumo. */
export function contratable(t: Tarifa, h: Hogar): boolean {
  const potencia = Math.max(h.p1, h.p2);
  if (t.tipo === "pvpc") return potencia <= 10;
  const uso = usoDe(t);
  if (uso === "negocio" || uso === "requisitos" || (uso === "solar" && !h.placas) || (uso === "coche" && !h.coche)) return false;
  const i = t.info ?? {};
  return (
    !(i.solo_en && !i.solo_en.some((z) => z === h.zona)) &&
    !(i.potencia_max_kw && potencia > i.potencia_max_kw) &&
    !(i.potencia_min_kw && potencia < i.potencia_min_kw) &&
    !(i.consumo_max_kwh && h.anual > i.consumo_max_kwh) &&
    !(i.consumo_min_kwh && h.anual < i.consumo_min_kwh)
  );
}

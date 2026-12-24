// Descuento del bono social que rige en una fecha (data/bono-social.json). Los porcentajes excepcionales caducan:
// al pasar la fecha, el build del día siguiente ya enseña y calcula los ordinarios.
import bono from "../../../../data/bono-social.json";
import { fechaMedia, hoyMadrid, num } from "./formato";

export const bonoHasta = bono.descuentos.vigente_hasta;
export function descuentosBono(fecha = hoyMadrid()) {
  const d = bono.descuentos;
  const prorroga = fecha <= d.vigente_hasta;
  return { ...(prorroga ? { vulnerable: d.vulnerable, severo: d.severo } : d.despues), exclusion: d.exclusion, prorroga };
}
const pct = (x: number) => `${num(x * 100, 1)} %`;

/** «un 42,5 % (vulnerables) o un 57,5 % (vulnerables severos) hasta el 31 ene 2027», según la fecha. */
export function fraseBono(fecha = hoyMadrid()): string {
  const d = descuentosBono(fecha);
  return `un ${pct(d.vulnerable)} (vulnerables) o un ${pct(d.severo)} (vulnerables severos)${d.prorroga ? ` hasta el ${fechaMedia(bonoHasta)}` : ""}`;
}
/** Qué pasa después de la prórroga; vacío si ya ha terminado. */
export function despuesBono(fecha = hoyMadrid()): string {
  const d = bono.descuentos;
  return fecha <= d.vigente_hasta
    ? `Son porcentajes excepcionales: si el Gobierno no los vuelve a prorrogar, el día siguiente bajan al ${pct(d.despues.vulnerable)} y al ${pct(d.despues.severo)}.`
    : `Son los porcentajes ordinarios: los excepcionales (${pct(d.vulnerable)} y ${pct(d.severo)}) terminaron el ${fechaMedia(d.vigente_hasta)}.`;
}

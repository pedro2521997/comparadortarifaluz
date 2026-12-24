// Lo que cambia en la parte regulada de la factura en 2027, en euros de una casa concreta (data/cambios-2027.json).
// Mismas casas y mismo reparto de consumo que el resto de la web; solo se mueven peajes, cargos y bono social.
import { generarLecturas, repartoPorPeriodos } from "@lst/tarifa";
import cambios from "../../../../data/cambios-2027.json";
import { factorImpuestos, festivos } from "./datos";
import { ESCENARIOS, type Escenario } from "./catalogo";
import { eur2, fechaMedia, num } from "./formato";

type Anio = "2026" | "2027";
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fest = new Set(festivos);
/** Hasta que los tres textos estén en el BOE, la guía habla de propuestas. */
export const propuesta = Object.values(cambios.aprobado).some((x) => x === null);

/** Parte regulada que cambia, al año y con impuestos: potencia, energía y bono social. */
export function regulada(e: Escenario, a: Anio) {
  const lecturas = generarLecturas({ desde: "2027-01-01", hasta: "2027-12-31", anualKwh: e.anual, tipo: e.tipo ?? "estandar", festivos: fest });
  const kwh = repartoPorPeriodos(lecturas, fest).kwh;
  const [pot, ene] = [cambios.potencia_eur_kw_anio[a], cambios.energia_eur_kwh[a]];
  // Mismos impuestos los dos años: así la diferencia es solo la de peajes, cargos y bono social.
  const imp = factorImpuestos("2027-01-01");
  const potencia = ((pot.peaje.p1 + pot.cargo.p1) * e.p1 + (pot.peaje.p2 + pot.cargo.p2) * e.p2) * imp;
  const energia = (kwh[1] * (ene.peaje.p1 + ene.cargo.p1) + kwh[2] * (ene.peaje.p2 + ene.cargo.p2) + kwh[3] * (ene.peaje.p3 + ene.cargo.p3)) * imp;
  const bono = cambios.bono_social_eur_anio[a] * imp;
  return { potencia, energia, bono, total: potencia + energia + bono };
}
export const ahorro = (e: Escenario) => regulada(e, "2026").total - regulada(e, "2027").total;

const fijo = (n: number, dec: number) => n.toFixed(dec).replace(".", ",");
const baja = (antes: number, ahora: number) => `${ahora <= antes ? "−" : "+"}${num(Math.abs(ahora / antes - 1) * 100, 1)} %`;

export function cambios2027(tabla: (cab: string[], filas: string[][]) => string): Record<string, () => string> {
  const medio = ESCENARIOS[1];
  const verbo = propuesta ? "bajarían" : "bajan";
  return {
    "c27-frase": () => `Desde el 1 de enero de 2027 ${verbo} los peajes y los cargos, la parte regulada de la factura: unos ${num(ahorro(medio))} € al año menos para un hogar medio (${num(medio.anual)} kWh y ${num(medio.p1, 1)} kW), impuestos incluidos.${propuesta ? ` Son las cifras de las propuestas de la CNMC y del Ministerio: a ${fechaMedia(cambios.revisado)} faltaba publicarlas en el BOE.` : ""} El IVA sigue en el 21 % y el bono social mantiene su descuento ampliado hasta el 31 de enero. Lo que más pesa, el precio de la energía, no lo fija ninguna de estas normas.`,
    "c27-casas": () => {
      const filas = ESCENARIOS.map((e) => {
        const [a, b] = [regulada(e, "2026"), regulada(e, "2027")];
        return [`${e.nombre}<br><span class="caption">${num(e.anual)} kWh al año · ${num(e.p1, 2)} kW</span>`, eur2(a.potencia - b.potencia), eur2(a.energia - b.energia), eur2(a.bono - b.bono), `<strong>${eur2(a.total - b.total)}</strong>`];
      });
      return tabla(["Hogar", "Potencia", "Energía", "Bono social", "Menos al año"], filas) +
        `<p class="caption">Cálculo propio de ComparadorTarifaLuz con ${propuesta ? "las propuestas" : "los valores del BOE"} de peajes, cargos y financiación del bono social de 2027 frente a los de 2026. Impuestos incluidos. Mismo consumo los dos años.</p>`;
    },
    "c27-precios": () => {
      const [p, e] = [cambios.potencia_eur_kw_anio, cambios.energia_eur_kwh];
      const s = (x: { peaje: Record<string, number>; cargo: Record<string, number> }, k: string) => x.peaje[k]! + x.cargo[k]!;
      const fila = (n: string, a: number, b: number, dec: number) => [n, fijo(a, dec), fijo(b, dec), baja(a, b)];
      return tabla(["Peajes + cargos", "2026", "2027", "Cambio"], [
        fila("Potencia en punta (€/kW al año)", s(p["2026"], "p1"), s(p["2027"], "p1"), 3),
        fila("Potencia en valle (€/kW al año)", s(p["2026"], "p2"), s(p["2027"], "p2"), 3),
        fila("Energía en punta (€/kWh)", s(e["2026"], "p1"), s(e["2027"], "p1"), 4),
        fila("Energía en llano (€/kWh)", s(e["2026"], "p2"), s(e["2027"], "p2"), 4),
        fila("Energía en valle (€/kWh)", s(e["2026"], "p3"), s(e["2027"], "p3"), 4),
        fila("Financiación del bono social (€ al año)", cambios.bono_social_eur_anio["2026"], cambios.bono_social_eur_anio["2027"], 2),
      ]) + `<p class="caption">Tarifa 2.0TD (hogares de hasta 15 kW), sin impuestos.${propuesta ? " Los valores de 2027 son los de las propuestas en información pública." : ""}</p>`;
    },
    "c27-estado": () => propuesta
      ? `<p><strong>A ${fechaMedia(cambios.revisado)}, los valores de 2027 son propuestas.</strong> La CNMC aprueba los peajes y el Ministerio, los cargos. Los dos textos ya han pasado la información pública y están pensados para aplicarse desde el 1 de enero. Cuando salgan en el BOE, cambiaremos esta página si alguna cifra es distinta.</p>`
      : `<p>Los valores de 2027 son los definitivos, publicados en el BOE y revisados el ${fechaMedia(cambios.revisado)}.</p>`,
    "c27-festivos": () => tabla(["Festivo de 2027", "Día", "¿Cambia algo?"], festivos.filter((f) => f.startsWith("2027")).map((f) => {
      const d = new Date(`${f}T12:00:00Z`), dia = d.getUTCDay();
      return [`${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`, DIAS[dia]!, dia === 0 || dia === 6 ? "No: ya era valle" : "Sí: 24 h en valle"];
    })),
  };
}

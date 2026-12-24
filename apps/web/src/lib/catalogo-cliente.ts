// Catálogo de tarifas y valores regulados en el navegador (/datos/catalogo.json), pedido una sola vez.
import type { Regulados, Tarifa } from "@lst/tarifa";
import { cargarHoras } from "./precios-cliente";

export interface Catalogo {
  tarifas: Tarifa[];
  regulados: Regulados;
}

let pedido: Promise<Catalogo> | undefined;
export function cargarCatalogo(): Promise<Catalogo> {
  pedido ??= fetch("/datos/catalogo.json").then((r) => {
    if (!r.ok) throw new Error(`Catálogo ${r.status}`);
    return r.json() as Promise<Catalogo>;
  });
  // Si falla (sin conexión), el siguiente intento vuelve a pedirlo.
  pedido.catch(() => (pedido = undefined));
  return pedido;
}

/** Deja el catálogo y los precios en caché cuando el navegador está desocupado, para que calcular sea inmediato. */
export function adelantarDatos() {
  // Con el ahorro de datos activado no se descarga nada hasta que haga falta.
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const pedir = () => {
    cargarCatalogo().catch(() => {});
    void cargarHoras();
  };
  const alCargar = () => ("requestIdleCallback" in window ? requestIdleCallback(pedir, { timeout: 4000 }) : setTimeout(pedir, 1500));
  if (document.readyState === "complete") alCargar();
  else addEventListener("load", alCargar, { once: true });
}

export const SIN_CATALOGO = "No hemos podido descargar las tarifas. Comprueba tu conexión y vuelve a intentarlo.";

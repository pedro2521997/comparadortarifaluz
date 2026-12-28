// Ranking interactivo: filtros, orden por columnas, promociones, detalle y exportación.
// Lo usan el comparador (con tu fichero o tu factura) y la página /tarifas/.

import { compararTarifas, type Contexto, type Lectura, type Potencias, type Tarifa, type Comparacion } from "@lst/tarifa";
import { aFilas, ordenar, tablaRanking, detalleHtml, csvRanking, marca, marcoRanking, textoMas, textoResumen, type ColumnaOrden, type Fila } from "../lib/ranking";
import { contratable } from "../lib/uso";
import { anunciar } from "./voz";

export interface EntradaRanking {
  lecturas: Lectura[];
  potencias: Potencias;
  ctx: Contexto;
  tarifas: Tarifa[];
  hoy: string;
  idActual?: string | null;
  /** Con placas o coche eléctrico entran también las ofertas pensadas para ellos */
  placas?: boolean;
  coche?: boolean;
  /** Comparación ya hecha (sin promociones), para no repetirla */
  lista?: Comparacion[];
}

interface Estado {
  promociones: boolean;
  tipo: "todas" | "fijo" | "periodos" | "pvpc" | "indexada";
  sinPermanencia: boolean;
  sinServicios: boolean;
  verde: boolean;
  online: boolean;
  ocultarRevisar: boolean;
  soloAptas: boolean;
  texto: string;
  comercializadora: string;
  orden: ColumnaOrden;
  asc: boolean;
  limite: number;
}

const INICIAL: Estado = {
  promociones: false, tipo: "todas", sinPermanencia: false, sinServicios: false, verde: false, online: false,
  ocultarRevisar: false, soloAptas: true, texto: "", comercializadora: "", orden: "total", asc: true, limite: 25,
};

/**
 * Monta el ranking en `raiz`. Con una función en lugar de datos, `raiz` ya trae la tabla hecha en el HTML y los
 * datos solo se piden y se calculan cuando el visitante toca algo.
 */
export function montarRanking(raiz: HTMLElement, inicial: EntradaRanking | (() => Promise<EntradaRanking>)) {
  let e = typeof inicial === "function" ? null : inicial;
  let pedir = typeof inicial === "function" ? inicial : null;
  const estado: Estado = { ...INICIAL };
  const abiertas = new Set<string>();
  let calculadas: { promociones: boolean; lista: Comparacion[]; kwh: number; dias: number } | null = null;
  let visibles: Fila[] = [];

  function calcular(e: EntradaRanking) {
    if (!calculadas || calculadas.promociones !== estado.promociones) {
      const lista = !estado.promociones && e.lista ? e.lista : compararTarifas(e.lecturas, e.tarifas, e.potencias, { ...e.ctx, promociones: estado.promociones }, e.hoy);
      calculadas = { promociones: estado.promociones, lista, kwh: e.lecturas.reduce((a, l) => a + l.kwh, 0), dias: lista[0]?.factura.dias ?? 0 };
    }
    return calculadas;
  }

  /** Aplica filtros y orden. Devuelve lo necesario para pintar. */
  function preparar(e: EntradaRanking) {
    const { lista, kwh, dias } = calcular(e);
    const hogar = { anual: (kwh / Math.max(1, dias)) * 365, ...e.potencias, placas: e.placas, coche: e.coche, zona: e.ctx.zona };
    const q = estado.texto.trim().toLowerCase();
    let noAptas = 0;
    const filtradas = lista.filter((c) => {
      const t = c.tarifa;
      const i = t.info ?? {};
      if (t.id === e.idActual) return true; // tu tarifa siempre se ve, como referencia
      if (estado.tipo !== "todas" && t.tipo !== estado.tipo) return false;
      if (estado.sinPermanencia && t.permanencia_meses > 0) return false;
      if (estado.sinServicios && (t.servicios_obligatorios.length || i.servicios_adicionales)) return false;
      if (estado.verde && !i.verde) return false;
      if (estado.online && !i.contratacion?.internet) return false;
      if (estado.ocultarRevisar && c.porRevisar && t.tipo !== "pvpc") return false;
      if (estado.comercializadora && marca(t.comercializadora) !== estado.comercializadora) return false;
      if (q && !`${marca(t.comercializadora)} ${t.comercializadora} ${t.nombre}`.toLowerCase().includes(q)) return false;
      if (estado.soloAptas && !contratable(t, hogar)) {
        noAptas++;
        return false;
      }
      return true;
    });
    visibles = ordenar(aFilas(filtradas, e.idActual), estado.orden, estado.asc).map((f, i) => ({ ...f, pos: i + 1 }));
    return { total: lista.length, kwh, dias, noAptas, conActual: Boolean(e.idActual) && lista.some((c) => c.tarifa.id === e.idActual) };
  }

  function pintarTabla(e: EntradaRanking) {
    const r = preparar(e);
    const mostradas = visibles.slice(0, estado.limite);
    // Tu tarifa siempre se ve, aunque quede fuera de las primeras.
    const tuya = visibles.find((f) => f.tarifa.id === e.idActual);
    if (tuya && !mostradas.includes(tuya)) mostradas.push(tuya);
    const resto = visibles.length - Math.min(visibles.length, estado.limite);
    $("[data-rk-resumen]").innerHTML = textoResumen(visibles, r.total, { dias: r.dias, kwh: r.kwh, ...e.potencias, promociones: estado.promociones, noAptas: r.noAptas });
    $("[data-rk-tabla]").innerHTML =
      mostradas.length ? tablaRanking(mostradas, { idActual: e.idActual, referencia: r.conActual ? "tu tarifa" : "la más barata", orden: estado.orden, asc: estado.asc, abiertas, hoy: e.hoy })
        : `<div class="notice"><p>Ninguna tarifa cumple los filtros. Quita alguno para ver más.</p></div>`;
    const mas = $("[data-rk-mas]");
    mas.hidden = resto <= 0;
    mas.querySelector("button")!.textContent = textoMas(resto);
    const activos = [estado.comercializadora, estado.tipo !== "todas", !estado.soloAptas, estado.sinPermanencia, estado.sinServicios, estado.online, estado.verde, estado.ocultarRevisar, estado.promociones].filter(Boolean).length;
    $("[data-rk-abrir]").firstChild!.textContent = activos ? `Filtros (${activos})` : "Filtros";
  }

  /** Ejecuta `hacer` con los datos: al momento si ya están o en cuanto lleguen. */
  async function conDatos(hacer: (e: EntradaRanking) => void) {
    if (!e && pedir) {
      const esta = pedir;
      const tabla = $("[data-rk-tabla]");
      tabla.setAttribute("aria-busy", "true");
      try {
        const datos = await esta();
        if (esta !== pedir) return; // mientras tanto han cambiado el consumo: vale el cálculo nuevo
        e = datos;
      } catch {
        $("[data-rk-resumen]").innerHTML = "<strong>No hemos podido recalcular el ranking.</strong> Comprueba tu conexión y vuelve a intentarlo.";
        return;
      } finally {
        tabla.removeAttribute("aria-busy");
      }
    }
    if (e) hacer(e);
  }
  const pintar = () => conDatos(pintarTabla);

  if (e) raiz.innerHTML = marcoRanking([...new Set(e.tarifas.map((t) => marca(t.comercializadora)))].sort((a, b) => a.localeCompare(b, "es")));
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => raiz.querySelector<T>(s)!;

  // ---------- Controles ----------
  $("[data-rk-abrir]").addEventListener("click", () => {
    const abrir = $("[data-rk-abrir]").getAttribute("aria-expanded") !== "true";
    $("[data-rk-abrir]").setAttribute("aria-expanded", String(abrir));
    $(".rk-filtros").classList.toggle("is-open", abrir);
  });
  let espera: number | undefined;
  $<HTMLInputElement>("#rk-q").addEventListener("input", (ev) => {
    estado.texto = (ev.target as HTMLInputElement).value;
    clearTimeout(espera);
    espera = window.setTimeout(pintar, 120);
  });
  $<HTMLSelectElement>("#rk-com").addEventListener("change", (ev) => {
    estado.comercializadora = (ev.target as HTMLSelectElement).value;
    void pintar();
  });
  $<HTMLSelectElement>("#rk-tipo").addEventListener("change", (ev) => {
    estado.tipo = (ev.target as HTMLSelectElement).value as Estado["tipo"];
    void pintar();
  });
  const selOrden = $<HTMLSelectElement>("#rk-orden");
  selOrden.addEventListener("change", () => {
    const [col, asc] = selOrden.value.split(":");
    estado.orden = col as ColumnaOrden;
    estado.asc = asc === "1";
    void pintar();
    anunciar(`Ordenado por: ${selOrden.selectedOptions[0]!.text}`);
  });
  for (const c of raiz.querySelectorAll<HTMLInputElement>("[data-f]")) {
    c.addEventListener("change", () => {
      (estado as unknown as Record<string, boolean>)[c.dataset.f!] = c.checked;
      void pintar();
    });
  }
  $("[data-rk-mas] button").addEventListener("click", () => {
    const primera = estado.limite;
    estado.limite += 25;
    void conDatos((e) => {
      pintarTabla(e);
      // El foco sigue en la primera de las nuevas: con teclado no se vuelve al principio.
      raiz.querySelectorAll<HTMLElement>(".rk-plan[href]")[primera]?.focus({ preventScroll: true });
    });
  });
  $("[data-rk-csv]").addEventListener("click", () => {
    void conDatos((e) => {
      if (!visibles.length) preparar(e);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csvRanking(visibles)], { type: "text/csv;charset=utf-8" }));
      a.download = `ranking-tarifas-luz-${e.hoy}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  });
  // Delegación: ordenar y abrir detalle.
  $("[data-rk-tabla]").addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const ord = el.closest<HTMLButtonElement>("[data-orden]");
    if (ord) {
      const col = ord.dataset.orden as ColumnaOrden;
      estado.asc = estado.orden === col ? !estado.asc : col !== "fecha";
      estado.orden = col;
      selOrden.value = `${col}:${estado.asc ? 1 : 0}`; // si no está en la lista, se queda en blanco
      void conDatos((e) => {
        pintarTabla(e);
        const boton = raiz.querySelector<HTMLButtonElement>(`[data-orden="${col}"]`);
        boton?.focus();
        anunciar(`Ordenado por ${boton?.firstChild?.nodeType === 3 ? boton.firstChild.textContent : col}, de ${col === "nombre" ? (estado.asc ? "la A a la Z" : "la Z a la A") : estado.asc ? "menor a mayor" : "mayor a menor"}`);
      });
      return;
    }
    const ver = el.closest<HTMLButtonElement>("[data-ver]");
    if (!ver) return;
    void conDatos((e) => {
      if (!visibles.length) preparar(e);
      const id = ver.dataset.ver!;
      const fila = visibles.find((f) => f.tarifa.id === id);
      const det = raiz.querySelector<HTMLTableRowElement>(`#rk-d-${CSS.escape(id)}`);
      if (!fila || !det) return;
      const abrir = !abiertas.has(id);
      if (abrir) abiertas.add(id);
      else abiertas.delete(id);
      det.hidden = !abrir;
      det.firstElementChild!.innerHTML = abrir ? detalleHtml(fila, e.idActual) : "";
      ver.setAttribute("aria-expanded", String(abrir));
      ver.firstElementChild!.textContent = abrir ? "Ocultar" : "Detalle";
    });
  });

  if (e) pintarTabla(e);

  return {
    /** Cambia los datos (otro consumo o potencia) y repinta. Acepta una función que los prepare. */
    async actualizar(nueva: () => Promise<EntradaRanking>) {
      e = null;
      calculadas = null;
      visibles = [];
      pedir = nueva;
      await pintar();
    },
  };
}

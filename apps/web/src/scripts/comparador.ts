// Comparador de tarifas. Dos formas de dar el consumo: el fichero horario de la distribuidora
// (lo más preciso) o los datos de la factura con un perfil tipo. Todo ocurre en el navegador.

import { leerConsumos, leerConMapeo, ocultarCups, type Mapeo, type Lectura, type MesConsumo } from "@lst/csv";
import {
  compararTarifas,
  calcularFactura,
  repartoPorPeriodos,
  picosDeConsumo,
  desplazarPuntaAValle,
  generarLecturas,
  lecturasDeMeses,
  limitesMes,
  escalarConsumo,
  generarExcedentes,
  type Tarifa,
  type Comparacion,
  type TipoPerfil,
  type PeriodoEnergia,
  type DescuentoHoras,
} from "@lst/tarifa";
import { cargarRango, cargarMercado, type DatosMercado } from "../lib/precios-cliente";
import { adelantarDatos, cargarCatalogo, SIN_CATALOGO, type Catalogo } from "../lib/catalogo-cliente";
import { contratable, PAGAS_MENOS } from "../lib/uso";
import { eur, eur2, kwh, pct, fechaCorta, num, sumarDias } from "../lib/formato";
import { guardarPerfil, perfilDesdeLecturas } from "../lib/consumo-local";
import { marca, nombrePlan } from "../lib/ranking";
import { montarRanking } from "./ranking-ui";
import { compartir } from "../lib/compartir";
import { leerFecha, ponerFecha } from "./fechas";
import { ayudaFormato, ficheroEjemplo, ficheroDeSesion, guardarSesion, leerTexto } from "./fichero-ui";

interface Datos {
  festivos: string[];
  hoy: string;
  /** Último día con precios PVPC en el build (para el modo factura) */
  ultimoPvpc: string;
}

const datos: Datos = JSON.parse(document.getElementById("datos-comparador")!.textContent!);
const festivos = new Set(datos.festivos);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const valor = (id: string) => parseFloat(($(id) as HTMLInputElement).value.replace(",", "."));

const input = $<HTMLInputElement>("fichero");
const zona = $<HTMLLabelElement>("dropzone");
const estado = $<HTMLDivElement>("estado-fichero");
const mapeoBox = $<HTMLDivElement>("mapeo");
const form = $<HTMLFormElement>("form-datos");
const botonCalcular = $<HTMLButtonElement>("calcular");
const ayudaCalcular = $<HTMLParagraphElement>("calcular-ayuda");
const selActual = $<HTMLSelectElement>("actual");
const otra = $<HTMLFieldSetElement>("otra");
const resultado = $<HTMLDivElement>("resultado");

let lecturasFichero: Lectura[] | null = null;
/** Autoconsumo: kWh vertidos por hora que trae el fichero (columna AS_kWh de Datadis) */
let excedentesFichero: Lectura[] | null = null;
/** El fichero es el mensual de Datadis: los kWh por periodo son reales, pero las horas son estimadas */
let ficheroMensual = false;
/** Aviso destacado cuando el consumo sale de una sola factura o de lo que se paga */
let avisoEstimacion = "";
let textoFichero = "";
let modo: "fichero" | "factura" = "fichero";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

// ---------- Modo: fichero o factura ----------

function ponerModo(m: typeof modo) {
  modo = m;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-modo]")) b.setAttribute("aria-selected", String(b.dataset.modo === m));
  $("panel-fichero").hidden = m !== "fichero";
  $("panel-factura").hidden = m !== "factura";
  actualizarBoton();
  if (document.getElementById("placas")) mostrarPlacas();
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-modo]")) b.addEventListener("click", () => ponerModo(b.dataset.modo as typeof modo));

function actualizarBoton() {
  const listo = modo === "factura" || Boolean(lecturasFichero);
  botonCalcular.disabled = !listo;
  ayudaCalcular.textContent = listo
    ? modo === "factura"
      ? "Repartimos tu consumo en las horas del último año con un perfil tipo y los precios reales de cada hora."
      : "El cálculo se hace en tu navegador."
    : "Primero sube tu fichero, prueba con el de ejemplo o usa los datos de tu factura.";
}

// Para estimar el consumo desde lo que se paga: precios medianos del mercado (€/kW·día y €/kWh con impuestos).
const PRECIO_KW_DIA = 0.12;
const FACTOR_IMP = 1.27;
const PRECIO_KWH_IMP = 0.15 * FACTOR_IMP;

// Factura: consumo anual, por periodos o lo que se paga
for (const r of document.querySelectorAll<HTMLInputElement>("input[name=fact-dato]")) {
  r.addEventListener("change", () => {
    const dato = document.querySelector<HTMLInputElement>("input[name=fact-dato]:checked")!.value;
    $("fact-anual").hidden = dato !== "anual";
    $("fact-periodos").hidden = dato !== "periodos";
    $("fact-euros").hidden = dato !== "euros";
  });
}

// Varias facturas: cada una es una fila con sus kWh y sus días, y se suman. Con facturas de distintas épocas del año el
// consumo anual sale mucho más real que con una sola.
const MAX_FACTURAS = 12;
const masFacturas = $("mas-facturas");
function sumaFacturas() {
  const filas = [...masFacturas.querySelectorAll<HTMLElement>("[data-factura]")].map((f) => [...f.querySelectorAll("input")].map((i) => parseFloat(i.value.replace(",", ".")) || 0));
  const todas = [[valor("fp-p1"), valor("fp-p2"), valor("fp-p3"), valor("fp-dias")], ...filas];
  // Una fila añadida y dejada en blanco no cuenta.
  const llenas = todas.filter((f, i) => i === 0 || (f[3]! > 0 && f[0]! + f[1]! + f[2]! > 0));
  const s = (k: number) => llenas.reduce((a, f) => a + f[k]!, 0);
  return { p: { 1: s(0), 2: s(1), 3: s(2) } as Record<PeriodoEnergia, number>, dias: s(3), n: llenas.length };
}
function pintarSuma() {
  const { p, dias, n } = sumaFacturas();
  $("facturas-suma").textContent = n > 1 ? `${n} facturas: ${kwh(p[1] + p[2] + p[3])} en ${num(dias)} días.` : "";
}
$("otra-factura").addEventListener("click", () => {
  const n = masFacturas.children.length + 2;
  const f = document.createElement("fieldset");
  f.dataset.factura = "";
  f.className = "otra";
  f.innerHTML = `<legend>Factura ${n}</legend><div class="form-grid form-grid--2">${[["p1", "kWh en punta (P1)"], ["p2", "kWh en llano (P2)"], ["p3", "kWh en valle (P3)"], ["dias", "Días de la factura"]]
    .map(([k, t]) => `<div class="field"><label for="f${n}-${k}">${t}</label><input id="f${n}-${k}" type="number" inputmode="numeric" min="0" step="1" /></div>`)
    .join("")}</div>`;
  masFacturas.append(f);
  f.querySelector("input")!.focus();
  $("otra-factura").hidden = n >= MAX_FACTURAS;
});
$("fact-periodos").addEventListener("input", pintarSuma);

function lecturasFactura(): { lecturas: Lectura[]; descripcion: string } | { error: string } {
  const dato = document.querySelector<HTMLInputElement>("input[name=fact-dato]:checked")!.value;
  const porPeriodos = dato === "periodos";
  const tipo = $<HTMLSelectElement>("perfil").value as TipoPerfil;
  const hasta = datos.ultimoPvpc < datos.hoy ? datos.ultimoPvpc : sumarDias(datos.hoy, -1);
  const desde = sumarDias(hasta, -364);
  if (porPeriodos) {
    const { p, dias, n } = sumaFacturas();
    if (![p[1], p[2], p[3]].every((x) => x >= 0) || !(p[1] + p[2] + p[3] > 0) || !(dias >= 7)) {
      return { error: "Escribe los kWh de punta, llano y valle de tu factura y los días que cubre." };
    }
    const anual = ((p[1] + p[2] + p[3]) / dias) * 365;
    avisoEstimacion = dias < 330
      ? `Calculado con ${n === 1 ? `una sola factura de ${dias} días` : `${n} facturas que suman ${dias} días`}: hemos pasado ese consumo a un año con un perfil tipo. ${n === 1 ? "Si es de invierno o de verano, el ahorro puede salir inflado o quedarse corto. " : "Cuantos más meses distintos, más se acerca a la realidad. "}Para un resultado fiable, usa tu consumo anual (viene en la factura) o el fichero de Datadis de los últimos 12 meses.`
      : "";
    return {
      lecturas: generarLecturas({ desde, hasta, anualKwh: anual, tipo, festivos, porPeriodo: p }),
      descripcion: `${kwh(anual)} al año estimados con ${n === 1 ? "tu factura" : `tus ${n} facturas`} (${pct(p[1] / (p[1] + p[2] + p[3]))} en punta, ${pct(p[3] / (p[1] + p[2] + p[3]))} en valle)`,
    };
  }
  if (dato === "euros") {
    const euros = valor("fe-eur");
    if (!(euros >= 10 && euros <= 1000)) return { error: "Escribe lo que pagas al mes, en euros (entre 10 y 1.000)." };
    // Estimación inversa con una factura típica: parte fija (potencia, contador, bono social) y el resto, energía.
    const fijoMes = (valor("p1") || 3.45) * PRECIO_KW_DIA * 30.4 * FACTOR_IMP + 1.2;
    const anual = Math.max(300, Math.round((((euros - fijoMes) / PRECIO_KWH_IMP) * 12) / 50) * 50);
    avisoEstimacion = "Calculado a partir de lo que pagas al mes: es una estimación gruesa de tu consumo. Para un resultado fiable, usa tu consumo anual (viene en la factura) o el fichero de Datadis de los últimos 12 meses.";
    return {
      lecturas: generarLecturas({ desde, hasta, anualKwh: anual, tipo, festivos }),
      descripcion: `unos ${kwh(anual)} al año estimados a partir de ${eur(euros)} al mes`,
    };
  }
  avisoEstimacion = "";
  const anual = valor("fa-kwh");
  if (!(anual >= 100 && anual <= 100000)) return { error: "Escribe tu consumo anual en kWh (entre 100 y 100.000)." };
  return {
    lecturas: generarLecturas({ desde, hasta, anualKwh: anual, tipo, festivos }),
    descripcion: `${kwh(anual)} al año con el perfil «${$<HTMLSelectElement>("perfil").selectedOptions[0].text}»`,
  };
}

/** La primera factura tal cual (sus días y sus kWh, sin pasarla a un año), para compararla con lo que cobraron. */
interface Cobrada {
  lecturas: Lectura[];
  desde: string;
  hasta: string;
  importe: number;
  /** Sin el primer día se calcula con los últimos días */
  sinFecha: boolean;
}
function facturaCobrada(): Cobrada | { error: string } | null {
  if (document.querySelector<HTMLInputElement>("input[name=fact-dato]:checked")!.value !== "periodos") return null;
  const importe = valor("fp-total");
  const dias = Math.round(valor("fp-dias"));
  const p: Record<PeriodoEnergia, number> = { 1: valor("fp-p1") || 0, 2: valor("fp-p2") || 0, 3: valor("fp-p3") || 0 };
  const total = p[1] + p[2] + p[3];
  if (!(importe > 0) || !(dias > 0) || !(total > 0)) return null;
  const sinFecha = !$<HTMLInputElement>("fp-desde").value.trim();
  const desde = sinFecha ? sumarDias(datos.hoy, -dias) : leerFecha("fp-desde");
  if (!desde) return { error: "Escribe el primer día de la factura con día, mes y año: dd/mm/aaaa." };
  const hasta = sumarDias(desde, dias - 1);
  if (hasta > datos.hoy) return { error: "La factura terminaría después de hoy: revisa el primer día y los días que cubre." };
  const tipo = $<HTMLSelectElement>("perfil").value as TipoPerfil;
  return { lecturas: generarLecturas({ desde, hasta, anualKwh: (total * 365) / dias, tipo, festivos, porPeriodo: p }), desde, hasta, importe, sinFecha };
}

// ---------- Lectura del fichero ----------

function mostrarEstado(html: string, tipo: "ok" | "warn" | "error") {
  const clase = tipo === "ok" ? "notice" : tipo === "warn" ? "notice notice--warn" : "notice notice--error";
  estado.innerHTML = `<div class="${clase}">${html}</div>`;
}

function aceptarLecturas(l: Lectura[], cups: string | null, desde: string, hasta: string, avisos: string[], guardar = true, excedentes: Lectura[] | null = null) {
  lecturasFichero = l;
  ficheroMensual = false;
  excedentesFichero = excedentes?.length ? excedentes : null;
  mostrarPlacas();
  if (guardar) guardarSesion({ lecturas: l, cups, desde, hasta, avisos });
  const total = l.reduce((a, x) => a + x.kwh, 0);
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
  const avisosHtml = avisos.length ? `<ul class="small">${avisos.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : "";
  const corto = dias < 28 ? `<p class="small"><strong>Ojo:</strong> el fichero cubre solo ${dias} días. Para comparar bien, mejor un año entero.</p>` : "";
  mostrarEstado(
    `<p><strong>Fichero leído:</strong> ${num(l.length)} horas del ${fechaCorta(desde)} al ${fechaCorta(hasta)} (${dias} días), ${kwh(total)} en total${cups ? ` · CUPS ${esc(ocultarCups(cups))}` : ""}.</p>${corto}${avisosHtml}`,
    dias < 28 ? "warn" : "ok",
  );
  mapeoBox.hidden = true;
  const sel = $<HTMLSelectElement>("analisis");
  sel.disabled = dias <= 31;
  actualizarBoton();
}

/** Consumo mensual de Datadis: se reparte en horas respetando la punta, el llano y el valle de cada mes. */
function aceptarMensual(todos: MesConsumo[]): boolean {
  const meses = todos.filter((m) => m.mes < datos.hoy.slice(0, 7)); // el mes en curso está a medias
  if (!meses.length) return false;
  const l = lecturasDeMeses(meses, "estandar", festivos);
  const exc = meses.filter((m) => m.vertida > 0).flatMap((m) => {
    const { desde, hasta } = limitesMes(m.mes);
    return generarExcedentes({ desde, hasta, anualKwh: (m.vertida * 365) / Number(hasta.slice(8)) });
  });
  // No se guarda para las demás herramientas: el analizador enseñaría como tuyas unas horas estimadas.
  aceptarLecturas(l, null, l[0].fecha, l[l.length - 1].fecha, [], false, exc);
  ficheroMensual = true;
  mostrarPlacas();
  mostrarEstado(
    `<p><strong>Fichero mensual de Datadis leído:</strong> ${meses.length === 1 ? "1 mes" : `${meses.length} meses`}, ${kwh(l.reduce((a, x) => a + x.kwh, 0))} en total${todos.length > meses.length ? " (sin contar el mes en curso, que está a medias)" : ""}.</p>
    <p class="small">Trae los kWh de punta, llano y valle de cada mes, pero no los de cada hora. Con eso basta para las tarifas de precio fijo o por periodos; la PVPC y las indexadas serán aproximadas. Para afinar, descarga en Datadis el <a href="/guias/descargar-consumo-datadis/">consumo horario</a>.</p>`,
    "ok",
  );
  return true;
}

function procesar(texto: string) {
  textoFichero = texto;
  const r = leerConsumos(texto);
  if (r.ok) return aceptarLecturas(r.lecturas, r.cups, r.desde, r.hasta, r.avisos, true, r.excedentes ?? null);
  if (r.mensual && aceptarMensual(r.mensual)) return;
  lecturasFichero = null;
  mapeoBox.hidden = true;
  actualizarBoton();
  if (r.cabecera) {
    mostrarEstado(`<p><strong>No reconocemos este formato automáticamente.</strong> ${esc(r.error)}</p>${ayudaFormato(texto)}`, "warn");
    pedirMapeo(r.cabecera, r.muestra ?? [], r.mapeoParcial ?? {});
  } else {
    mostrarEstado(`<p><strong>No hemos podido leer el fichero.</strong> ${esc(r.error)}</p><p class="small">Si es de una distribuidora que no reconocemos, escríbenos y nos mandas un ejemplo anonimizado.</p>`, "error");
  }
}

function pedirMapeo(cabecera: string[], muestra: string[][], parcial: Partial<Mapeo>) {
  const opciones = (sel: number, vacia: string | null) =>
    (vacia !== null ? `<option value="-1">${vacia}</option>` : "") +
    cabecera.map((c, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(c || `Columna ${i + 1}`)} (p. ej. «${esc(muestra[0]?.[i] ?? "")}»)</option>`).join("");
  mapeoBox.hidden = false;
  mapeoBox.innerHTML = `
  <div class="card stack" style="--stack:12px;margin-top:16px">
    <h3>¿Qué es cada columna?</h3>
    <div class="mapeo-grid">
      <div class="field"><label for="m-fecha">Fecha</label><select id="m-fecha">${opciones(parcial.colFecha ?? 0, null)}</select></div>
      <div class="field"><label for="m-hora">Hora</label><select id="m-hora">${opciones(parcial.colHora ?? -1, "Va junto a la fecha")}</select></div>
      <div class="field"><label for="m-kwh">Consumo</label><select id="m-kwh">${opciones(parcial.colKwh ?? Math.min(2, cabecera.length - 1), null)}</select></div>
      <div class="field"><label for="m-unidad">Unidad</label><select id="m-unidad"><option value="kWh">kWh</option><option value="Wh">Wh</option></select></div>
    </div>
    <button type="button" class="btn btn--small" id="m-aplicar">Leer con estas columnas</button>
  </div>`;
  $("m-aplicar").addEventListener("click", () => {
    const val = (id: string) => Number(($(id) as HTMLSelectElement).value);
    const r = leerConMapeo(textoFichero, {
      separador: parcial.separador ?? ";",
      filaCabecera: parcial.filaCabecera ?? 0,
      colFecha: val("m-fecha"),
      colHora: val("m-hora"),
      colKwh: val("m-kwh"),
      colCups: parcial.colCups ?? -1,
      colExcedentes: parcial.colExcedentes === val("m-kwh") ? -1 : parcial.colExcedentes,
      unidad: ($("m-unidad") as HTMLSelectElement).value as "kWh" | "Wh",
    });
    if (r.ok) aceptarLecturas(r.lecturas, r.cups, r.desde, r.hasta, r.avisos, true, r.excedentes ?? null);
    else mostrarEstado(`<p><strong>Sigue sin cuadrar.</strong> ${esc(r.error)}</p>${ayudaFormato(textoFichero)}`, "error");
  });
}

async function leerArchivo(f: File) {
  mostrarEstado(`<p>Leyendo ${esc(f.name)}…</p>`, "ok");
  try {
    procesar(await leerTexto(f));
  } catch (e) {
    mostrarEstado(`<p>${esc((e as Error).message)}</p>`, "error");
  }
}

input.addEventListener("change", () => input.files?.[0] && leerArchivo(input.files[0]));
for (const ev of ["dragenter", "dragover"]) zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add("is-over"); });
for (const ev of ["dragleave", "drop"]) zona.addEventListener(ev, () => zona.classList.remove("is-over"));
zona.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) leerArchivo(f);
});

// Fichero de ejemplo: el mismo generador que el resto de herramientas.
$("ejemplo").addEventListener("click", () => {
  ponerModo("fichero");
  procesar(ficheroEjemplo());
  $<HTMLInputElement>("p1").value = "4.6";
  $<HTMLInputElement>("p2").value = "4.6";
});

// ---------- Autoconsumo ----------

const chkPlacas = $<HTMLInputElement>("placas");
function mostrarPlacas() {
  if (excedentesFichero && !chkPlacas.checked) chkPlacas.checked = true;
  $("placas-datos").hidden = !chkPlacas.checked;
  const usaFichero = modo === "fichero" && Boolean(excedentesFichero);
  $("placas-manual").hidden = usaFichero;
  const nota = $("placas-fichero");
  nota.hidden = !usaFichero;
  if (usaFichero) nota.textContent = `Usaremos los ${kwh(excedentesFichero!.reduce((a, x) => a + x.kwh, 0))} vertidos que trae tu fichero, ${ficheroMensual ? "repartidos en las horas de sol de cada mes" : "hora a hora"}.`;
}
chkPlacas.addEventListener("change", mostrarPlacas);

/** kWh vertidos hora a hora para el periodo de las lecturas: los del fichero o un reparto solar típico. */
function excedentesPara(desde: string, hasta: string): Lectura[] | null {
  if (!chkPlacas.checked) return null;
  if (modo === "fichero" && excedentesFichero) return excedentesFichero.filter((x) => x.fecha >= desde && x.fecha <= hasta);
  const anual = valor("exc-kwh");
  if (!(anual > 0)) return null;
  return generarExcedentes({ desde, hasta, anualKwh: anual });
}

const chkHoras = $<HTMLInputElement>("dh-si");
chkHoras.addEventListener("change", () => ($("dh-datos").hidden = !chkHoras.checked));

/** Descuento a ciertas horas de tu tarifa: null si no tienes, "error" si los datos no valen. */
function descuentoPropio(): DescuentoHoras | null | "error" {
  if (!selActual.value || !chkHoras.checked) return null;
  const d = { pct: valor("dh-pct") / 100, desde: Number($<HTMLSelectElement>("dh-desde").value), hasta: Number($<HTMLSelectElement>("dh-hasta").value) };
  return d.pct > 0 && d.pct <= 1 && d.hasta > d.desde ? d : "error";
}

selActual.addEventListener("change", () => {
  otra.hidden = selActual.value !== "otra";
  $("dh").hidden = !selActual.value;
  $("placas-otra").hidden = selActual.value !== "otra";
});
$<HTMLInputElement>("habitos").addEventListener("input", (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  $("habitos-v").textContent = v === 0 ? "sin cambios" : `${v > 0 ? "+" : ""}${v} %`;
});

// ---------- Cálculo ----------

function tarifaOtra(): Tarifa | null {
  const v = (id: string) => valor(id);
  const e1 = v("o-e1");
  const p1 = v("o-p1");
  if (!Number.isFinite(e1) || !Number.isFinite(p1)) return null;
  const e2 = Number.isFinite(v("o-e2")) ? v("o-e2") : e1;
  const e3 = Number.isFinite(v("o-e3")) ? v("o-e3") : e1;
  const p2 = Number.isFinite(v("o-p2")) ? v("o-p2") : p1;
  return {
    id: "otra", comercializadora: "Tu tarifa", nombre: "Tu tarifa actual", tipo: e1 === e2 && e2 === e3 ? "fijo" : "periodos",
    potencia: { p1, p2 }, energia: { p1: e1, p2: e2, p3: e3 },
    cuota_fija_mes: Number.isFinite(v("o-cuota")) ? v("o-cuota") : 0,
    permanencia_meses: 0, servicios_obligatorios: [], url_fuente: "", fecha_comprobacion: datos.hoy, comision: false, url_contratar: "",
    origen: "usuario",
    ...(chkPlacas.checked && {
      excedente_eur_kwh: Number.isFinite(v("o-exc")) ? v("o-exc") : null,
      ...($<HTMLInputElement>("o-bv").checked && { bateria_virtual: {}, servicio_mes: v("o-bv-cuota") || 0 }),
    }),
  };
}

/** Recorta las lecturas a los últimos N meses si se ha pedido. */
function recortar(l: Lectura[]): Lectura[] {
  const meses = Number($<HTMLSelectElement>("analisis").value);
  if (!meses) return l;
  const fin = l.reduce((a, x) => (x.fecha > a ? x.fecha : a), l[0].fecha);
  const desde = sumarDias(fin, -Math.round(meses * 30.44) + 1);
  return l.filter((x) => x.fecha >= desde);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  let lecturas: Lectura[];
  let descripcion: string;
  let cobrada: Cobrada | null = null;
  if (modo === "factura") {
    const r = lecturasFactura();
    if ("error" in r) {
      resultado.hidden = false;
      resultado.innerHTML = `<div class="notice notice--error"><p>${esc(r.error)}</p></div>`;
      return;
    }
    const c = facturaCobrada();
    if (c && "error" in c) {
      resultado.hidden = false;
      resultado.innerHTML = `<div class="notice notice--error"><p>${esc(c.error)}</p></div>`;
      return;
    }
    cobrada = c;
    lecturas = r.lecturas;
    descripcion = r.descripcion;
  } else {
    if (!lecturasFichero) return;
    lecturas = recortar(lecturasFichero);
    descripcion = ficheroMensual ? "los kWh de punta, llano y valle de cada mes de tu fichero" : "tu fichero de consumos hora a hora";
    // Lo que se enseña «al año» sale de multiplicar: con pocos meses, la estación pesa mucho.
    const dias = new Set(lecturas.map((l) => l.fecha)).size;
    avisoEstimacion = dias < 330 ? `Estos datos cubren ${dias} días y lo pasamos a un año. Si son solo de invierno o de verano, el ahorro puede salir inflado o quedarse corto. Descarga los últimos 12 meses para un resultado fiable.` : "";
    if (ficheroMensual) {
      avisoEstimacion = `Tu fichero trae totales por mes, sin las horas, y las hemos repartido con un hogar tipo: la PVPC y las indexadas son aproximadas. ${avisoEstimacion}`.trim();
    }
  }
  const habitos = Number($<HTMLInputElement>("habitos").value);
  if (habitos) {
    lecturas = escalarConsumo(lecturas, 1 + habitos / 100);
    descripcion += ` con un ${habitos > 0 ? "+" : ""}${habitos} % de consumo`;
  }

  const p1 = valor("p1");
  const p2 = valor("p2");
  if (!(p1 > 0 && p2 > 0)) return;

  const idActual = selActual.value;
  let tuya: Tarifa | null = null;
  if (idActual === "otra") {
    tuya = tarifaOtra();
    if (!tuya) {
      resultado.hidden = false;
      resultado.innerHTML = `<div class="notice notice--error"><p>Escribe al menos el precio de la energía en punta y el de la potencia P1 de tu tarifa.</p></div>`;
      return;
    }
  }

  const descuento = descuentoPropio();
  if (descuento === "error") {
    resultado.hidden = false;
    resultado.innerHTML = `<div class="notice notice--error"><p>Revisa el descuento a ciertas horas: tiene que ser de entre el 1 y el 100 %, y la hora final, posterior a la inicial.</p></div>`;
    return;
  }

  botonCalcular.disabled = true;
  botonCalcular.textContent = "Calculando…";
  resultado.hidden = false;
  resultado.innerHTML = `<div class="notice"><p>Calculando tu factura con cada tarifa, hora a hora…</p></div>`;

  const desde = lecturas.reduce((a, l) => (l.fecha < a ? l.fecha : a), lecturas[0].fecha);
  const hasta = lecturas.reduce((a, l) => (l.fecha > a ? l.fecha : a), lecturas[0].fecha);
  // Sin precios PVPC o de mercado se sigue adelante sin esas tarifas; sin catálogo no hay nada que comparar.
  const [cat, precios, spot] = await Promise.all([
    cargarCatalogo().catch(() => null),
    cargarRango(desde, hasta).catch(() => ({}) as Record<string, number[]>),
    cargarMercado(desde, hasta).catch((): DatosMercado => ({ spot: {}, ajustes: {} })),
  ]);
  if (!cat) {
    resultado.innerHTML = `<div class="notice notice--error"><p>${SIN_CATALOGO}</p></div>`;
    botonCalcular.disabled = false;
    botonCalcular.textContent = "Ver el ranking de tarifas";
    return;
  }
  const catalogo = (tuya ? [tuya, ...cat.tarifas] : cat.tarifas).map((t) => (descuento && t.id === idActual ? { ...t, descuento_horas: descuento } : t));
  const pvpc = Object.keys(precios).length ? precios : undefined;
  const mercado = Object.keys(spot.spot).length ? spot : undefined;

  const bono = $<HTMLSelectElement>("bono").value;
  const ctx = {
    regulados: cat.regulados,
    festivos,
    pvpc,
    mercado,
    zona: $<HTMLSelectElement>("zona").value as "peninsula" | "canarias" | "ceuta_melilla",
    bonoSocial: bono ? { descuento: Number(bono), limiteAnualKwh: Number($<HTMLSelectElement>("bono-lim").value) } : null,
    excedentes: excedentesPara(desde, hasta),
    bateriaVirtual: $<HTMLInputElement>("bv").checked,
  };
  if (ctx.excedentes?.length) {
    const total = ctx.excedentes.reduce((a, x) => a + x.kwh, 0);
    descripcion += modo === "fichero" && excedentesFichero ? `, ${kwh(total)} de excedentes de tu fichero` : `, unos ${kwh(total)} de excedentes repartidos en las horas de sol`;
    if (ctx.bateriaVirtual) descripcion += " y la batería virtual de las compañías que la tienen";
  }
  const potencias = { p1, p2 };
  const lista = compararTarifas(lecturas, catalogo, potencias, ctx, datos.hoy);
  const extra = { placas: chkPlacas.checked, coche: modo === "factura" && $<HTMLSelectElement>("perfil").value === "coche" };
  let tuFactura = "";
  if (cobrada) {
    const { desde: d, hasta: h } = cobrada;
    const [pvpcF, mercadoF] = await Promise.all([
      cargarRango(d, h).catch(() => ({}) as Record<string, number[]>),
      cargarMercado(d, h).catch((): DatosMercado => ({ spot: {}, ajustes: {} })),
    ]);
    const ctxF = {
      ...ctx,
      pvpc: Object.keys(pvpcF).length ? pvpcF : undefined,
      mercado: Object.keys(mercadoF.spot).length ? mercadoF : undefined,
      excedentes: excedentesPara(d, h),
    };
    const f0 = lista[0].factura;
    const hogar = { anual: (f0.kwh / f0.dias) * 365, ...potencias, ...extra, zona: ctx.zona };
    const barata = compararTarifas(cobrada.lecturas, cat.tarifas, potencias, ctxF, datos.hoy).find((c) => contratable(c.tarifa, hogar));
    if (barata) tuFactura = htmlCobrada(cobrada, barata);
  }
  pintar(tuFactura, lista, idActual, lecturas, potencias, ctx, cat.regulados, catalogo, extra, Boolean(pvpc), descripcion);

  botonCalcular.disabled = false;
  botonCalcular.textContent = "Volver a calcular";
  resultado.scrollIntoView({ block: "start" });
  resultado.focus({ preventScroll: true });
});

function htmlCobrada(c: Cobrada, { tarifa, factura }: Comparacion): string {
  const menos = c.importe - factura.total;
  const comparacion = `Te cobraron ${eur2(c.importe)} y con <strong>${esc(marca(tarifa.comercializadora))} · ${esc(nombrePlan(tarifa.nombre))}</strong>, la más barata que puedes contratar, habrían sido ${eur2(factura.total)}.`;
  return `<div class="res-cab" style="margin-bottom:24px">
      <span class="eyebrow">Tu factura de ${kwh(factura.kwh)} en ${factura.dias} días</span>
      ${menos > 0
        ? `<p class="answer">Te habría costado <strong>${eur2(menos)}</strong> menos</p><p class="lead">${comparacion}</p>`
        : `<p class="answer">Pagaste menos que con <strong>cualquiera de las que se venden hoy</strong></p><p class="lead">${comparacion} ${PAGAS_MENOS}</p>`}
      <p class="caption">Calculada ${c.sinFecha ? "como si fuera de estos últimos días, porque no has puesto la fecha" : `del ${fechaCorta(c.desde)} al ${fechaCorta(c.hasta)}, con los impuestos de esas fechas`}, con el alquiler del contador y sin promociones. Lo que viene debajo es otra cuenta: tu consumo pasado a un año.</p>
    </div>`;
}

/** Lo que te ahorra al año el descuento a ciertas horas de tu tarifa. */
function htmlDescuento(actual: Comparacion | null, lecturas: Lectura[], potencias: { p1: number; p2: number }, ctx: Parameters<typeof calcularFactura>[3]): string {
  const d = actual?.tarifa.descuento_horas;
  if (!actual || !d) return "";
  const f = actual.factura;
  const ahorro = calcularFactura(lecturas, { ...actual.tarifa, descuento_horas: undefined }, potencias, ctx).total - f.total;
  return `<div class="notice" style="margin-bottom:16px"><p><strong>Tu descuento de ${d.desde} a ${d.hasta} h te ahorra unos ${eur((ahorro / f.dias) * 365)} al año.</strong> En esas horas gastas el ${pct(f.kwhConDescuento / Math.max(1, f.kwh))} de tu consumo${modo === "factura" || ficheroMensual ? `, según ${modo === "factura" ? "el perfil que has elegido" : "un hogar tipo"}: con tu fichero de consumos por horas sabríamos el dato real` : ""}. Ya está restado del precio de tu tarifa.</p></div>`;
}

function pintar(
  tuFactura: string,
  lista: Comparacion[],
  idActual: string,
  lecturas: Lectura[],
  potencias: { p1: number; p2: number },
  ctx: Parameters<typeof calcularFactura>[3],
  regulados: Catalogo["regulados"],
  catalogo: Tarifa[],
  extra: { placas: boolean; coche: boolean },
  hayPvpc: boolean,
  descripcion: string,
) {
  const actual = lista.find((c) => c.tarifa.id === idActual) ?? null;
  const f0 = lista[0].factura;
  // La mejor alternativa: la más barata que puedes contratar, con el precio comprobado (las "por revisar" van detrás).
  const hogar = { anual: (f0.kwh / f0.dias) * 365, ...potencias, ...extra, zona: ctx.zona };
  const otras = lista.filter((c) => c.tarifa.id !== idActual);
  const mejor = otras.find((c) => contratable(c.tarifa, hogar)) ?? otras[0] ?? lista[0];
  const anual = (x: number) => (x / f0.dias) * 365;
  const mensual = (x: number) => (x / f0.dias) * 30.4;
  const nombre = (t: Tarifa) => `${esc(marca(t.comercializadora))} · ${esc(nombrePlan(t.nombre))}`;
  const avisoRevisar = mejor.porRevisar && mejor.tarifa.id !== "otra" && mejor.tarifa.tipo !== "pvpc"
    ? `<p class="notice notice--warn small" style="margin-bottom:16px">Ojo: el precio de <strong>${nombre(mejor.tarifa)}</strong> está sin comprobar desde hace días o la oferta ha caducado. Confírmalo antes de contratar.</p>`
    : "";

  let cabecera: string;
  if (actual && mejor.factura.total < actual.factura.total) {
    const ahorro = actual.factura.total - mejor.factura.total;
    cabecera = `<p class="answer">Ahorrarías ${avisoEstimacion ? "unos " : ""}<strong>${eur(anual(ahorro))}</strong> al año</p>
      <p class="lead">Con <strong>${nombre(mejor.tarifa)}</strong> habrías pagado ${eur2(mejor.factura.total)} entre el ${fechaCorta(f0.desde)} y el ${fechaCorta(f0.hasta)}, ${eur2(ahorro)} menos que con tu tarifa (${eur2(actual.factura.total)}).</p>`;
  } else if (actual) {
    cabecera = `<p class="answer">Tu tarifa ya es <strong>la más barata</strong> de las que comparamos</p>
      <p class="lead">Con tu consumo habrías pagado ${eur2(actual.factura.total)} entre el ${fechaCorta(f0.desde)} y el ${fechaCorta(f0.hasta)}. Revisa los extras de abajo: aún puedes ahorrar cambiando hábitos o potencia.</p>`;
  } else {
    cabecera = `<p class="answer">La más barata para ti: <strong>${eur(anual(mejor.factura.total))}</strong> al año</p>
      <p class="lead">Con <strong>${nombre(mejor.tarifa)}</strong> habrías pagado ${eur2(mejor.factura.total)} entre el ${fechaCorta(f0.desde)} y el ${fechaCorta(f0.hasta)} (unos ${eur(mensual(mejor.factura.total))} al mes).</p>`;
  }

  // ---------- Extras con los mismos datos ----------
  const rep = repartoPorPeriodos(lecturas, festivos);
  const picos = picosDeConsumo(lecturas);
  const sobra = potencias.p1 > picos.sugerida + 0.3;
  const tarifaBase = actual?.tarifa ?? mejor.tarifa;
  const base = actual?.factura ?? mejor.factura;
  const pot = tarifaBase.potencia ?? regulados.pvpc_potencia_eur_kw_dia[regulados.pvpc_potencia_eur_kw_dia.length - 1];
  const precioPotencia = pot.p1 + pot.p2;
  let desplazarHtml: string;
  const dh = tarifaBase.descuento_horas;
  if (dh) {
    desplazarHtml = `<p>Con tu descuento, lo barato es de <strong>${dh.desde} a ${dh.hasta} h</strong>: pon a esas horas la lavadora, el lavavajillas o el termo.</p>`;
  } else if (tarifaBase.tipo === "fijo") {
    desplazarHtml = `<p>Con un precio único da igual a qué hora consumas. Si puedes mover consumo a la noche, mira en la tabla las tarifas de 3 periodos o la PVPC.</p>`;
  } else {
    const movido = calcularFactura(desplazarPuntaAValle(lecturas, festivos, 0.1), tarifaBase, potencias, ctx);
    const ahorro = base.total - movido.total;
    desplazarHtml = `<p class="answer" style="font-size:32px"><strong>${eur(anual(ahorro))}</strong> al año</p><p class="muted">Lo que ahorrarías con <strong>${nombre(tarifaBase)}</strong> si pasaras un 10 % del consumo de las horas punta (10–14 h y 18–22 h) a la madrugada.</p>`;
  }

  const desdeFichero = modo === "fichero";
  /** Con las horas reales: el fichero mensual no sirve para los picos ni para la calculadora solar. */
  const conHoras = desdeFichero && !ficheroMensual;
  if (conHoras) {
    const perfil = perfilDesdeLecturas(lecturas);
    guardarPerfil({ ...perfil, precioEnergia: base.energia / Math.max(1, base.kwh), guardado: new Date().toISOString() });
  }

  const extras = `
  <div class="extras grid grid--3">
    <div class="card stack" style="--stack:12px">
      <span class="eyebrow">${desdeFichero ? "Tu reparto por periodos" : "Reparto que hemos supuesto"}</span>
      <h3>¿Cuándo consumes?</h3>
      <div class="reparto" role="img" aria-label="Punta ${pct(rep.porcentaje[1])}, llano ${pct(rep.porcentaje[2])}, valle ${pct(rep.porcentaje[3])}">
        <span class="r-p1" style="width:${rep.porcentaje[1] * 100}%">${rep.porcentaje[1] > 0.12 ? pct(rep.porcentaje[1]) : ""}</span>
        <span class="r-p2" style="width:${rep.porcentaje[2] * 100}%">${rep.porcentaje[2] > 0.12 ? pct(rep.porcentaje[2]) : ""}</span>
        <span class="r-p3" style="width:${rep.porcentaje[3] * 100}%">${rep.porcentaje[3] > 0.12 ? pct(rep.porcentaje[3]) : ""}</span>
      </div>
      <ul class="small">
        <li><strong>Punta:</strong> ${kwh(rep.kwh[1])} (${pct(rep.porcentaje[1])})</li>
        <li><strong>Llano:</strong> ${kwh(rep.kwh[2])} (${pct(rep.porcentaje[2])})</li>
        <li><strong>Valle:</strong> ${kwh(rep.kwh[3])} (${pct(rep.porcentaje[3])})</li>
      </ul>
      <p class="small muted">${rep.porcentaje[3] > 0.55 ? "Consumes mucho en valle: las tarifas de tres periodos te pueden favorecer." : rep.porcentaje[1] > 0.35 ? "Mucho consumo en punta: un precio único o mover consumo a la noche te conviene." : "Reparto equilibrado: compara bien precio único y tres periodos."} <a href="/guias/periodos-2-0td/">Qué son los periodos</a></p>
    </div>
    <div class="card stack" style="--stack:12px">
      <span class="eyebrow">Potencia contratada</span>
      ${conHoras ? `<h3>${sobra ? "Parece que te sobra potencia" : "Tu potencia parece ajustada"}</h3>
      <p>Tu hora de más consumo fue el ${fechaCorta(picos.maximo.fecha)} a las ${String(picos.maximo.hora).padStart(2, "0")}:00, con una media de <strong>${num(picos.maximo.kw, 2)} kW</strong>. Tienes contratados ${num(potencias.p1, 2)} kW.</p>
      ${sobra ? `<p>Podrías mirar bajar a unos <strong>${num(picos.sugerida, 1)} kW</strong>, lo que ahorraría unos <strong>${eur((potencias.p1 - picos.sugerida) * precioPotencia * 365 * 1.27)}</strong> al año en el término de potencia.</p>` : ""}
      <p class="small muted">El fichero da la media de cada hora; los picos de unos segundos son mayores. Por eso dejamos un 30 % de margen. <a href="/guias/potencia-contratada/">Cómo saber si te sobra potencia</a></p>`
      : `<h3>Cada kW cuesta unos ${eur(precioPotencia * 365 * 1.27)} al año</h3><p>Con tu fichero de consumos por horas te diríamos si te sobra potencia. <a href="/guias/descargar-consumo-datadis/">Cómo descargarlo</a></p>`}
    </div>
    <div class="card stack" style="--stack:12px">
      <span class="eyebrow">${dh ? "Mover consumo a tus horas con descuento" : "Mover consumo a la noche"}</span>
      <h3>Si cambias de hora la lavadora…</h3>
      ${desplazarHtml}
    </div>
  </div>
  <div class="card card--roomy solar-cta" style="margin-top:24px">
    <div>
      <span class="eyebrow eyebrow--violet">Placas solares</span>
      <h3 style="margin-top:8px">¿Te compensan las placas con este consumo?</h3>
      <p class="muted" style="margin-top:8px">${conHoras ? `Hemos guardado tu perfil de consumo <strong>solo en este navegador</strong> para que la calculadora lo use hora a hora.` : "Con tu fichero de consumos por horas el cálculo solar es mucho más preciso."}</p>
    </div>
    <a class="btn" href="/placas-solares/${conHoras ? "?consumo=fichero" : ""}">Calcular mis placas</a>
  </div>`;

  resultado.innerHTML = `${tuFactura}
    <div class="res-cab">
      <span class="eyebrow">Resultado</span>
      ${cabecera}
      ${avisoEstimacion ? `<div class="notice notice--warn" style="margin-bottom:16px"><p><strong>Ojo, es una estimación.</strong> ${esc(avisoEstimacion)}</p></div>` : ""}
      ${htmlDescuento(actual, lecturas, potencias, ctx)}
      ${avisoRevisar}
      <p class="btn-row" style="margin:4px 0 12px"><button type="button" class="btn btn--ghost btn--small" id="compartir-res">Compartir el resultado</button><span class="caption" id="compartir-estado" aria-live="polite"></span></p>
      <p class="caption">Calculado con ${esc(descripcion)}, los precios de cada tarifa sin impuestos ni promociones y los impuestos vigentes cada día. ${ctx.bonoSocial ? "Con el descuento del bono social en la PVPC (las demás tarifas no lo tienen). " : ""}${ctx.zona === "canarias" ? "Con IGIC de Canarias. " : ctx.zona === "ceuta_melilla" ? "Con IPSI de Ceuta y Melilla. " : ""}Es una estimación, no una oferta vinculante. ${hayPvpc ? "" : "<strong>No hemos podido traer los precios PVPC, así que la tarifa regulada no aparece.</strong>"} ${ctx.mercado ? "" : "<strong>No hemos podido traer el precio del mercado, así que las tarifas indexadas no aparecen.</strong>"} <a href="/como-funciona/">Cómo lo calculamos</a></p>
    </div>
    <h2 class="res-h2">Ranking de ${lista.length} tarifas para tu consumo</h2>
    <p class="muted">Ordenadas por lo que habrías pagado. Filtra, reordena por columnas o abre el detalle de cada una.</p>
    <div id="ranking"></div>
    <h2 class="res-h2">Lo que dice ${desdeFichero ? "tu fichero" : "tu consumo"}</h2>
    ${extras}`;

  const ahorroAnual = actual && mejor.factura.total < actual.factura.total ? anual(actual.factura.total - mejor.factura.total) : 0;
  const textoCompartir = ahorroAnual > 0
    ? `He comparado ${lista.length} tarifas de luz con mi consumo real y podría ahorrar ${eur(ahorroAnual)} al año. Compara la tuya gratis:`
    : `He comparado ${lista.length} tarifas de luz con mi consumo real, gratis y sin registro. Compara la tuya:`;
  $("compartir-res").addEventListener("click", () => compartir(textoCompartir, `${location.origin}/comparador/`, $("compartir-estado")));

  montarRanking($("ranking"), { lecturas, potencias, ctx, tarifas: catalogo, hoy: datos.hoy, idActual: actual ? idActual : null, lista, ...extra });
}

ponerModo("fichero");
adelantarDatos();

// Fichero cargado antes en esta sesión (analizador, calculador…): se ofrece reutilizarlo.
const previo = ficheroDeSesion();
if (previo) {
  estado.innerHTML = `<div class="notice"><p>Ya cargaste ${previo.ejemplo ? "el fichero de ejemplo" : "un fichero"} en esta sesión (${fechaCorta(previo.desde)} – ${fechaCorta(previo.hasta)}).</p><p><button type="button" class="btn btn--small" id="usar-previo">Usar ese fichero</button></p></div>`;
  $("usar-previo").addEventListener("click", () => aceptarLecturas(previo.lecturas, previo.cups, previo.desde, previo.hasta, previo.avisos, false));
}

// Datos que llegan del lector de facturas (/entender-factura-luz/): modo factura ya relleno.
try {
  const f = JSON.parse(sessionStorage.getItem("lst-factura-leida") ?? "null") as {
    kwh: { p1: number; p2: number; p3: number }; dias: number; desde?: string; total?: number; potencia: { p1: number; p2: number };
    precioEnergia?: { p1?: number; p2?: number; p3?: number }; precioPotencia?: { p1?: number; p2?: number }; pvpc?: boolean; servicios?: number;
  } | null;
  if (f && location.hash === "#factura") {
    sessionStorage.removeItem("lst-factura-leida");
    ponerModo("factura");
    const porPeriodos = document.querySelector<HTMLInputElement>('input[name=fact-dato][value="periodos"]')!;
    porPeriodos.checked = true;
    porPeriodos.dispatchEvent(new Event("change", { bubbles: true }));
    const poner = (id: string, v: number | undefined) => {
      if (v !== undefined && Number.isFinite(v)) $<HTMLInputElement>(id).value = String(+v.toFixed(6));
    };
    poner("fp-p1", f.kwh.p1);
    poner("fp-p2", f.kwh.p2);
    poner("fp-p3", f.kwh.p3);
    poner("fp-dias", f.dias);
    ponerFecha("fp-desde", f.desde);
    poner("fp-total", f.total);
    poner("p1", f.potencia.p1);
    poner("p2", f.potencia.p2);
    if (f.pvpc) selActual.value = "pvpc";
    else if (f.precioEnergia?.p1 && f.precioPotencia?.p1) {
      selActual.value = "otra";
      poner("o-e1", f.precioEnergia.p1);
      poner("o-e2", f.precioEnergia.p2 ?? f.precioEnergia.p1);
      poner("o-e3", f.precioEnergia.p3 ?? f.precioEnergia.p1);
      poner("o-p1", f.precioPotencia.p1);
      poner("o-p2", f.precioPotencia.p2 ?? f.precioPotencia.p1);
      // Servicios de la factura, pasados a €/mes.
      if (f.servicios) poner("o-cuota", (f.servicios / f.dias) * 30.4);
    }
    selActual.dispatchEvent(new Event("change"));
    $("panel-factura").insertAdjacentHTML("afterbegin", `<div class="notice"><p><strong>Hemos rellenado el comparador con los datos de tu factura.</strong> Revísalos y pulsa comparar.</p></div>`);
  }
} catch {
  // Sin almacenamiento de sesión: el comparador funciona igual, solo que vacío.
}

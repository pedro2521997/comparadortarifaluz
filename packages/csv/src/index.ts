// Lector de ficheros de consumo horario (Datadis y distribuidoras).
// Se ejecuta en el navegador: el fichero nunca sale del ordenador del usuario.
//
// Detecta automáticamente: separador (; , tab), columnas (CUPS, fecha, hora, kWh), coma decimal,
// convención de hora (1–24 de Datadis o 0–23), cuartohorario, Wh frente a kWh y las horas
// 23/25 de los cambios de horario. Si no reconoce el formato, devuelve las columnas para que
// el usuario indique cuál es cada una. Nunca falla en silencio.

export interface Lectura {
  fecha: string;
  hora: number;
  kwh: number;
}

export interface Mapeo {
  separador: string;
  filaCabecera: number;
  colFecha: number;
  /** -1 si la hora va dentro de la columna de fecha */
  colHora: number;
  colKwh: number;
  colCups: number;
  unidad: "kWh" | "Wh";
  /** Autoconsumo: columna de energía vertida a la red (AS_kWh de Datadis); -1 o ausente si no hay */
  colExcedentes?: number;
}

/** Un mes del fichero mensual de Datadis: solo totales por periodo, sin horas. */
export interface MesConsumo {
  /** aaaa-mm */
  mes: string;
  /** kWh en punta (1), llano (2) y valle (3) */
  kwh: Record<1 | 2 | 3, number>;
  /** kWh vertidos a la red (autoconsumo) */
  vertida: number;
}

export type Resultado =
  | {
      ok: true;
      lecturas: Lectura[];
      /** Autoconsumo: kWh vertidos a la red por hora, si el fichero los trae y no son todo ceros */
      excedentes?: Lectura[];
      cups: string | null;
      desde: string;
      hasta: string;
      mapeo: Mapeo;
      avisos: string[];
    }
  | {
      ok: false;
      /** Motivo legible para el usuario */
      error: string;
      /** Si se pudo leer la tabla, cabecera y filas de muestra para el mapeo manual */
      cabecera?: string[];
      muestra?: string[][];
      mapeoParcial?: Partial<Mapeo>;
      /** Si es el consumo mensual de Datadis: los totales de cada mes, para quien pueda usarlos sin las horas */
      mensual?: MesConsumo[];
    };

/**
 * Bytes del fichero → texto. Excel y Numbers pueden guardar el CSV en UTF-16 o en Windows-1252. También llegan libros
 * de Excel y ZIP sin descomprimir: esos lanzan un Error que dice qué hacer.
 */
export function decodificar(datos: ArrayBuffer | Uint8Array): string {
  const b = datos instanceof Uint8Array ? datos : new Uint8Array(datos);
  const empieza = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (empieza(0x50, 0x4b) || empieza(0xd0, 0xcf, 0x11, 0xe0)) {
    throw new Error("Es un ZIP o una hoja de cálculo (Excel o Numbers), no un CSV. Si es un ZIP, descomprímelo; si es una hoja de cálculo, ábrela y expórtala como CSV.");
  }
  if (empieza(0x25, 0x50, 0x44, 0x46)) throw new Error("Es un PDF, no un CSV. Descarga el consumo horario en formato CSV.");
  if (empieza(0xff, 0xfe)) return new TextDecoder("utf-16le").decode(b);
  if (empieza(0xfe, 0xff)) return new TextDecoder("utf-16be").decode(b);
  // UTF-16 sin marca: con letras y cifras, uno de cada dos bytes es cero.
  const inicio = b.subarray(0, 200);
  const ceros = [0, 0];
  inicio.forEach((v, i) => v === 0 && ceros[i % 2]++);
  if (Math.max(...ceros) > inicio.length / 4) return new TextDecoder(ceros[1] > ceros[0] ? "utf-16le" : "utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

/** Primeras líneas del fichero con los CUPS tapados, para que el usuario nos las pueda mandar. */
export function primerasLineas(texto: string, n = 4): string {
  return lineas(texto).slice(0, n).map((l) => l.replace(/ES\d{4}[\dA-Z]{10,18}/gi, "ES…").slice(0, 300)).join("\n");
}

const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/["']/g, "").trim();

export function detectarSeparador(linea: string): string {
  const cuenta = (c: string) => linea.split(c).length - 1;
  const opciones = [";", "\t", ","].map((c) => [c, cuenta(c)] as const);
  opciones.sort((a, b) => b[1] - a[1]);
  return opciones[0][1] > 0 ? opciones[0][0] : ";";
}

/** Divide una línea respetando comillas dobles. */
export function dividir(linea: string, sep: string): string[] {
  const out: string[] = [];
  let actual = "";
  let comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') {
      if (comillas && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else comillas = !comillas;
    } else if (c === sep && !comillas) {
      out.push(actual.trim());
      actual = "";
    } else actual += c;
  }
  out.push(actual.trim());
  return out;
}

/** "0,123" · "0.123" · "1.234,5" · "1,234.5" → número */
export function numero(s: string): number {
  let t = s.replace(/\s/g, "").replace(/"/g, "").replace(/k?wh$/i, "");
  if (t === "") return NaN;
  const coma = t.lastIndexOf(",");
  const punto = t.lastIndexOf(".");
  if (coma >= 0 && punto >= 0) {
    t = coma > punto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (coma >= 0) {
    t = t.replace(",", ".");
  }
  return Number(t);
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/**
 * Fecha en formatos dd/mm/aaaa, aaaa/mm/dd, aaaa-mm-dd, dd-mm-aaaa, aaaammdd y 5-ene-2026 (con o sin hora detrás).
 * `mesPrimero`: mm/dd/aaaa, como la guardan Excel y Numbers en un ordenador en inglés.
 */
export function fechaISO(s: string, mesPrimero = false): string | null {
  const t = s.trim().replace(/"/g, "");
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return mesPrimero ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})(?!\d)/);
  if (m) return mesPrimero ? iso(2000 + +m[3], +m[1], +m[2]) : iso(2000 + +m[3], +m[2], +m[1]);
  m = t.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = normalizar(t).match(/^(\d{1,2})[-/. ]([a-z]{3})[a-z]*\.?[-/. ](\d{4}|\d{2})(?!\d)/);
  if (m) return iso(2000 + (+m[3] % 100), MESES.indexOf(m[2]) + 1, +m[1]);
  return null;
}

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** ¿Las fechas van en mm/dd? Solo si alguna no puede ser dd/mm y ninguna lo es con seguridad. */
function esMesPrimero(fechas: string[]): boolean {
  let prueba = false;
  for (const f of fechas) {
    const m = f.replace(/"/g, "").trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2}/);
    if (!m) continue;
    if (+m[1] > 12) return false;
    if (+m[2] > 12) prueba = true;
  }
  return prueba;
}

/** Hora como número decimal: "01:00" → 1, "1" → 1, "00:15" → 0.25, "2024/01/01 13:00" → 13, "1:00 PM" → 13, "00:00 - 01:00" → 0. */
export function horaDecimal(s: string): number | null {
  const t = s.replace(/"/g, "").replace(/\s+/g, " ").trim();
  const m =
    t.match(/\d[-/.]\d{1,2}[-/.]\d{2,4}[ T]+(\d{1,2})(?::(\d{2}))?(?::\d{2})?(?: ?([ap])\.? ?m)?/i) ??
    t.match(/^h?(\d{1,2})(?::(\d{2}))?(?::\d{2})?(?: ?([ap])\.? ?m\.?| ?h(?:oras?)?\.?)?(?: ?(?:-|–|a) ?.*)?$/i);
  if (!m) return null;
  const h = m[3] ? (+m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0) : +m[1];
  return h + (m[2] ? +m[2] / 60 : 0);
}

const PISTAS = {
  cups: ["cups"],
  fecha: ["fecha", "date", "data", "dia", "day"],
  hora: ["hora", "hour", "time", "periodo horario"],
  kwh: ["consumo", "ae_kwh", "kwh", "energia activa", "energia", "ae", "valor", "consumption"],
};

const DESCARTAR_KWH = ["metodo", "real", "estimad", "generacion", "excedent", "as_", "reactiva", "export", "surplus", "generation", "autocons", "selfcons"];

export function detectarColumnas(cabecera: string[]): Partial<Mapeo> {
  const norm = cabecera.map(normalizar);
  const buscar = (pistas: string[], excluir: (c: string) => boolean = () => false) => {
    for (const p of pistas) {
      const i = norm.findIndex((c) => (c === p || c.includes(p)) && !excluir(c));
      if (i >= 0) return i;
    }
    return -1;
  };
  const colCups = buscar(PISTAS.cups);
  const colFecha = buscar(PISTAS.fecha, (c) => c.includes("hora") && !c.includes("fecha"));
  let colHora = buscar(PISTAS.hora, (c) => c.includes("fecha"));
  const colKwh = buscar(PISTAS.kwh, (c) => DESCARTAR_KWH.some((d) => c.includes(d)) || c === norm[colFecha]);
  // Energía vertida (autoconsumo): «AS_kWh» en Datadis, «excedentes», «energía vertida», «exportada»…
  const colExcedentes = norm.findIndex((c, i) => i !== colKwh && (/^as(_|\s|$)/.test(c) || /excedent|vertid|export|saliente|surplus/.test(c)) && !/autocons|generad|reactiva/.test(c));
  if (colHora === colFecha) colHora = -1;
  const unidad: "kWh" | "Wh" =
    colKwh >= 0 && /(^|[^k])wh/.test(norm[colKwh]) && !norm[colKwh].includes("kwh") ? "Wh" : "kWh";
  return { colCups, colFecha, colHora, colKwh, unidad, colExcedentes };
}

function lineas(texto: string): string[] {
  const ls = texto.replace(/^﻿/, "").split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  // Hojas de cálculo que guardan cada línea en una sola celda: "CUPS;Fecha;Hora;…" entre comillas.
  const unaCelda = (l: string) => /^"(?:[^"]|"")*[;\t,](?:[^"]|"")*"[;,\t]*$/.test(l);
  return ls.every(unaCelda) ? ls.map((l) => l.slice(1, l.lastIndexOf('"')).replace(/""/g, '"')) : ls;
}

/** Busca la fila de cabecera: la primera de las 10 primeras con letras y separador. */
function filaCabecera(ls: string[], sep: string): number {
  for (let i = 0; i < Math.min(10, ls.length); i++) {
    const celdas = dividir(ls[i], sep);
    if (celdas.length >= 2 && celdas.some((c) => /[a-zA-Z]{3,}/.test(c)) && celdas.some((c) => fechaISO(c) === null)) {
      const det = detectarColumnas(celdas);
      if ((det.colFecha ?? -1) >= 0 || (det.colKwh ?? -1) >= 0) return i;
    }
  }
  return 0;
}

/** "2026/01", "01/2026" o "ene-26" → "2026-01". Una fecha con día no es un mes. */
function mesISO(s: string): string | null {
  const t = normalizar(s);
  let m = t.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], 1)?.slice(0, 7) ?? null;
  m = t.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return iso(+m[2], +m[1], 1)?.slice(0, 7) ?? null;
  m = t.match(/^([a-z]{3})[a-z]*\.?[-/. ](\d{4}|\d{2})$/);
  return m ? (iso(2000 + (+m[2] % 100), MESES.indexOf(m[1]) + 1, 1)?.slice(0, 7) ?? null) : null;
}

/** Consumo mensual de Datadis (CUPS;Fecha;Valle;Llano;Punta;Energia_vertida_kWh;…). Null si no es ese fichero. */
function leerMensual(cabecera: string[], filas: string[][]): MesConsumo[] | null {
  const norm = cabecera.map(normalizar);
  const [fecha, punta, llano, valle, vertida] = ["fecha", "punta", "llano", "valle", "vertida"].map((p) => norm.findIndex((c) => c.includes(p)));
  if ([fecha, punta, llano, valle].some((i) => i < 0)) return null;
  const meses = new Map<string, MesConsumo>();
  for (const c of filas) {
    const mes = mesISO(c[fecha] ?? "");
    if (!mes) continue;
    const v = (i: number) => Math.max(0, numero(c[i] ?? "") || 0);
    const kwh = { 1: v(punta), 2: v(llano), 3: v(valle) };
    if (!(kwh[1] + kwh[2] + kwh[3] > 0)) continue; // mes sin datos
    const m = meses.get(mes) ?? { mes, kwh: { 1: 0, 2: 0, 3: 0 }, vertida: 0 };
    for (const p of [1, 2, 3] as const) m.kwh[p] += kwh[p];
    m.vertida += v(vertida);
    meses.set(mes, m);
  }
  return meses.size ? [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)) : null;
}

/** Lee el fichero detectando el formato. */
export function leerConsumos(texto: string): Resultado {
  const ls = lineas(texto);
  if (ls.length < 2) return { ok: false, error: "El fichero está vacío o solo tiene una línea." };
  const sep = detectarSeparador(ls.slice(0, 5).join("\n"));
  const fila = filaCabecera(ls, sep);
  const cabecera = dividir(ls[fila], sep);
  const mensual = leerMensual(cabecera, ls.slice(fila + 1).map((l) => dividir(l, sep)));
  if (mensual) {
    return { ok: false, error: "Es el consumo mensual de Datadis, con un total por mes, y aquí hace falta el de cada hora. En Datadis, elige el consumo horario y vuelve a descargar el CSV.", mensual };
  }
  const det = detectarColumnas(cabecera);
  const muestra = ls.slice(fila + 1, fila + 6).map((l) => dividir(l, sep));
  const mapeo: Mapeo = {
    separador: sep,
    filaCabecera: fila,
    colFecha: det.colFecha ?? -1,
    colHora: det.colHora ?? -1,
    colKwh: det.colKwh ?? -1,
    colCups: det.colCups ?? -1,
    unidad: det.unidad ?? "kWh",
    colExcedentes: det.colExcedentes ?? -1,
  };
  if (mapeo.colFecha < 0 || mapeo.colKwh < 0) {
    return {
      ok: false,
      error: "No reconocemos las columnas de este fichero. Indica cuál es la fecha, la hora y el consumo.",
      cabecera,
      muestra,
      mapeoParcial: mapeo,
    };
  }
  const r = leerConMapeo(texto, mapeo);
  if (!r.ok) return { ...r, cabecera, muestra, mapeoParcial: mapeo };
  return r;
}

/** Lee el fichero con un mapeo de columnas conocido (automático o indicado por el usuario). */
export function leerConMapeo(texto: string, mapeo: Mapeo): Resultado {
  const ls = lineas(texto).slice(mapeo.filaCabecera + 1);
  const avisos: string[] = [];
  let cups: string | null = null;
  let descartadas = 0;

  // 1. Filas crudas: fecha + hora decimal + kWh
  const crudas: { fecha: string; h: number; kwh: number; exc: number }[] = [];
  const colExc = mapeo.colExcedentes ?? -1;
  const filas = ls.map((l) => dividir(l, mapeo.separador));
  const mesPrimero = esMesPrimero(filas.map((c) => c[mapeo.colFecha] ?? ""));
  for (const c of filas) {
    const fecha = fechaISO(c[mapeo.colFecha] ?? "", mesPrimero);
    const h = mapeo.colHora >= 0 ? horaDecimal(c[mapeo.colHora] ?? "") : horaDecimal(c[mapeo.colFecha] ?? "");
    let kwh = numero(c[mapeo.colKwh] ?? "");
    if (!fecha || h === null || !Number.isFinite(kwh)) {
      descartadas++;
      continue;
    }
    if (mapeo.unidad === "Wh") kwh /= 1000;
    if (kwh < 0) {
      descartadas++;
      continue;
    }
    if (cups === null && mapeo.colCups >= 0 && c[mapeo.colCups]) cups = c[mapeo.colCups].replace(/"/g, "");
    let exc = colExc >= 0 ? numero(c[colExc] ?? "") : 0;
    if (!Number.isFinite(exc) || exc < 0) exc = 0;
    if (mapeo.unidad === "Wh") exc /= 1000;
    crudas.push({ fecha, h, kwh, exc });
  }
  if (crudas.length === 0) {
    return { ok: false, error: porQueNoSeLee(filas, mapeo, mesPrimero) };
  }
  if (descartadas > 0) avisos.push(`Se han ignorado ${descartadas} filas que no tenían fecha, hora o consumo válidos.`);

  // 2. Convención de hora: si aparece la hora 0 y nunca la 24, la hora es la de inicio (0–23);
  //    si no, es la de fin, como en Datadis (1–24, y 25 el día del cambio de octubre).
  const cuartohoraria = crudas.some((r) => r.h % 1 !== 0);
  const hayCero = crudas.some((r) => r.h === 0);
  const hayVeinticuatro = crudas.some((r) => r.h >= 24);
  const inicio = cuartohoraria ? hayCero : hayCero && !hayVeinticuatro;
  if (cuartohoraria) avisos.push("El fichero es cuartohorario; se ha agrupado por horas.");

  // 3. Índice de hora dentro del día (0..n-1) y agregación
  const porDia = new Map<string, Map<number, number>>();
  const excPorDia = new Map<string, Map<number, number>>();
  for (const r of crudas) {
    let idx = cuartohoraria
      ? Math.floor(inicio ? r.h : r.h - 0.25)
      : inicio ? r.h : r.h - 1;
    if (idx < 0) idx = 0;
    const dia = porDia.get(r.fecha) ?? new Map<number, number>();
    dia.set(idx, (dia.get(idx) ?? 0) + r.kwh);
    porDia.set(r.fecha, dia);
    if (r.exc > 0) {
      const de = excPorDia.get(r.fecha) ?? new Map<number, number>();
      de.set(idx, (de.get(idx) ?? 0) + r.exc);
      excPorDia.set(r.fecha, de);
    }
  }

  // 4. Índice → hora de reloj, con los días de 23 y 25 horas
  const lecturas: Lectura[] = [];
  const excedentes: Lectura[] = [];
  let dias25 = 0;
  let dias23 = 0;
  for (const [fecha, horas] of [...porDia.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const max = Math.max(...horas.keys());
    const largo = max >= 24;
    const corto = esDiaCorto(fecha) && max <= 22;
    if (largo) dias25++;
    if (corto) dias23++;
    for (const [idx, kwh] of [...horas.entries()].sort((a, b) => a[0] - b[0])) {
      let hora = idx;
      if (largo) hora = idx <= 2 ? idx : idx - 1; // se repite la hora de 2 a 3
      else if (corto) hora = idx < 2 ? idx : idx + 1; // no existe la hora de 2 a 3
      lecturas.push({ fecha, hora: Math.min(hora, 23), kwh: Math.round(kwh * 1e6) / 1e6 });
      const e = excPorDia.get(fecha)?.get(idx);
      if (e) excedentes.push({ fecha, hora: Math.min(hora, 23), kwh: Math.round(e * 1e6) / 1e6 });
    }
  }
  if (dias25) avisos.push("Se ha tenido en cuenta la hora 25 del cambio de horario de octubre.");
  if (dias23) avisos.push("Se ha tenido en cuenta el día de 23 horas del cambio de horario de marzo.");

  const fechas = [...porDia.keys()].sort();
  const totalExc = excedentes.reduce((a, x) => a + x.kwh, 0);
  if (totalExc > 0) avisos.push(`El fichero trae ${Math.round(totalExc)} kWh vertidos a la red (autoconsumo): se compensarán en cada tarifa.`);
  return { ok: true, lecturas, ...(totalExc > 0 ? { excedentes } : {}), cups, desde: fechas[0], hasta: fechas[fechas.length - 1], mapeo, avisos };
}

/** Qué dato falla cuando no se lee ninguna fila, con el valor de la primera. */
function porQueNoSeLee(filas: string[][], mapeo: Mapeo, mesPrimero: boolean): string {
  const celda = (col: number) => filas[0]?.[col] ?? "";
  const alguna = (col: number, vale: (s: string) => boolean) => filas.some((c) => vale(c[col] ?? ""));
  if (!alguna(mapeo.colFecha, (s) => fechaISO(s, mesPrimero) !== null)) return `En la columna de la fecha pone «${celda(mapeo.colFecha)}» y no lo entendemos como una fecha.`;
  if (!alguna(mapeo.colHora >= 0 ? mapeo.colHora : mapeo.colFecha, (s) => horaDecimal(s) !== null)) {
    return mapeo.colHora >= 0
      ? `En la columna de la hora pone «${celda(mapeo.colHora)}» y no lo entendemos como una hora.`
      : "Las fechas no llevan hora. Si el fichero tiene una columna con la hora, elígela; si no la tiene, es un consumo por días o por meses: descarga el consumo horario.";
  }
  if (!alguna(mapeo.colKwh, (s) => Number.isFinite(numero(s)))) return `En la columna del consumo pone «${celda(mapeo.colKwh)}» y no es un número.`;
  return "No hemos podido leer ninguna fila con fecha, hora y consumo válidos.";
}

/** Último domingo de marzo: día de 23 horas en España peninsular. */
function esDiaCorto(fecha: string): boolean {
  const [y, m, d] = fecha.split("-").map(Number);
  if (m !== 3 || d < 25) return false;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

/** Oculta el CUPS salvo los 4 primeros y 4 últimos caracteres. */
export function ocultarCups(cups: string): string {
  return cups.length > 10 ? `${cups.slice(0, 4)}…${cups.slice(-4)}` : cups;
}

// Bloque completo de precios de un día (resumen + mejores horas + gráfico).
// Se genera en el build y se regenera en el navegador si el dato del build ya no es el del día.

import { graficoBarras, graficoHoras, mejoresHoras, resumen, mediaHogar } from "./grafico";
import { forma, esFinDeSemanaOFestivo } from "@lst/tarifa";
import festivosJson from "../../../../data/festivos.json";
import { ekwh, hh, fechaCorta, fechaLarga } from "./formato";

/** "0,123" + unidad pequeña, para que el valor no se parta en el móvil. */
const v = (p: number) => `${ekwh(p).replace(" €/kWh", "")}<small> €/kWh</small>`;

/** `mejores`: el bloque «Las mejores horas para…», solo en hoy y mañana (en ayer y en el archivo ya no sirve para planificar). */
export function bloquePrecios(fecha: string, precios: (number | null)[], ahora: number | null = null, mejores = true): string {
  const r = resumen(precios);
  const finde = esFinDeSemanaOFestivo(fecha, new Set(festivosJson.fechas));
  const hogar = mediaHogar(precios, forma("estandar", finde));
  const precioAhora = ahora !== null ? precios[ahora] : null;
  const statAhora =
    precioAhora != null
      ? `<div class="stat"><span class="stat__label">Ahora (${hh(ahora!)})</span><span class="stat__value">${v(precioAhora)}</span><span class="stat__sub">${precioAhora < r.media ? "Por debajo de la media del día" : "Por encima de la media del día"}</span></div>`
      : "";
  return `
<div class="grid grid--4 stats">
  ${statAhora}
  <div class="stat"><span class="stat__label">Hora más barata</span><span class="stat__value">${hh(r.min.h)}</span><span class="stat__sub num">${ekwh(r.min.p)}</span></div>
  <div class="stat"><span class="stat__label">Hora más cara</span><span class="stat__value">${hh(r.max.h)}</span><span class="stat__sub num">${ekwh(r.max.p)}</span></div>
  <div class="stat"><span class="stat__label">Media del día</span><span class="stat__value">${v(r.media)}</span><span class="stat__sub" title="Media ponderada con el consumo de un hogar tipo, que gasta más por la tarde-noche">Para un hogar tipo: ${ekwh(hogar)}</span></div>
</div>
${mejores ? `<h2 class="h-sec">Las horas más baratas para cada cosa</h2>
${mejoresHoras(precios)}` : ""}
<h2 class="h-sec">Precio de la luz hora a hora</h2>
${graficoBarras(precios, { ahora })}
<p class="leyenda"><span><span class="pill pill--barata">barata</span> tercio más barato del día</span><span><span class="pill">normal</span></span><span><span class="pill pill--cara">cara</span> tercio más caro</span></p>
${graficoHoras(precios, ahora)}
<p class="fuente"><span>PVPC 2.0TD del ${fechaLarga(fecha)}, peajes y cargos incluidos, sin impuestos.</span><span>Fuente: <a href="https://www.ree.es/es/apidatos" rel="noopener">Red Eléctrica (REData)</a></span></p>`;
}

export function bloqueNoPublicado(fecha: string, manana: boolean): string {
  return `<div class="notice notice--warn" role="status">
<p><strong>Aún no publicado.</strong> Red Eléctrica todavía no ha publicado el precio del ${fechaLarga(fecha)}.</p>
${manana ? "<p>El precio de mañana se publica cada tarde, normalmente a partir de las 20:15. Vuelve a mirar más tarde.</p>" : "<p>Puede ser un fallo temporal de la fuente. No mostramos datos de otro día como si fueran de hoy.</p>"}
<p><a href="${manana ? "/precio-luz-hoy/" : "/precio-luz/"}">${manana ? "Ver el precio de hoy" : "Ver el archivo de precios"}</a></p>
</div>`;
}

/** Marca del bloque de previsión: el Worker lo cambia por el precio oficial en cuanto lo tiene. */
export const PREVISION_INI = "<!--prevision-->";
export const PREVISION_FIN = "<!--/prevision-->";

/** Previsión de mañana por horas mientras no hay precio oficial. `base`: días de los que sale la media. */
export function bloquePrevision(fecha: string, precios: number[], base: string[]): string {
  const r = resumen(precios);
  return `${PREVISION_INI}
<div class="grid grid--3 stats">
  <div class="stat"><span class="stat__label">Media prevista</span><span class="stat__value">${v(r.media)}</span><span class="stat__sub">Previsión, no es el precio oficial</span></div>
  <div class="stat"><span class="stat__label">Hora más barata prevista</span><span class="stat__value">${hh(r.min.h)}</span><span class="stat__sub num">unos ${ekwh(r.min.p)}</span></div>
  <div class="stat"><span class="stat__label">Hora más cara prevista</span><span class="stat__value">${hh(r.max.h)}</span><span class="stat__sub num">unos ${ekwh(r.max.p)}</span></div>
</div>
<div class="notice"><p><strong>Es una previsión.</strong> Red Eléctrica publica el precio oficial del ${fechaLarga(fecha)} hacia las 20:15 de la tarde anterior, y aquí se cambia solo en cuanto sale.</p></div>
<h2 class="h-sec">Horas que se esperan más baratas</h2>
${mejoresHoras(precios)}
<h2 class="h-sec">Previsión hora a hora</h2>
${graficoBarras(precios)}
<p class="leyenda"><span><span class="pill pill--barata">barata</span> tercio más barato del día</span><span><span class="pill">normal</span></span><span><span class="pill pill--cara">cara</span> tercio más caro</span></p>
${graficoHoras(precios)}
<p class="fuente"><span>Cómo se calcula: media, hora a hora, del PVPC de los tres últimos ${esFinDeSemanaOFestivo(fecha, new Set(festivosJson.fechas)) ? "días de fin de semana o festivos" : "días laborables"} (${base.map((f) => fechaCorta(f).slice(0, 5)).join(", ")}). En el último año habría acertado 8 de cada 10 horas baratas, con un error medio del 7 % en el precio del día. Sin impuestos.</span><span>Datos: <a href="https://www.ree.es/es/apidatos" rel="noopener">Red Eléctrica (REData)</a></span></p>
${PREVISION_FIN}`;
}

/** Entradilla de «mañana» con el precio oficial, cuando sustituye a la previsión. */
export function leadManana(precios: (number | null)[]): string {
  const r = resumen(precios);
  return `Mañana la luz PVPC cuesta de media ${ekwh(r.media)}. La hora más barata es a las ${hh(r.min.h)} (${ekwh(r.min.p)}) y la más cara, a las ${hh(r.max.h)} (${ekwh(r.max.p)}).`;
}

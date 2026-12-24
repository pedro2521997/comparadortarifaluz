// Recuadro con el precio de la luz para insertar en otras webs: GET /widget/precio-luz (instrucciones en /insertar/).
// Lo hace el Worker con los precios guardados, así siempre es el día de hoy. Sin JavaScript, sin cookies y sin terceros.
import { ekwh, fechaLarga, franja } from "../../web/src/lib/formato";
import { mejorFranja, niveles, resumen } from "../../web/src/lib/grafico";

type Precios = (number | null)[];
const COLOR = { barata: "#0fbf6a", normal: "#e0a526", cara: "#d64545" } as const;
const mayus = (t: string) => t[0]!.toUpperCase() + t.slice(1);

export function widgetPrecio(fecha: string, precios: Precios | null, hora: number, oscuro = false): string {
  const c = oscuro ? { fondo: "#101f1e", texto: "#f3f1ec", suave: "#afc4bf", borde: "#2c4642" } : { fondo: "#ffffff", texto: "#101f1e", suave: "#4d625e", borde: "#c2cec8" };
  let cuerpo = `<p>El precio de hoy aún no está disponible. Vuelve a cargar la página en unos minutos.</p>`;
  if (precios) {
    const b = mejorFranja(precios, 2)!, k = mejorFranja(precios, 2, true)!, n = niveles(precios);
    const max = Math.max(...precios.map((x) => x ?? 0), 0.001);
    const barras = precios.map((x, h) => {
      if (x == null) return "";
      const alto = Math.max(3, (Math.max(x, 0) / max) * 56);
      return `<rect x="${h * 12 + 1}" y="${(60 - alto).toFixed(1)}" width="10" height="${alto.toFixed(1)}" rx="2" fill="${COLOR[n[h] ?? "normal"]}"${h === hora ? ` stroke="${c.texto}" stroke-width="2"` : ""}/>`;
    }).join("");
    const ahora = precios[hora];
    cuerpo = `<p class="g">${ahora == null ? "" : `Ahora: <strong>${ekwh(ahora)}</strong>`}</p>
<svg viewBox="0 0 288 74" role="img" aria-label="Precio de cada hora. Las más baratas, ${franja(b.inicio, 2)}; las más caras, ${franja(k.inicio, 2)}.">${barras}<g font-size="9" fill="${c.suave}"><text x="1" y="72">0 h</text><text x="72" y="72">6 h</text><text x="144" y="72">12 h</text><text x="216" y="72">18 h</text></g></svg>
<dl><dt>Más barata</dt><dd>${franja(b.inicio, 2)} (${ekwh(b.media)})</dd><dt>Más cara</dt><dd>${franja(k.inicio, 2)} (${ekwh(k.media)})</dd><dt>Media</dt><dd>${ekwh(resumen(precios).media)}</dd></dl>`;
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Precio de la luz hoy</title>
<style>*{box-sizing:border-box;margin:0}body{font:15px/1.4 system-ui,sans-serif;color:${c.texto};}main{background:${c.fondo};border:1px solid ${c.borde};border-radius:12px;padding:14px 16px;min-height:100vh}h1{font-size:17px}h1+p,footer{font-size:13px;color:${c.suave}}.g{margin:8px 0 6px;min-height:21px}svg{display:block;width:100%;height:auto;font-family:inherit}dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:8px 0}dt{color:${c.suave}}dd{font-weight:600;text-align:right}a{color:inherit}</style></head>
<body><main><h1>Precio de la luz hoy</h1><p>${mayus(fechaLarga(fecha))}</p>
${cuerpo}
<footer>Tarifa regulada (PVPC), sin impuestos. Datos de Red Eléctrica. <a href="https://comparadortarifaluz.es/precio-luz-hoy/?utm_source=widget&amp;utm_medium=referral" target="_blank" rel="noopener">Ver en ComparadorTarifaLuz</a></footer></main></body></html>`;
}

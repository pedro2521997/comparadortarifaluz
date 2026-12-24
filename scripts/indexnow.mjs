// Avisa a Bing y a los demás buscadores con IndexNow de lo que ha cambiado hoy (lo llama diario.yml tras publicar):
// precios, ranking, guías con cifras del día y guías revisadas en los dos últimos días. Una sola petición.
import { readdirSync, readFileSync } from "node:fs";

const SITIO = "https://comparadortarifaluz.es";
const CLAVE = "c49c4772c9f6fee5ecdcab50ed8c7c4a";
const GUIAS = "apps/web/src/guias/";
const dia = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
const reciente = dia(-1);

const guias = readdirSync(GUIAS)
  .filter((f) => f.endsWith(".md"))
  .filter((f) => {
    const s = readFileSync(GUIAS + f, "utf8");
    return s.includes("{{") || (s.match(/^revisado: "([\d-]+)"/m)?.[1] ?? "") >= reciente;
  })
  .map((f) => `/guias/${f.replace(/\.md$/, "")}/`);

const rutas = ["/", "/precio-luz-hoy/", "/precio-luz-manana/", "/precio-luz-ayer/", "/precio-luz/", ...[-1, 0, 1].map((n) => `/precio-luz/${dia(n)}/`), "/tarifas/", "/comercializadoras/", ...(guias.length ? ["/guias/"] : []), ...guias];
const urlList = rutas.map((r) => SITIO + r);

if (process.argv.includes("--ver")) console.log(urlList.join("\n"));
else {
  const r = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: "comparadortarifaluz.es", key: CLAVE, keyLocation: `${SITIO}/${CLAVE}.txt`, urlList }),
    signal: AbortSignal.timeout(20000),
  });
  console.log(`IndexNow: ${r.status} (${urlList.length} direcciones)`);
}

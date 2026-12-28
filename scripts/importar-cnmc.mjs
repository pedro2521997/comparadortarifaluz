// Importa el catálogo de ofertas de luz 2.0TD del comparador oficial de la CNMC (comparador.cnmc.gob.es)
// y genera data/tarifas.json.
//
// Cómo se obtienen los precios: en vez de interpretar el texto libre de cada oferta (cada comercializadora
// lo escribe a su manera), se pide a la CNMC el desglose de cada oferta con tres combinaciones de potencia y
// consumo y se despejan los precios unitarios:
//   A: P1=9 kW, P2=5 kW, 10.000 kWh en P1   → potencia A, energía P1
//   B: P1=5 kW, P2=9 kW, 10.000 kWh en P2   → potencia B, energía P2
//   C: P1=9 kW, P2=5 kW, 10.000 kWh en P3   → energía P3 (y comprobación de potencia)
//   9·p1 + 5·p2 = A ;  5·p1 + 9·p2 = B  →  p1, p2 (€/kW·año)
// Se usa el desglose del SEGUNDO año (sin promociones del primero), que es el precio estable.
// Los precios así obtenidos coinciden con los publicados por cada comercializadora (ver tests).
//
// Uso: node scripts/importar-cnmc.mjs [--diario]
//   --diario  no cambia la foto del mes si ya existe (data/catalogos/): el informe publicado se queda como está
// API pública no documentada: peticiones en serie, con pausa y reintentos.

import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { calcularTarifa } from "./lib/cnmc.mjs";
import { archivarCatalogo } from "./archivar-catalogo.mjs";

const API = "https://comparador.cnmc.gob.es/api/publico";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const hoy = new Date().toISOString().slice(0, 10);

const BASE = {
  tipoSuministro: "E", codigoPostal: "28001", potencia: 4.6, potenciaPrimeraFranja: 4.6, potenciaSegundaFranja: 4.6,
  potenciaTerceraFranja: 4.6, potenciaCuartaFranja: 4.6, potenciaQuintaFranja: 4.6, potenciaSextaFranja: 4.6,
  consumoAnualE: 3500, consumoPrimeraFranja: 0, consumoSegundaFranja: 0, consumoTerceraFranja: 0, consumoCuartaFranja: 0,
  consumoQuintaFranja: 0, consumoSextaFranja: 0, tarifa: 4, consumoAnualG: 6000, serviciosAdicionales: 2, permanencia: 2,
  vivienda: true, factura: true, energiaAutoconsumo: 0, potenciaAutoconsumo: 4.6, revisionPrecios: 2,
};
const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

async function get(ruta, params) {
  for (let intento = 1; intento <= 4; intento++) {
    try {
      const r = await fetch(`${API}/${ruta}?${qs(params)}`, { headers: { Accept: "application/json" } });
      if (r.ok) return r.json();
      if (r.status < 500) throw Object.assign(new Error(`${r.status}: ${(await r.text()).slice(0, 200)}`), { definitivo: true });
    } catch (e) {
      if (e.definitivo) throw e;
    }
    await espera(1500 * intento);
  }
  throw new Error(`La CNMC no responde: ${ruta}`);
}

// ---------- 1. Lista de ofertas (todas las variantes de filtros) ----------
// La CNMC solo devuelve las ofertas que admite el suministro por el que se pregunta: con un único hogar de Madrid
// se perdían las de poco consumo, las de más de 10 kW y las que solo se venden en Canarias.
const lista = new Map();
const enPeninsula = new Set();
for (const permanencia of [1, 2]) for (const serviciosAdicionales of [1, 2]) for (const revisionPrecios of [1, 2]) {
  const j = await get("ofertas/electricidad", { ...BASE, permanencia, serviciosAdicionales, revisionPrecios });
  for (const o of j.resultadoComparador) {
    lista.set(o.id, { ...o, codigoPostal: BASE.codigoPostal });
    enPeninsula.add(o.id);
  }
  await espera(300);
}
const ZONAS = { "28001": null, "07001": "baleares", "35001": "canarias", "51001": "ceuta_melilla" };
for (const [codigoPostal, zona] of Object.entries(ZONAS)) for (const kw of [4.6, 15]) for (const consumoAnualE of [1000, 3500, 20000]) {
  const j = await get("ofertas/electricidad", { ...BASE, codigoPostal, consumoAnualE, potencia: kw, potenciaPrimeraFranja: kw, potenciaSegundaFranja: kw });
  for (const o of j.resultadoComparador) {
    if (!lista.has(o.id)) lista.set(o.id, { ...o, codigoPostal });
    if (!zona) enPeninsula.add(o.id);
    else if (!enPeninsula.has(o.id)) lista.get(o.id).soloEn = [...new Set([...(lista.get(o.id).soloEn ?? []), zona])];
  }
  await espera(300);
}
console.log(`${lista.size} ofertas en la CNMC`);

// ---------- 2. Desglose de cada oferta y precios unitarios ----------
const desglose = (ficha) => Object.fromEntries((ficha.datosElectricidadSegundoAnio ?? []).map((x) => [x.cabecera, x.valor]));
const consulta = ({ id, codigoPostal }, p1, p2, c) =>
  get("oferta", {
    ...BASE, codigoPostal, idOferta: id, potencia: p1, potenciaPrimeraFranja: p1, potenciaSegundaFranja: p2,
    consumoPrimeraFranja: c[0], consumoSegundaFranja: c[1], consumoTerceraFranja: c[2], consumoAnualE: c[0] + c[1] + c[2],
  });

const brutas = [];
const tarifas = [];
const descartadas = [];

for (const o of lista.values()) {
  if (o.tipoElectricidad === "PVPC" || o.tipoElectricidad === "COR") {
    brutas.push({ resumen: o });
    continue; // la PVPC la calculamos hora a hora con los precios de Red Eléctrica
  }
  try {
    const fA = await consulta(o, 9, 5, [10000, 0, 0]); await espera(250);
    const fB = await consulta(o, 5, 9, [0, 10000, 0]); await espera(250);
    const fC = await consulta(o, 9, 5, [0, 0, 10000]); await espera(250);
    const A = desglose(fA), B = desglose(fB), C = desglose(fC);
    const c = fA.caracteristicas ?? {};
    brutas.push({ resumen: o, desgloses: { A, B, C }, caracteristicas: c });
    const { tarifa, problemas } = calcularTarifa(o, { A, B, C }, c, hoy);
    if (problemas) {
      descartadas.push({ id: o.id, comercializadora: o.comercializadora, oferta: o.oferta, problemas });
      continue;
    }
    tarifas.push(tarifa);
    process.stdout.write(".");
  } catch (e) {
    descartadas.push({ id: o.id, comercializadora: o.comercializadora, oferta: o.oferta, problemas: [e.message] });
  }
}
console.log();

// Ofertas con el mismo nombre (la misma tarifa partida por consumo anual): se les añade el tramo al nombre
// para que cada una tenga su propia ficha y no choquen las direcciones /tarifas/<marca>-<nombre>/.
{
  const grupos = new Map();
  for (const t of tarifas) {
    const k = `${t.comercializadora}|${t.nombre}`;
    grupos.set(k, [...(grupos.get(k) ?? []), t]);
  }
  const miles = (n) => n.toLocaleString("es-ES", { useGrouping: "always" }); // «5.000», no «5000»: va en la dirección de la ficha
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    for (const t of g) {
      const { consumo_min_kwh: min, consumo_max_kwh: max } = t.info;
      t.nombre += min && min > 0 ? ` (desde ${miles(min)} kWh/año)` : max && max < 50000 ? ` (hasta ${miles(max)} kWh/año)` : ` (oferta ${t.info.cnmc_id})`;
    }
  }
}

// ---------- 3. Guardar ----------
const dir = new URL("../data/cnmc/", import.meta.url);
mkdirSync(dir, { recursive: true });
// Siempre el mismo fichero: el historial de cada día queda en git sin sumar 400 KB diarios.
brutas.sort((a, b) => a.resumen.id - b.resumen.id);
writeFileSync(new URL("ofertas-ultima.json", dir), JSON.stringify({ fecha: hoy, fuente: "https://comparador.cnmc.gob.es", ofertas: brutas }, null, 1));

const fichero = new URL("../data/tarifas.json", import.meta.url);
const actual = JSON.parse(readFileSync(fichero, "utf8"));
// Se conservan la PVPC y las tarifas añadidas a mano que no vienen de la CNMC.
// Las tarifas a mano viven en data/tarifas-manuales.json; aquí solo se conserva la PVPC.
const manuales = actual.tarifas.filter((t) => t.tipo === "pvpc");
tarifas.sort((a, b) => a.comercializadora.localeCompare(b.comercializadora) || a.nombre.localeCompare(b.nombre));
writeFileSync(
  fichero,
  JSON.stringify({
    _nota: "Precios SIN impuestos. Las tarifas cnmc-* se generan con scripts/importar-cnmc.mjs a partir del comparador oficial de la CNMC (precios del segundo año, sin promociones). Las demás se mantienen a mano. Una tarifa con más de 45 días sin comprobar se marca 'por revisar'.",
    actualizado: hoy,
    tarifas: [...manuales, ...tarifas],
  }, null, 1) + "\n",
);
writeFileSync(new URL("descartadas-ultima.json", dir), JSON.stringify(descartadas, null, 1));
// Foto del mes para el informe mensual y los datos abiertos. Con --diario solo se hace la primera del mes: otros
// pueden haber citado las cifras del informe y no deben cambiar cada día.
if (process.argv.includes("--diario") && existsSync(new URL(`../data/catalogos/${hoy.slice(0, 7)}.json`, import.meta.url))) {
  console.log(`Foto del mes: ya existe la de ${hoy.slice(0, 7)}, no se cambia`);
} else {
  const foto = archivarCatalogo(
    { actualizado: hoy, tarifas: [...manuales, ...tarifas] },
    JSON.parse(readFileSync(new URL("../data/tarifas-manuales.json", import.meta.url), "utf8")),
  );
  console.log(`Foto del mes: ${foto.n} tarifas → ${foto.fichero}`);
}
console.log(`${tarifas.length} tarifas de ${new Set(tarifas.map((t) => t.comercializadora)).size} comercializadoras → data/tarifas.json`);
console.log(`${descartadas.length} descartadas (ver data/cnmc/descartadas-ultima.json)`);

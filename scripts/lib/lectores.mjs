// Cómo se lee el precio de cada tarifa en la web de su comercializadora. Funciones puras: del texto de la página a los
// precios sin impuestos. Las usan scripts/leer-webs.mjs y los tests.
//
// Cada lector busca frases concretas y falla si no las encuentra: es mejor quedarse con el último precio comprobado que
// publicar uno mal leído. Si una compañía cambia su página, se corrige aquí y en scripts/test/webs.json.

const ENTIDADES = { euro: "€", nbsp: " ", middot: "·", le: "≤", gt: ">", ntilde: "ñ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", amp: "&" };

/** Texto visible de una página, en una sola línea. */
export const textoDe = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([\da-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&(\w+);/g, (m, k) => ENTIDADES[k] ?? m)
    .replace(/\s+/g, " ");

const n = (s) => Number(String(s).replace(",", "."));
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const N = "(\\d+[.,]\\d+)";
const busca = (t, re, que) => {
  const m = re.exec(t);
  if (!m) throw new Error(`no encuentro ${que}`);
  return m;
};
/** Trozo de texto entre dos marcas (la segunda, opcional). */
const entre = (t, desde, hasta) => {
  const i = t.search(desde);
  if (i < 0) throw new Error(`no encuentro la sección ${desde.source}`);
  const s = t.slice(i);
  const f = hasta ? s.slice(1).search(hasta) : -1;
  return f < 0 ? s : s.slice(0, f + 1);
};
const unico = (x) => ({ p1: x, p2: x, p3: x });
const alDia = (eurMes) => r6((eurMes * 12) / 365);
const delAnio = (eurAnio) => r6(eurAnio / 365);
/** Lo que multiplican el impuesto eléctrico y el IVA, para las webs que solo dan el precio con impuestos. */
const CON_IMPUESTOS = 1.0511269632 * 1.21;

function endesa(t) {
  const s = entre(t, /Precio para nuevas contrataciones/, /Contratar/);
  const e = busca(s, new RegExp(`contrataciones\\. ${N}(?: ${N})? €/kWh`), "la energía");
  const pot = [...s.matchAll(new RegExp(`${N} €/kW(?!h)`, "g"))].map((m) => n(m[1]));
  if (pot.length !== 2) throw new Error("no encuentro las dos potencias");
  const dto = /(\d+) ?% de descuento aplicado en el consumo\.? durante (\d+) año/.exec(t);
  if (Boolean(e[2]) !== Boolean(dto)) throw new Error("el descuento no cuadra con los precios");
  return {
    energia: unico(n(e[2] ?? e[1])),
    potencia: { p1: alDia(pot[1]), p2: alDia(pot[0]) }, // la web pone primero el valle
    descuento: dto && { pct: n(dto[1]) / 100, meses: n(dto[2]) * 12 },
    conDescuento: dto && n(e[1]),
  };
}

function pepeenergy(t) {
  const e = busca(t, new RegExp(`Mismo precio todo el día: ${N} €/kWh con impuestos`), "la energía");
  const s = entre(t, /Precio de la potencia:|potencia es a precio de coste/, /A los precios indicados/);
  return {
    energia: unico(n(e[1])),
    potencia: {
      p1: n(busca(s, new RegExp(`Punta ${N} €/kW día con impuestos`), "la potencia punta")[1]),
      p2: n(busca(s, new RegExp(`Valle ${N} €/kW día con impuestos`), "la potencia valle")[1]),
    },
    cuota_fija_mes: Math.round((n(busca(t, /cuota mensual de (\d+(?:[.,]\d+)?) ?€ \(impuestos/, "la cuota")[1]) / 1.21) * 100) / 100,
  };
}

const potenciaLucera = (t) => ({
  p1: n(busca(t, new RegExp(`Punta ${N} €/kW día`), "la potencia punta")[1]),
  p2: n(busca(t, new RegExp(`Valle ${N} €/kW día`), "la potencia valle")[1]),
});
const luceraFijo = (t) => {
  const s = entre(t, /Sin impuestos Con impuestos/, /Ver condiciones/);
  return { energia: unico(n(busca(s, new RegExp(`${N} €/kWh ${N} €/kWh`), "la energía")[1])), potencia: potenciaLucera(s) };
};
const luceraCoste = (t) => {
  const s = entre(t, /Sin impuestos Con impuestos/, /Ver horario/);
  return { potencia: potenciaLucera(s), cuota_fija_mes: n(busca(s, new RegExp(`Cuota mensual ${N} €`), "la cuota")[1]) };
};

function factorenergia(t) {
  const s = entre(t, /Precios de la energía sin descuentos ni impuestos/, /Todas tus gestiones/);
  // De caro a barato: la página de la Respira tiene cambiados los nombres de la punta y el valle.
  const e = [...s.matchAll(new RegExp(`${N} €/kWh`, "g"))].map((m) => n(m[1])).sort((a, b) => b - a);
  if (e.length !== 3) throw new Error("no encuentro los tres precios de la energía");
  const pot = busca(s, new RegExp(`potencia sin descuentos ni impuestos: Valle ${N} €/kW día y (?:Punta )?${N} €/kW`), "la potencia");
  const pct = r6(n(busca(t, /(\d+(?:[.,]\d+)?) ?% dto · Mismos precios/, "el descuento")[1]) / 100);
  return {
    energia: { p1: e[0], p2: e[1], p3: e[2] },
    potencia: { p1: n(pot[2]), p2: n(pot[1]) },
    descuento: { pct, meses: 12 },
    conDescuento: Math.round(e[0] * (1 - pct) * 1e4) / 1e4,
  };
}
const factorVariable = (t) => ({
  margen_kwh: Math.round((n(busca(t, new RegExp(`a precio de coste \\+ ${N} €/kWh`, "i"), "el margen")[1]) / CON_IMPUESTOS) * 1e4) / 1e4,
  potencia: {
    p1: r6(n(busca(t, new RegExp(`Punta ${N} €/kW d[ií]a`), "la potencia punta")[1]) / CON_IMPUESTOS),
    p2: r6(n(busca(t, new RegExp(`Valle ${N} €/kW d[ií]a`), "la potencia valle")[1]) / CON_IMPUESTOS),
  },
});

function nexus(titulo) {
  return (t) => {
    const s = entre(t, titulo, /Precios con impuestos aplicados/);
    const de = (bloque, p, u) => n(busca(bloque, new RegExp(`${p} ${N} €/${u}`), `${p} (${u})`)[1]);
    const pot = entre(s, /Precio potencia/);
    const potencia = { p1: alDia(de(pot, "PUNTA", "kW mes")), p2: alDia(de(pot, "VALLE", "kW mes")) };
    if (/Cuota de gestión/.test(s)) return { potencia, cuota_fija_mes: n(busca(s, new RegExp(`${N} €/mes con impuestos`), "la cuota")[1]) };
    return { potencia, energia: { p1: de(s, "PUNTA", "kWh"), p2: de(s, "LLANO", "kWh"), p3: de(s, "VALLE", "kWh") } };
  };
}

/** Tabla de TotalEnergies: potencia P1 y P2 y uno o tres precios de energía, hasta 10 kW y sin impuestos. */
function totalenergies(seccion) {
  return (t) => {
    const s = entre(seccion ? entre(t, seccion) : t, /Precios Luz [\w ]+ sin impuestos/, /con impuestos/);
    const v = busca(s, /Potencia ≤ 10 kW((?: \d+[.,]\d+)+)/, "la fila de 10 kW")[1].trim().split(" ").map(n);
    if (v.length !== 3 && v.length !== 5) throw new Error(`la tabla tiene ${v.length} precios`);
    return { potencia: { p1: v[0], p2: v[1] }, energia: v.length === 3 ? unico(v[2]) : { p1: v[2], p2: v[3], p3: v[4] } };
  };
}
const HASTA_4000 = /consumos inferiores a 4\.000 ?kWh\/año: Precios/, DESDE_4000 = /consumos superiores a 4\.000 ?kWh\/año: Precios/;
const planAhora = (t) => {
  const s = entre(t, /sin impuestos Tipo de suministro/, /con impuestos/);
  return {
    potencia: {
      p1: n(busca(s, new RegExp(`Potencia P1 \\(€/kW día\\) ${N}`), "la potencia P1")[1]),
      p2: n(busca(s, new RegExp(`Potencia P2 \\(€/kW día\\) ${N}`), "la potencia P2")[1]),
    },
    cuota_fija_mes: n(busca(s, /Cuota \(€\/mes\) Luz (\d+(?:[.,]\d+)?)/, "la cuota")[1]),
  };
};

const octopusFlexi = (t) => {
  const s = entre(t, /Precio según mercado/, /Más info/);
  return {
    potencia: {
      p1: alDia(n(busca(s, new RegExp(`Punta \\(P1\\) ${N} €/kW/mes`), "la potencia punta")[1])),
      p2: alDia(n(busca(s, new RegExp(`Valle \\(P2\\) ${N} €/kW/mes`), "la potencia valle")[1])),
    },
    cuota_fija_mes: Math.round(((n(busca(s, new RegExp(`Costes de gestión ${N} €/día`), "la cuota")[1]) * 365) / 12) * 100) / 100,
  };
};

const potenciaSom = (t) => {
  const m = busca(t, new RegExp(`Punta - Llano ${N} euros/kW año Valle ${N} euros/kW año`), "la potencia");
  return { p1: delAnio(n(m[1])), p2: delAnio(n(m[2])) };
};
const validezSom = (t) => busca(t, /Precios válidos a partir del \d+ de [a-z]+ de \d{4}/, "desde cuándo valen")[0];
function somPeriodos(t) {
  const s = entre(t, /Tarifa 2\.0 TD/);
  const e = busca(s, new RegExp(`Punta ${N} euros/kWh Llano ${N} euros/kWh Valle ${N} euros/kWh`), "la energía");
  // Cobran aparte los servicios de ajuste: se suma el valor medio del último mes, que publican ellos.
  const ajuste = n(busca(s, new RegExp(`Servicios de Ajuste ?: ${N} euros/kWh`), "los servicios de ajuste")[1]);
  return { energia: { p1: r6(n(e[1]) + ajuste), p2: r6(n(e[2]) + ajuste), p3: r6(n(e[3]) + ajuste) }, potencia: potenciaSom(s), validez: validezSom(s) };
}
const somIndexada = (t) => {
  const s = entre(t, /Tarifa 2\.0 TD/);
  return { margen_kwh: n(busca(s, new RegExp(`Franja de la cooperativa ${N} euros/kWh`), "el margen")[1]), potencia: potenciaSom(s), validez: validezSom(s) };
};

const potenciaGoiener = (t) => {
  const m = busca(t, new RegExp(`€/kW-año P1 ${N} P2 ${N}`), "la potencia");
  return { p1: delAnio(n(m[1])), p2: delAnio(n(m[2])) };
};
const goienerFija = (t) => {
  const e = busca(t, new RegExp(`€/kWh P1 ${N} P2 ${N} P3 ${N}`), "la energía");
  const v = busca(t, /Válido desde: ([\d/]+)\. Válido hasta ?: ([\d/]+)/, "la validez");
  return { energia: { p1: n(e[1]), p2: n(e[2]), p3: n(e[3]) }, potencia: potenciaGoiener(t), validez: `Precios válidos hasta el ${v[2]}` };
};
const goienerIndexada = (t) => ({
  margen_kwh: n(busca(t, new RegExp(`es de ${N} euros por cada kWh consumido`), "el margen")[1]),
  potencia: potenciaGoiener(t),
});

/** Tabla de Plenitude: potencia (la misma en P1 y P2) y uno o tres precios de energía, por tramo de consumo o potencia. */
function plenitude(tramo) {
  return (t) => {
    const s = entre(t, tramo, /Con impuestos/);
    const v = busca(s, /Sin impuestos((?: \d+[.,]\d+)+)/, "los precios")[1].trim().split(" ").map(n);
    if (v.length !== 2 && v.length !== 4) throw new Error(`la tabla tiene ${v.length} precios`);
    return { potencia: { p1: v[0], p2: v[0] }, energia: v.length === 2 ? unico(v[1]) : { p1: v[1], p2: v[2], p3: v[3] } };
  };
}
const HASTA_5KW = /Hasta 5 ?kW de POTENCIA P1/, DESDE_5KW = /Más de 5 ?kW de POTENCIA/;
const plenitudeTendencia = (t) => {
  const s = entre(t, /Según Precio de Mercado SPM/, /Términos y condiciones/);
  return {
    potencia: {
      p1: n(busca(s, new RegExp(`Potencia P1 ${N} ?€/kW/día`), "la potencia P1")[1]),
      p2: n(busca(s, new RegExp(`P2 ${N} ?€/kW/día`), "la potencia P2")[1]),
    },
    cuota_fija_mes: n(busca(s, /Sin descuento (\d+(?:[.,]\d+)?) €\/mes/, "la cuota")[1]),
    margen_kwh: n(busca(s, /FEE (\d+(?:[.,]\d+)?) €\/MWh/, "el margen")[1]) / 1000,
  };
};

/** Página de Contigo Energía (Gesternova): cada tarifa tiene la suya. */
function contigo(t) {
  const s = entre(t, /Precio de la energía consumida/, /Impuestos indirectos/);
  const p = busca(s, new RegExp(`Punta ${N} €/kW día Valle ${N} €/kW día`), "la potencia");
  const potencia = { p1: n(p[1]), p2: n(p[2]) };
  const fijo = new RegExp(`A cualquier hora ${N} €/kWh`).exec(s), mercado = new RegExp(`Coste mercado \\+ ${N} €/kWh`).exec(s);
  if (fijo) return { potencia, energia: unico(n(fijo[1])) };
  if (mercado) return { potencia, margen_kwh: n(mercado[1]) };
  const e = busca(s, new RegExp(`Punta ${N} €/kWh Llano ${N} €/kWh Valle ${N} €/kWh`), "la energía");
  return { potencia, energia: { p1: n(e[1]), p2: n(e[2]), p3: n(e[3]) } };
}

const potenciaLumisa = (s) => {
  const p = busca(s, new RegExp(`Precio Potencia P1 : ${N} € /kW/día P2 : ${N} € /kW/día`), "la potencia");
  return { p1: n(p[1]), p2: n(p[2]) };
};
function lumisa3(t) {
  const s = entre(t, /% dto\. en energía incluido/, /Ver horarios/);
  const pct = n(busca(t, /(\d+)% dto\. en energía incluido/, "el descuento")[1]) / 100;
  const e = [1, 2, 3].map((p) => busca(s, new RegExp(`P${p} : ${N} € ${N} € /kWh`), `la energía P${p}`));
  if (e.some((x) => Math.abs(n(x[2]) / n(x[1]) - (1 - pct)) > 0.002)) throw new Error("el descuento no cuadra con los precios");
  return { energia: { p1: n(e[0][1]), p2: n(e[1][1]), p3: n(e[2][1]) }, potencia: potenciaLumisa(s), descuento: { pct, meses: 12 }, conDescuento: n(e[0][2]) };
}
const lumisaSimple = (t) => {
  const s = entre(t, /Precio Energía Las 24 horas/, /Ver horarios/);
  return { energia: unico(n(busca(s, new RegExp(`Las 24 horas : ${N} € /kWh`), "la energía")[1])), potencia: potenciaLumisa(s) };
};
const lumisaIndexada = (t) => ({ potencia: potenciaLumisa(t), cuota_fija_mes: n(busca(t, new RegExp(`cuota mensual de ${N} €`), "la cuota")[1]) });

/** bonÀrea: cada precio sale dos veces, primero con impuestos y luego sin ellos. */
function bonarea(t) {
  const s = entre(t, /Energía Consumida Punta/, /Contrata ahora/);
  const sin = (nombre, u) => {
    const m = busca(s, new RegExp(`${nombre} ${N} €/${u} ${N} €/${u}`), `${nombre} (${u})`);
    if (n(m[2]) >= n(m[1])) throw new Error("no distingo el precio sin impuestos");
    return n(m[2]);
  };
  return {
    energia: { p1: sin("Punta \\(P1\\)", "kWh"), p2: sin("Llano \\(P2\\)", "kWh"), p3: sin("Valle \\(P3\\)", "kWh") },
    potencia: { p1: sin("Punta \\(P1\\)", "kW/día"), p2: sin("Valle \\(P3\\)", "kW/día") },
  };
}

/** Hidroeléctrica de Silleda: el precio de la energía completo es el que lleva el FNEE. */
function silleda(titulo) {
  return (t) => {
    const s = entre(t, titulo, /TARIFA e-LUZ|\*Tarifas vinculadas/);
    const p = busca(s, new RegExp(`Término de potencia \\(€/kW año\\) ${N} ${N}`), "la potencia");
    const e = busca(s, new RegExp(`con FNEE - (?:3 Periodos|24H) ${N} ${N} ${N}`), "la energía");
    return { potencia: { p1: delAnio(n(p[1])), p2: delAnio(n(p[2])) }, energia: { p1: n(e[1]), p2: n(e[2]), p3: n(e[3]) } };
  };
}

/** «Potencia: exactamente lo que marca el BOE»: scripts/leer-webs.mjs la saca de data/regulados.json. */
const masnorte = (t) => ({
  potencia: "boe",
  cuota_fija_mes: Math.round(((n(busca(t, new RegExp(`sumamos ${N} ?€/día por nuestro servicio`), "la cuota")[1]) * 365) / 12) * 100) / 100,
});

/** Lector de cada tarifa de data/tarifas-manuales.json, por id. La página es su url_fuente. */
export const LECTORES = {
  "endesa-conecta-luz": endesa,
  "endesa-luz-24h-online": endesa,
  "pepeenergy-estable": pepeenergy,
  "pepeenergy-potencia-precio-coste": pepeenergy,
  "factorenergia-unica": factorenergia,
  "factorenergia-respira": factorenergia,
  "factorenergia-variable": factorVariable,
  "nexus-luz-estable": nexus(/Precios de la luz estable/),
  "nexus-luz-eficiente": nexus(/Precios de luz eficiente/),
  "nexus-luz-precio-coste": nexus(/Precios de luz a precio de coste/),
  "totalenergies-a-tu-aire-siempre": totalenergies(HASTA_4000),
  "totalenergies-a-tu-aire-siempre-4000": totalenergies(DESDE_4000),
  "totalenergies-programa-tu-ahorro": totalenergies(HASTA_4000),
  "totalenergies-programa-tu-ahorro-4000": totalenergies(DESDE_4000),
  "totalenergies-4-estaciones-ahorro": totalenergies(),
  "totalenergies-plan-ahora": planAhora,
  "octopus-flexi": octopusFlexi,
  "lucera-precio-coste": luceraCoste,
  "lucera-precio-fijo": luceraFijo,
  "som-energia-periodos": somPeriodos,
  "som-energia-indexada": somIndexada,
  "goiener-fija": goienerFija,
  "goiener-indexada": goienerIndexada,
  "plenitude-facil-plus-36-hasta-5000": plenitude(/Hasta 5 MWh de consumo anual P1/),
  "plenitude-facil-plus-36-desde-5000": plenitude(/Más de 5 MWh de consumo anual/),
  "plenitude-facil-plus-luz": plenitude(HASTA_5KW),
  "plenitude-facil-plus-luz-5kw": plenitude(DESDE_5KW),
  "plenitude-facil-plus-3-periodos": plenitude(HASTA_5KW),
  "plenitude-facil-plus-3-periodos-5kw": plenitude(DESDE_5KW),
  "plenitude-tendencia": plenitudeTendencia,
  "gesternova-facil": contigo,
  "gesternova-horas": contigo,
  "gesternova-mercado": contigo,
  "gesternova-bateria-virtual": contigo,
  "lumisa-3": lumisa3,
  "lumisa-simple-24h": lumisaSimple,
  "lumisa-indexada": lumisaIndexada,
  "bonarea-relax": bonarea,
  "bonarea-triple": bonarea,
  "bonarea-relax-solar": bonarea,
  "bonarea-triple-solar": bonarea,
  "silleda-eficiente": silleda(/TARIFA EFICIENTE 2\.0TD/),
  "silleda-e-luz-3-periodos": silleda(/TARIFA e-LUZ 3 PERIODOS/),
  "silleda-e-luz-24h": silleda(/TARIFA e-LUZ 24 H/),
  "masnorte-precio-coste": masnorte,
};

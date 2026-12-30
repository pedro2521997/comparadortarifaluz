// Avisos del canal de Telegram que solo salen cuando hay algo que contar (los usa scripts/redes.mjs):
//
//   aviso-dia  mañana la luz será la más barata o la más cara del último mes (unas dos veces al mes)
//   mes        los primeros días de cada mes: lo que habría pagado un hogar medio el mes pasado
//   tarifas    cambia la tarifa fija más barata o el precio de varias
//
// Como mucho uno al día, y ese día no sale la invitación de los viernes o los domingos: nunca más de cuatro mensajes.
// Los precios salen del repositorio; las tarifas y las facturas, de /datos/canal.json, que calcula el build de la web.

import { diaSemana, esc, eur, fechaLarga, franja, hh, json, LUZ, media, num, precios, sumarDias } from "./redes-canales.mjs";

export const AVISOS = ["aviso-dia", "mes", "tarifas"];
const aviso = (clave, hoy, texto, botones) => ({ clave, fecha: hoy, redes: ["telegramLuz"], html: true, texto: texto.filter((x) => x != null).join("\n"), botones });
const enlace = (t, campana) => `<a href="${LUZ}${t.url}?utm_source=telegram&utm_medium=social&utm_campaign=${campana}">${esc(t.m)} · ${esc(t.n)}</a>`;
const pct = (a, b) => Math.round(Math.abs(a / b - 1) * 100);

export const datosCanal = () => json(`${LUZ}/datos/canal.json`);

// ---------------- Día excepcional ----------------

/** Diferencia mínima con la media del mes: por debajo no cambia lo que hace nadie. */
const MIN_DIFERENCIA = 0.15;
/** Días entre un aviso y el siguiente: cuando el precio sube varios días seguidos, basta con el primero. */
const DIAS_ENTRE_AVISOS = 3;

export function publicacionDia(hoy, ultimo = null, leer = precios) {
  if (ultimo && sumarDias(ultimo, DIAS_ENTRE_AVISOS) >= hoy) return null;
  const manana = sumarDias(hoy, 1), p = leer(manana);
  if (!p || p.filter((v) => v != null).length < 23) return null;
  const mes = Array.from({ length: 30 }, (_, i) => leer(sumarDias(hoy, -i))).filter(Boolean).map(media);
  if (mes.length < 28) return null;
  const m = media(p), normal = mes.reduce((a, b) => a + b, 0) / mes.length;
  const barata = m < Math.min(...mes) && m < normal * (1 - MIN_DIFERENCIA), cara = m > Math.max(...mes) && m > normal * (1 + MIN_DIFERENCIA);
  if (!barata && !cara) return null;
  // Las mejores horas, sin contar la madrugada: casi nadie pone la lavadora a las 3.
  const b = franja(p.map((v, h) => (h < 8 ? null : v)), 3), c = franja(p, 3, true);
  return aviso(
    "aviso-dia",
    hoy,
    [
      barata ? `🚨 <b>Mañana, la luz más barata del último mes</b>` : `🚨 <b>Mañana, la luz más cara del último mes</b>`,
      ``,
      `La media del ${fechaLarga(manana)} será de ${num(m)} €/kWh, un ${pct(m, normal)} % ${barata ? "menos" : "más"} que en los últimos 30 días.`,
      ``,
      barata
        ? `🧺 Buen día para la lavadora, la secadora o cargar el coche. Las mejores horas, de ${hh(b.inicio)} a ${hh(b.inicio + 3)} (${num(b.media)} €/kWh).`
        : `🔴 Lo peor, de ${hh(c.inicio)} a ${hh(c.inicio + 3)} (${num(c.media)} €/kWh). Si algo no puede esperar, mejor de ${hh(b.inicio)} a ${hh(b.inicio + 3)} (${num(b.media)} €/kWh).`,
      ``,
      `Solo te afecta si tienes la tarifa regulada (PVPC). Con precio fijo pagas lo de siempre.`,
    ],
    [[{ text: "⚡ Mañana, hora a hora", url: `${LUZ}/precio-luz-manana/` }], [{ text: "🔍 ¿Me conviene una tarifa fija?", url: `${LUZ}/comparador/` }]],
  );
}

// ---------------- Resumen del mes ----------------

const nombreMes = (mes) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", month: "long" }).format(new Date(`${mes}-15T12:00:00Z`));
/** Precio medio de cada día de un mes, o null si falta alguno. */
function diasDe(mes, leer) {
  const dias = [];
  for (let f = `${mes}-01`; f.startsWith(mes); f = sumarDias(f, 1)) {
    const p = leer(f);
    if (!p) return null;
    dias.push({ f, m: media(p) });
  }
  return dias;
}

/** Del día 1 al 3, por si el build del día 1 falla. */
export function publicacionMes(hoy, canal, ultimo = null, leer = precios) {
  const mes = sumarDias(`${hoy.slice(0, 7)}-01`, -1).slice(0, 7);
  if (Number(hoy.slice(8)) > 3 || ultimo?.startsWith(hoy.slice(0, 7)) || canal?.mes?.mes !== mes) return null;
  const dias = diasDe(mes, leer), antes = diasDe(sumarDias(`${mes}-01`, -1).slice(0, 7), leer);
  if (!dias) return null;
  const { pvpc, mejor, kwh } = canal.mes;
  const m = (l) => l.reduce((a, x) => a + x.m, 0) / l.length;
  const orden = [...dias].sort((a, b) => a.m - b.m);
  const dif = pvpc - mejor.total, d = antes && m(dias) / m(antes) - 1;
  return aviso(
    "mes",
    hoy,
    [
      `📊 <b>Lo que ha costado la luz en ${nombreMes(mes)}</b>`,
      ``,
      `Un hogar medio (${kwh} kWh en el mes y ${num(canal.referencia.potencia, 1)} kW) habría pagado, con impuestos:`,
      `⚡ Con la tarifa regulada (PVPC): <b>${num(pvpc, 2)} €</b>`,
      `🏷️ Con la tarifa fija más barata de hoy, ${enlace(mejor, "mes")}: <b>${num(mejor.total, 2)} €</b>`,
      ``,
      Math.abs(dif) < 1 ? `Este mes, las dos han salido casi igual.` : `Este mes ha ganado la ${dif > 0 ? "tarifa fija" : "regulada"}, por ${num(Math.abs(dif), 2)} €.`,
      ``,
      `📈 Precio medio de la regulada: ${num(m(dias))} €/kWh${d == null ? "" : Math.abs(d) < 0.01 ? `, igual que en ${nombreMes(antes[0].f.slice(0, 7))}` : `, un ${pct(m(dias), m(antes))} % ${d > 0 ? "más" : "menos"} que en ${nombreMes(antes[0].f.slice(0, 7))}`}.`,
      `🟢 Día más barato: ${fechaLarga(orden[0].f)} (${num(orden[0].m)} €/kWh)`,
      `🔴 Día más caro: ${fechaLarga(orden.at(-1).f)} (${num(orden.at(-1).m)} €/kWh)`,
    ],
    [[{ text: "🔍 Comparar con mi consumo", url: `${LUZ}/comparador/` }], [{ text: "📋 Todas las tarifas", url: `${LUZ}/tarifas/` }]],
  );
}

// ---------------- Cambios en las tarifas ----------------

/** Euros al año a partir de los que un cambio cuenta. */
const MIN_CAMBIO = 10;
/** Tarifas que se enseñan de las que suben y de las que bajan. */
const MAX_LISTA = 4;
const PUESTOS_BUENOS = 10;

/** Lo que se guarda en data/redes.json para comparar la próxima vez. */
const foto = (ofertas) => Object.fromEntries(ofertas.map((o) => [o.url, [...o.e, ...o.p, o.c]]));

/** Euros al año, con impuestos, que supone pasar de unos precios a otros para el hogar medio. */
export function diferenciaAnual(antes, ahora, canal) {
  const { p1, p2, p3 } = canal.kwh, kw = canal.referencia.potencia * 365;
  const pesos = [p1, p2, p3, kw, kw, 12];
  return pesos.reduce((a, peso, i) => a + peso * (ahora[i] - antes[i]), 0) * canal.impuestos;
}

/**
 * Compara las ofertas con las de la última vez. Devuelve la publicación (o null) y lo que hay que recordar. Mientras no se
 * publica, los cambios pequeños se quedan pendientes y se suman a los siguientes.
 */
export function publicacionTarifas(hoy, canal, estado = {}) {
  const ofertas = canal?.ofertas ?? [];
  if (!ofertas.length) return { publicacion: null, recordar: null };
  const ahora = foto(ofertas), lider = ofertas[0], nuevo = { vistas: ahora, lider: lider.url };
  const { vistas } = estado;
  if (!vistas) return { publicacion: null, recordar: nuevo };
  // Si falta media lista, lo que falla es la lectura: mejor callar.
  if (ofertas.length < Object.keys(vistas).length * 0.6) return { publicacion: null, recordar: null };

  const dif = (url) => (vistas[url] && ahora[url] ? diferenciaAnual(vistas[url], ahora[url], canal) : 0);
  const cambios = ofertas.map((o, i) => ({ ...o, puesto: i + 1, dif: dif(o.url) })).filter((o) => Math.abs(o.dif) >= MIN_CAMBIO);
  // La primera puede cambiar sola, porque el cálculo usa el último año y se mueve cada día. Solo es noticia si es por un precio.
  const cambiaLider = lider.url !== estado.lider && (!vistas[lider.url] || !ahora[estado.lider] || dif(lider.url) <= -1 || dif(estado.lider) >= 1);
  const interesa = cambiaLider || cambios.length >= 3 || cambios.some((c) => c.dif < 0 && c.puesto <= PUESTOS_BUENOS);
  // Las que aún no se conocían se apuntan ya, para ver sus próximos cambios.
  const pendiente = { vistas: { ...ahora, ...vistas }, lider: cambiaLider ? estado.lider : lider.url };
  // Viernes y domingo ya hay invitación en el canal.
  if (!interesa || [0, 5].includes(diaSemana(hoy))) return { publicacion: null, recordar: pendiente };

  const lista = (titulo, l, texto) => (l.length ? [``, titulo, ...l.slice(0, MAX_LISTA).map((c) => `• ${enlace(c, "tarifas")}: ${texto(c)}`), l.length > MAX_LISTA ? `y ${l.length - MAX_LISTA} más.` : null] : []);
  const resto = cambios.filter((c) => !(cambiaLider && c.url === lider.url));
  const publicacion = aviso(
    "tarifas",
    hoy,
    [
      ...(cambiaLider ? [`🏆 <b>Hay una nueva tarifa fija más barata</b>`, ``, `Es ${enlace(lider, "tarifas")}: unos <b>${eur(lider.anual)} al año</b> para un hogar medio.`] : [`💸 <b>Cambian los precios de las tarifas de luz</b>`]),
      ...lista(`📉 <b>Bajan</b>`, resto.filter((c) => c.dif < 0).sort((a, b) => a.anual - b.anual), (c) => `${eur(-c.dif)} menos al año (ahora, ${eur(c.anual)})`),
      ...lista(`📈 <b>Suben</b>`, resto.filter((c) => c.dif > 0).sort((a, b) => a.anual - b.anual), (c) => `${eur(c.dif)} más al año (ahora, ${eur(c.anual)})`),
      ``,
      `Calculado para ${canal.referencia.anual.toLocaleString("es-ES", { useGrouping: "always" })} kWh al año y ${num(canal.referencia.potencia, 1)} kW, con impuestos. Son precios para contratos nuevos: si ya tienes una de estas, manda lo que diga tu contrato.`,
    ],
    [[{ text: "🔍 Comparar con mi consumo", url: `${LUZ}/comparador/` }], [{ text: "📋 Todas las tarifas", url: `${LUZ}/tarifas/` }]],
  );
  return { publicacion, recordar: pendiente, alPublicar: nuevo };
}

// ---------------- Cuál toca ----------------

export const avisoDeHoy = (estado, hoy) => AVISOS.some((k) => estado[k]?.telegramLuz === hoy);

/** El aviso de hoy, si lo hay. Apunta en `estado` lo que haya que recordar de las tarifas. */
export async function publicacionAviso(hoy, hora, estado, pedir = datosCanal, leer = precios) {
  if (avisoDeHoy(estado, hoy) || ["promo-gasolina", "compartir"].some((k) => estado[k]?.telegramLuz === hoy)) return null;
  // El de mañana, primero: es el único que no puede esperar.
  const dia = hora >= 20 ? publicacionDia(hoy, estado["aviso-dia"]?.telegramLuz, leer) : null;
  if (dia) return dia;
  const canal = await pedir();
  if (!canal) return null;
  const mes = publicacionMes(hoy, canal, estado.mes?.telegramLuz, leer);
  if (mes) return mes;
  const { publicacion, recordar, alPublicar } = publicacionTarifas(hoy, canal, estado.tarifas);
  if (recordar) estado.tarifas = { ...estado.tarifas, ...recordar };
  return publicacion && { ...publicacion, recordar: alPublicar };
}

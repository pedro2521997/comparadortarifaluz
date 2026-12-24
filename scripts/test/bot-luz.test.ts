import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atender, tablaHoras, type DatosBot, type EntornoBot } from "../../apps/worker/src/bot";

const DATOS: DatosBot = {
  referencia: { anual: 3000, potencia: 4.6 },
  consumos: [1500, 2500],
  potencias: [3.45, 4.6],
  impuestos: 1.27,
  festivos: [],
  rankings: {
    "2500-4.6": [
      { n: "Plan Online", m: "Iberdrola", url: "/tarifas/iberdrola-plan-online/", anual: 760 },
      { n: "PVPC", m: "Tarifa regulada", url: "/guias/pvpc-o-mercado-libre/", anual: 820 },
    ],
  },
  catalogo: [
    { n: "Plan Online", m: "Iberdrola", tipo: "fija", url: "/tarifas/iberdrola-plan-online/", anual: 760 },
    { n: "Plan Estable", m: "Iberdrola", tipo: "fija", url: "/tarifas/iberdrola-plan-estable/", anual: 800 },
    { n: "One Luz", m: "Endesa", tipo: "fija", url: "/tarifas/endesa-one-luz/", anual: 790 },
  ],
  marcas: [
    { m: "Iberdrola", url: "/comercializadoras/iberdrola/" },
    { m: "Endesa", url: "/comercializadoras/endesa/" },
  ],
  aparatos: [{ slug: "lavadora", n: "Lavadora", kwh: 0.9, tipo: "ciclo", desplazable: true }],
  guias: [{ slug: "bono-social", t: "Bono social de la luz: requisitos y cómo pedirlo" }],
};
const PRECIOS = Array.from({ length: 24 }, (_, h) => 0.1 + h / 100);

let enviados: { metodo: string; cuerpo: { text?: string; reply_markup?: { inline_keyboard: { text: string; url?: string; callback_data?: string }[][] } } }[] = [];
let suscritos: Set<number>;
let deHora: Set<number>;

function entorno(conManana = false): EntornoBot {
  return {
    token: "TOKEN",
    web: "https://comparadortarifaluz.es",
    datos: async () => DATOS,
    precios: async (f) => (f === new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date()) || conManana ? PRECIOS : null),
    avisos: { alta: async (c) => void suscritos.add(c), baja: async (c) => void suscritos.delete(c), esta: async (c) => suscritos.has(c) },
    hora: { alta: async (c) => void deHora.add(c), baja: async (c) => void deHora.delete(c), esta: async (c) => deHora.has(c) },
  };
}
const texto = (t: string) => ({ message: { chat: { id: 7, type: "private" }, text: t } });
const boton = (d: string) => ({ callback_query: { id: "q", data: d, message: { chat: { id: 7, type: "private" }, message_id: 1 } } });
const ultimo = () => enviados.filter((e) => e.metodo === "sendMessage").at(-1)!.cuerpo;
const botones = () => ultimo().reply_markup!.inline_keyboard.flat();

beforeEach(() => {
  enviados = [];
  suscritos = new Set();
  deHora = new Set();
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    enviados.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(init.body) });
    return new Response("{}", { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("bot de Telegram de la luz", () => {
  it("saluda con el menú", async () => {
    await atender(entorno(), texto("/start"));
    expect(ultimo().text).toContain("ComparadorTarifaLuz");
    expect(botones().map((b) => b.callback_data)).toContain("t");
  });

  it("da el precio de hoy con la tabla y enlace a la web con utm", async () => {
    await atender(entorno(), texto("¿cuánto está la luz hoy?"));
    expect(ultimo().text).toContain("<pre>");
    expect(ultimo().text!.length).toBeLessThan(4096);
    expect(botones().find((b) => b.url)?.url).toContain("/precio-luz-hoy/?utm_source=telegram");
  });

  it("si mañana no está publicado, ofrece el aviso", async () => {
    await atender(entorno(), texto("mañana"));
    expect(ultimo().text).toContain("aún no está publicado");
    await atender(entorno(), boton("avisos:si"));
    expect(suscritos.has(7)).toBe(true);
  });

  it("guía hasta la mejor tarifa por consumo y potencia", async () => {
    await atender(entorno(), boton("t"));
    expect(botones().map((b) => b.callback_data)).toContain("t:2500");
    await atender(entorno(), boton("t:2500"));
    await atender(entorno(), boton("t:2500:4.6"));
    expect(ultimo().text).toContain("Iberdrola · Plan Online");
    expect(ultimo().text).toContain("760 €/año");
    expect(ultimo().text).toContain("tarifa regulada (PVPC) saldría por 820");
    expect(enviados.filter((e) => e.metodo === "answerCallbackQuery")).toHaveLength(3);
  });

  it("entiende el nombre de una compañía y de un aparato", async () => {
    await atender(entorno(), texto("tarifas de iberdrola"));
    expect(ultimo().text).toContain("Tarifas de Iberdrola");
    expect(ultimo().text).toContain("Plan Estable");
    await atender(entorno(), texto("cuanto cuesta poner la lavadora"));
    expect(ultimo().text).toContain("Lavadora");
    expect(ultimo().text).toMatch(/cuesta unos <b>0,\d\d €<\/b>/);
  });

  it("encuentra guías y si no entiende enseña el menú", async () => {
    await atender(entorno(), texto("requisitos del bono social"));
    expect(ultimo().text).toContain("Bono social");
    await atender(entorno(), texto("qwerty"));
    expect(ultimo().text).toContain("No te he entendido");
  });

  it("activa y quita el aviso de la hora barata sin tocar el otro", async () => {
    await atender(entorno(), boton("avisos:hora-si"));
    expect(deHora.has(7)).toBe(true);
    expect(suscritos.has(7)).toBe(false);
    await atender(entorno(), boton("avisos:hora-no"));
    expect(deHora.has(7)).toBe(false);
  });

  it("«pago 80 euros al mes» se compara con la tarifa más barata", async () => {
    await atender(entorno(), texto("pago 80 € al mes, ¿es mucho?"));
    expect(ultimo().text).toContain("Pagas unos 80");
    expect(ultimo().text).toContain("63 €/mes");
    expect(ultimo().text).toContain("te sobran unos 17");
  });

  it("enseña la semana", async () => {
    const e = { ...entorno(), precios: async () => PRECIOS };
    await atender(e, texto("cómo ha ido la semana"));
    expect(ultimo().text).toContain("últimos 7 días");
  });

  it("si le mandan una foto o un PDF, explica dónde leer la factura", async () => {
    await atender(entorno(), { message: { chat: { id: 7, type: "private" }, document: {} } });
    expect(ultimo().text).toContain("aquí no abro ficheros");
    expect(botones().find((b) => b.url)?.url).toContain("/entender-factura-luz/");
  });

  it("ignora grupos", async () => {
    await atender(entorno(), { message: { chat: { id: 1, type: "group" }, text: "hoy" } });
    expect(enviados).toHaveLength(0);
  });

  it("tabla de 24 filas marcando la hora actual", () => {
    const t = tablaHoras(PRECIOS, 5);
    expect(t.split("\n")).toHaveLength(24);
    expect(t).toContain("05h 0,150");
    expect(t).toContain("◀ ahora");
  });
});

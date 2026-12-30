// Las cinco grandes distribuidoras, por el código que llevan las cuatro primeras cifras del CUPS. Los pasos resumen
// /guias/descargar-consumo-por-distribuidora/: si cambian allí, cámbialos también aquí.

export interface Distribuidora {
  n: string;
  grupo: string;
  zona: string;
  web: string;
  guia: string;
  pasos: string[];
}

const GUIA = "/guias/descargar-consumo-por-distribuidora/";

export const DISTRIBUIDORAS: Record<string, Distribuidora> = {
  "0021": {
    n: "i-DE", grupo: "Iberdrola", zona: "sobre todo Madrid, Comunidad Valenciana, Castilla y León, Castilla-La Mancha, País Vasco, Navarra, La Rioja y Murcia", web: "https://www.i-de.es/", guia: `${GUIA}#i-de-zona-iberdrola`,
    pasos: ["Entra en el área de clientes. La primera vez te pide registrarte con el DNI del titular y el CUPS.", "Busca «Mis consumos» o una sección parecida.", "Elige el último año y la vista horaria.", "Descárgalo en CSV."],
  },
  "0031": {
    n: "e-distribución", grupo: "Endesa", zona: "sobre todo Cataluña, Andalucía, Aragón, Baleares, Canarias y Extremadura", web: "https://www.edistribucion.com/", guia: `${GUIA}#e-distribución-zona-endesa`,
    pasos: ["Regístrate o entra en el área privada.", "Elige tu suministro (tu CUPS).", "En «consumo» o «curva de carga», elige el último año y el consumo horario.", "Descárgalo en CSV."],
  },
  "0022": {
    n: "UFD", grupo: "Naturgy", zona: "sobre todo Galicia, Madrid y Castilla-La Mancha", web: "https://www.ufd.es/", guia: `${GUIA}#ufd-zona-naturgy`,
    pasos: ["Entra en el área de clientes. La primera vez te pide registrarte con el DNI y el CUPS.", "Ve a los consumos de tu punto de suministro.", "Elige el último año y el detalle horario.", "Descárgalo en CSV."],
  },
  "0026": {
    n: "E-Redes", grupo: "antes EDP / Hidrocantábrico", zona: "sobre todo Asturias", web: "https://www.e-redes.es/", guia: `${GUIA}#e-redes-antes-edp--hc`,
    pasos: ["Entra en el área de clientes.", "Busca «consumos» o «curva de carga».", "Elige el último año y el detalle horario, y descarga el fichero."],
  },
  "0027": {
    n: "Viesgo Distribución", grupo: "Viesgo", zona: "sobre todo Cantabria, Asturias, Galicia y Castilla y León", web: "https://www.viesgodistribucion.com/", guia: `${GUIA}#viesgo-distribución`,
    pasos: ["Entra en el área de clientes.", "Busca tu consumo horario del último año.", "Descárgalo en CSV."],
  },
};

// Lee una factura en PDF en el navegador con pdf.js, que solo se descarga al subir la primera.

import { lineasDesdeTrozos, type TrozoTexto } from "@lst/factura";

export class ErrorPdf extends Error {
  constructor(mensaje: string, public noEsPdf = false) {
    super(mensaje);
  }
}

/** Texto de la factura, línea a línea. Si no se puede leer, lanza un ErrorPdf con el mensaje para el usuario. */
export async function lineasPdf(fichero: File): Promise<string[]> {
  if (!/pdf$/i.test(fichero.type) && !/\.pdf$/i.test(fichero.name)) {
    throw new ErrorPdf("Eso no parece un PDF. Descarga la factura en PDF desde el área de clientes de tu compañía.", true);
  }
  let lineas: string[];
  try {
    lineas = await leer(fichero);
  } catch (e) {
    throw new ErrorPdf((e as Error).name === "PasswordException"
      ? "El PDF está protegido con contraseña. Ábrelo, guárdalo sin contraseña (Imprimir → Guardar como PDF) y vuelve a subirlo."
      : "No hemos podido abrir el PDF. Prueba a descargarlo de nuevo.");
  }
  if (lineas.join("").replace(/\s/g, "").length < 200) {
    throw new ErrorPdf("El PDF parece una foto o un escaneo: no tiene texto que podamos leer. Descarga la factura original desde el área de clientes de tu compañía.");
  }
  return lineas;
}

async function leer(fichero: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const { default: worker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fichero.arrayBuffer()) }).promise;
  const trozos: TrozoTexto[] = [];
  // Las facturas tienen 2–4 páginas; más allá suele haber publicidad o condiciones.
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const contenido = await (await doc.getPage(i)).getTextContent();
    for (const it of contenido.items) if ("str" in it) trozos.push({ str: it.str, x: it.transform[4], y: it.transform[5], pagina: i });
  }
  return lineasDesdeTrozos(trozos);
}

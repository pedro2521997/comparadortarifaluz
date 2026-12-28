// Lee los textos escritos a mano de data/textos/*.txt. Cada línea empieza por su tipo: «@dirección», «t título»,
// «p párrafo», «q pregunta» y «r respuesta», «c condición» que debe cumplirse (puesto, puestoPeq, puestoGra o, en % del ranking, pct, pctPeq, pctGra) y «f nombre|url» con la fuente.
import type { Pregunta } from "./faq";

export interface TextoPropio {
  parrafos: string[];
  preguntas: Pregunta[];
  fuente: { nombre: string; url: string } | null;
}
export interface TextoBruto extends TextoPropio {
  titulo: string | null;
  condicion: string | null;
}

export function leer(txt: string): Map<string, TextoBruto> {
  const m = new Map<string, TextoBruto>();
  let b: TextoBruto | null = null;
  for (const l of txt.split(/\r?\n/)) {
    if (!l.trim()) continue;
    const resto = l.slice(2).trim();
    if (l[0] === "@") m.set(l.slice(1).trim(), (b = { parrafos: [], preguntas: [], fuente: null, titulo: null, condicion: null }));
    else if (!b) throw new Error(`Texto sin dirección: ${l}`);
    else if (l.startsWith("t ")) b.titulo = resto;
    else if (l.startsWith("p ")) b.parrafos.push(resto);
    else if (l.startsWith("q ")) b.preguntas.push({ p: resto, r: "" });
    else if (l.startsWith("r ")) b.preguntas.at(-1)!.r = resto;
    else if (l.startsWith("c ")) b.condicion = resto;
    else if (l.startsWith("f ")) b.fuente = { nombre: resto.split("|")[0]!, url: resto.split("|")[1]! };
    else throw new Error(`Línea sin tipo en data/textos: ${l}`);
  }
  return m;
}

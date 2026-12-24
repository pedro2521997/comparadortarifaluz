// Lo que dicen en voz alta los lectores de pantalla cuando algo cambia sin recargar la página. Hay una sola región
// (#voz, en Base.astro) y se le pasa una frase corta: con aria-live en el bloque entero, cada tecla pulsada en una
// calculadora hacía que se leyera todo el resultado otra vez.
let espera: number | undefined;

export function anunciar(texto: string) {
  const voz = document.getElementById("voz");
  if (!voz) return;
  clearTimeout(espera);
  voz.textContent = "";
  // La pausa deja terminar de escribir (solo se dice lo último) y hace que se repita una frase igual a la anterior.
  espera = window.setTimeout(() => (voz.textContent = texto), 700);
}

const limpio = (e: Element | null) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Bloques de resultado: data-voz lleva los selectores de lo que hay que decir (el primero de cada uno). */
function vigilar(caja: HTMLElement) {
  let ultima = "";
  new MutationObserver(() => {
    if (!tocado || caja.hidden) return;
    // Un aviso suelto (error, «Calculando…») se dice entero; un resultado, solo lo principal.
    const aviso = caja.firstElementChild?.matches(".notice") ? caja.firstElementChild : null;
    const frase = aviso ? limpio(aviso) : caja.dataset.voz!.split(",").map((s) => limpio(caja.querySelector(s))).filter((t) => t && t !== "—").join(". ");
    // Abrir un detalle dentro del resultado también cambia la caja: si el dato es el mismo, no se repite.
    if (frase && (aviso || frase !== ultima)) anunciar(frase);
    ultima = frase;
  }).observe(caja, { childList: true, characterData: true, subtree: true });
}

// Al cargar la página no se dice nada: solo cuando la persona ya ha tocado algo.
let tocado = false;
for (const tipo of ["input", "change", "click"]) document.addEventListener(tipo, () => (tocado = true), { capture: true, once: true });
document.querySelectorAll<HTMLElement>("[data-voz]").forEach(vigilar);

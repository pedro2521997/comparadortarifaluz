// Guía de descarga del fichero (components/GuiaDescarga.astro): enseña los pasos de la distribuidora del usuario.

const cups = document.getElementById("gd-cups") as HTMLInputElement;
const sel = document.getElementById("gd-dist") as HTMLSelectElement;

function mostrar() {
  for (const el of document.querySelectorAll<HTMLElement>("[data-dist]")) el.hidden = el.dataset.dist !== sel.value;
}
/** Elige la distribuidora por el CUPS (basta «ES» y cuatro cifras). */
export function distribuidoraDeCups(texto: string) {
  const codigo = /^(?:ES)?(\d{4})/.exec(texto.toUpperCase().replace(/[\s.\-]/g, ""))?.[1];
  sel.value = !codigo ? "" : [...sel.options].some((o) => o.value === codigo) ? codigo : "otra";
  mostrar();
}
cups.addEventListener("input", () => distribuidoraDeCups(cups.value));
sel.addEventListener("change", mostrar);
mostrar();

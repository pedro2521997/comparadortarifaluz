// Campos de fecha en dd/mm/aaaa (components/CampoFecha.astro).

import { fechaCorta, fechaDeTexto } from "../lib/formato";

const campo = (id: string) => document.getElementById(id) as HTMLInputElement;

/** Fecha del campo en AAAA-MM-DD; null si está vacío o no es una fecha. */
export const leerFecha = (id: string): string | null => fechaDeTexto(campo(id).value);
export function ponerFecha(id: string, iso: string | undefined) {
  campo(id).value = iso ? fechaCorta(iso) : "";
}

for (const el of document.querySelectorAll<HTMLInputElement>("[data-fecha]")) {
  prepararFecha(el);
  const caja = el.parentElement!;
  const nativa = caja.querySelector<HTMLInputElement>(".fecha__nativa")!;
  const boton = caja.querySelector<HTMLButtonElement>(".fecha__boton")!;
  if (typeof nativa.showPicker !== "function") continue;
  boton.hidden = false;
  boton.addEventListener("click", () => {
    nativa.value = fechaDeTexto(el.value) ?? "";
    nativa.showPicker();
  });
  nativa.addEventListener("change", () => {
    if (nativa.value) el.value = fechaCorta(nativa.value);
  });
}

/** Lo que se escribe acaba en dd/mm/aaaa. Para los campos que se añaden después de cargar la página. */
export function prepararFecha(el: HTMLInputElement) {
  // Las barras se ponen solas: el teclado numérico del móvil no las tiene.
  el.addEventListener("input", (e) => {
    if ((e as InputEvent).inputType !== "insertText" || el.selectionStart !== el.value.length) return;
    if (/^\d{2}$|^\d{1,2}\/\d{2}$/.test(el.value)) el.value += "/";
    else el.value = el.value.replace(/\/{2,}/g, "/");
  });
  el.addEventListener("change", () => {
    const iso = fechaDeTexto(el.value);
    if (iso) el.value = fechaCorta(iso);
  });
}

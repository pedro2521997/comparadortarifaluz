// Coma decimal en los campos numéricos. Con el navegador en inglés, Chrome y Edge se comen la coma: «4,6» pasa a ser 46.
// Se cambia por un punto, que entienden en cualquier idioma. Firefox usa el idioma de la página y no lo necesita.

if (!CSS.supports("-moz-appearance", "none")) {
  const numerico = (e: Event) => e.target instanceof HTMLInputElement && e.target.type === "number";
  const escribir = (e: Event, texto: string) => {
    e.preventDefault();
    document.execCommand("insertText", false, texto);
  };
  document.addEventListener("beforeinput", (e) => {
    if (numerico(e) && e.inputType === "insertText" && e.data?.includes(",")) escribir(e, e.data.replace(",", "."));
  });
  document.addEventListener("paste", (e) => {
    const t = e.clipboardData?.getData("text").trim() ?? "";
    // «1.234,56» → 1234.56
    if (numerico(e) && /^-?[\d.]+,\d+$/.test(t)) escribir(e, t.replace(/\./g, "").replace(",", "."));
  });
}

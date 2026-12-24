/** Texto para buscar sin importar tildes ni mayúsculas: «Cómo leer» → «como leer». */
export const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

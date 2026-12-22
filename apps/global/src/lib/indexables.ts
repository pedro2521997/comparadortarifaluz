// Qué páginas de gasolineras se dejan indexar. Las demás siguen funcionando para quien llega a ellas, pero con
// noindex y fuera del sitemap: son miles de páginas con el mismo texto y otros números. Según Search Console, del
// 26 de octubre al 20 de diciembre de 2026 las 11.000 fichas trajeron 5 clics y los municipios de España y
// Francia, ninguno. En noviembre Google dejó de mostrar casi toda la web, y se quiere que valore solo lo que aporta.
// Portugal se queda: son pocas páginas y sí han traído clics.

/** Una ficha por gasolinera de España (/es/gasolinera/…). */
export const INDEXAR_FICHAS = false;

const MUNICIPIOS_INDEXABLES = new Set(["PT"]);
/** Páginas de municipio, commune o concelho (las de provincia, departamento y distrito se indexan siempre). */
export const municipioIndexable = (cc: string) => MUNICIPIOS_INDEXABLES.has(cc.toUpperCase());

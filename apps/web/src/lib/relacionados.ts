/** Los `n` siguientes al actual, dando la vuelta: cogiendo siempre los primeros, los últimos de cada grupo se
 *  quedaban sin apenas enlaces internos y Google los daba por poco importantes. */
export function enRueda<T>(lista: T[], esActual: (x: T) => boolean, n: number): T[] {
  const i = lista.findIndex(esActual);
  return [...lista.slice(i + 1), ...lista.slice(0, Math.max(i, 0))].slice(0, n);
}

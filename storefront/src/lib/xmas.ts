/**
 * Cálculo puro de la cuenta regresiva navideña.
 *
 * Se extrae del componente para poder probarlo sin renderizar Astro.
 * Trabaja con días de calendario: `Math.round` absorbe los cambios de
 * horario de verano para que el resultado sea siempre un entero exacto.
 */
export function daysUntilChristmas(now: Date): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const christmas = new Date(today.getFullYear(), 11, 25);
  return Math.round((christmas.getTime() - today.getTime()) / 86_400_000);
}

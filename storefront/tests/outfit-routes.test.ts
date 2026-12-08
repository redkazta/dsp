import { describe, expect, it } from 'vitest';
import { ROUTES, aliasToCanonical, localize } from '../src/lib/routes';

/**
 * Ruta bilingüe del configurador: el archivo real vive en `/outfit` y el
 * alias inglés `/build-your-fit` se reescribe sin cambiar la barra.
 */
describe('ruta de outfit', () => {
  it('tiene una ruta por idioma', () => {
    expect(ROUTES.outfit.es).toBe('/outfit');
    expect(ROUTES.outfit.en).toBe('/build-your-fit');
  });

  it('localize devuelve la ruta del idioma pedido', () => {
    expect(localize('es', 'outfit')).toBe('/outfit');
    expect(localize('en', 'outfit')).toBe('/build-your-fit');
  });

  it('aliasToCanonical reescribe el alias inglés al archivo canónico', () => {
    expect(aliasToCanonical('/build-your-fit')).toBe('/outfit');
  });

  it('la canónica no se reescribe a sí misma', () => {
    expect(aliasToCanonical('/outfit')).toBeNull();
  });
});

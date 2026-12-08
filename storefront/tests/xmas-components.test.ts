import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { copy } from '../src/lib/i18n';
import { daysUntilChristmas } from '../src/lib/xmas';

/**
 * Componentes navideños (WG-XMAS-04C).
 *
 * Pruebas de unidad sobre el copy compartido ES/EN, la aritmética del conteo
 * y los atributos de accesibilidad que el markup de los `.astro` debe llevar.
 */

const componentSource = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../src/components/xmas/${name}`, import.meta.url)),
    'utf8'
  );

describe('copy.xmas', () => {
  it('español e inglés exponen las mismas claves', () => {
    expect(Object.keys(copy.en.xmas).sort()).toEqual(Object.keys(copy.es.xmas).sort());
  });

  it('la plantilla de días incluye el marcador {n} en ambos idiomas', () => {
    expect(copy.es.xmas.faltan).toContain('{n}');
    expect(copy.en.xmas.faltan).toContain('{n}');
  });
});

describe('copy.checkout.xmas', () => {
  it('el banner y el resumen existen en ambos idiomas', () => {
    for (const lang of ['es', 'en'] as const) {
      expect(copy[lang].checkout.xmasBanner.trim().length).toBeGreaterThan(0);
      expect(copy[lang].checkout.xmasSummary.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('daysUntilChristmas', () => {
  it('del 24 de diciembre al 25 falta 1 día', () => {
    expect(daysUntilChristmas(new Date(2025, 11, 24))).toBe(1);
  });

  it('el 25 de diciembre son 0 días', () => {
    expect(daysUntilChristmas(new Date(2025, 11, 25))).toBe(0);
  });

  it('después de Navidad el resultado es negativo', () => {
    expect(daysUntilChristmas(new Date(2025, 11, 26))).toBeLessThan(0);
  });

  it('ignora la hora del día (días de calendario)', () => {
    expect(daysUntilChristmas(new Date(2025, 11, 24, 23, 59))).toBe(1);
    expect(daysUntilChristmas(new Date(2025, 11, 25, 0, 1))).toBe(0);
  });
});

describe('markup accesible de los componentes', () => {
  it('HolidayCountdown marca el copo y la línea como decorativos', () => {
    const source = componentSource('HolidayCountdown.astro');
    expect(source).toContain('aria-hidden');
    expect(source).toContain('christmas-line');
  });

  it('HolidayNotice marca el copo como decorativo y usa christmas-line', () => {
    const source = componentSource('HolidayNotice.astro');
    expect(source).toContain('aria-hidden');
    expect(source).toContain('christmas-line');
  });
});

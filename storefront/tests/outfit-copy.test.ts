import { describe, expect, it } from 'vitest';
import { getOutfitCopy, outfitCopy } from '../src/lib/outfit/copy';

/** Todas las hojas de un objeto como ["summary.title", "sizes.noSize", …]. */
function flattenKeys(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return [prefix];
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      flattenKeys(v, prefix ? `${prefix}.${k}` : k)
    );
  }
  return [prefix];
}

describe('outfitCopy', () => {
  it('existe en ambos idiomas', () => {
    expect(outfitCopy.es).toBeTruthy();
    expect(outfitCopy.en).toBeTruthy();
  });

  it('los títulos están en su idioma', () => {
    expect(outfitCopy.es.title).toBe('Arma tu outfit');
    expect(outfitCopy.en.title).toBe('Build your fit');
  });

  it('español e inglés tienen exactamente las mismas claves', () => {
    expect(flattenKeys(outfitCopy.en).sort()).toEqual(flattenKeys(outfitCopy.es).sort());
  });

  it('toda clave de español existe en inglés (paridad recursiva)', () => {
    const enKeys = new Set(flattenKeys(outfitCopy.en));
    for (const key of flattenKeys(outfitCopy.es)) {
      expect(enKeys.has(key), key).toBe(true);
    }
  });
});

describe('getOutfitCopy', () => {
  it('devuelve el diccionario del idioma pedido', () => {
    expect(getOutfitCopy('en').summary.title).toBe('Your outfit');
    expect(getOutfitCopy('es').summary.title).toBe('Tu outfit');
  });

  it('cae al español si el idioma no es válido', () => {
    expect(getOutfitCopy(null).title).toBe('Arma tu outfit');
    expect(getOutfitCopy('fr').title).toBe('Arma tu outfit');
  });
});

import { describe, expect, it } from 'vitest';
import { findPrintPack, PRINT_PACKS } from '../src/lib/outfit/prints';

/**
 * Registro de decals D$P: correspondencia producto↔archivos, estado flash
 * (que es una vista, no una SKU) y reglas de colocación por cara/observador.
 */

const TOPS: Array<[string, string]> = [
  ['violet', 'Camisa ¡D$P! V3 Violet'],
  ['azul-acero', 'Camisa ¡D$P! V3 Azul acero'],
  ['crimson', 'Camisa ¡D$P! V3 Crimson'],
  ['aurora', 'Camisa ¡D$P! V3 Aurora'],
  ['jade', 'Camisa ¡D$P! V3 Jade'],
];

const BOTTOMS: Array<[string, string]> = [
  ['jeans-gris', 'Jeep! Jeans gris metálico'],
  ['jeans-morado', 'Jeep! Jeans morado reflectivo'],
  ['jeans-naranja', 'Jeep! Jeans naranja reflextivo'],
];

describe('registro de estampados: 8 productos', () => {
  it('cubre exactamente 5 playeras y 3 jeans', () => {
    expect(PRINT_PACKS.filter((p) => p.geometry === 't-shirt')).toHaveLength(5);
    expect(PRINT_PACKS.filter((p) => p.geometry === 'jeans')).toHaveLength(3);
  });

  it.each([...TOPS, ...BOTTOMS])('encuentra el pack de %s por nombre y slot', (key, name) => {
    const slot = key.startsWith('jeans') ? 'bottoms' : 'tops';
    const pack = findPrintPack(name, slot);
    expect(pack).not.toBeNull();
    expect(pack!.key).toBe(key);
  });

  it('no cruza playeras con jeans aunque coincida color (morado)', () => {
    expect(findPrintPack('Jeans morado reflectivo', 'tops')).toBeNull();
    expect(findPrintPack('Camisa V3 Violet', 'bottoms')).toBeNull();
  });
});

describe('playeras: pecho y flash', () => {
  it('solo azul acero y aurora tienen variante flash de frente', () => {
    const flashTops = ['azul-acero', 'aurora'];
    for (const [key] of TOPS) {
      const pack = PRINT_PACKS.find((p) => p.key === key)!;
      expect(pack.chest).toBeTruthy();
      const hasFlash = Boolean(pack.chest!.files.flash);
      expect(hasFlash).toBe(flashTops.includes(key));
      expect(pack.flash.front).toBe(flashTops.includes(key));
      expect(pack.flash.back).toBe(false); // las playeras no repiten estampado atrás
    }
  });

  it('todas las URLs apuntan a /textures/outfit/', () => {
    for (const pack of PRINT_PACKS) {
      const files = pack.chest
        ? [pack.chest.files.normal, pack.chest.files.flash]
        : (pack.legs ?? []).flatMap((l) => [l.files.normal, l.files.flash]);
      for (const url of files) {
        if (url) expect(url.startsWith('/textures/outfit/')).toBe(true);
      }
    }
  });
});

describe('jeans: decals independientes por cara y lado', () => {
  it('gris: frente sin flash, espalda con flash; 2 decals por cara', () => {
    const gris = PRINT_PACKS.find((p) => p.key === 'jeans-gris')!;
    const front = gris.legs!.filter((l) => l.face === 'front');
    const back = gris.legs!.filter((l) => l.face === 'back');
    expect(front).toHaveLength(2);
    expect(back).toHaveLength(2);
    expect(gris.flash.front).toBe(false);
    expect(gris.flash.back).toBe(true);
    expect(front.every((l) => !l.files.flash)).toBe(true); // sin flash frontal gris
    expect(back.every((l) => Boolean(l.files.flash))).toBe(true);
  });

  it('morado: frente y espalda con flash, L/R independientes', () => {
    const morado = PRINT_PACKS.find((p) => p.key === 'jeans-morado')!;
    expect(morado.flash.front).toBe(true);
    expect(morado.flash.back).toBe(true);
    expect(morado.legs!.filter((l) => l.face === 'front')).toHaveLength(2);
    expect(morado.legs!.filter((l) => l.face === 'back')).toHaveLength(2);
    expect(morado.legs!.every((l) => Boolean(l.files.flash))).toBe(true);
  });

  it('naranja: solo frente, alto a la derecha y bajo a la izquierda (sin espalda)', () => {
    const naranja = PRINT_PACKS.find((p) => p.key === 'jeans-naranja')!;
    expect(naranja.flash.front).toBe(true);
    expect(naranja.flash.back).toBe(false);
    expect(naranja.legs!.some((l) => l.face === 'back')).toBe(false);
    expect(naranja.legs!.filter((l) => l.face === 'front')).toHaveLength(2);

    const high = naranja.legs!.find((l) => l.vertical === 'high')!;
    const low = naranja.legs!.find((l) => l.vertical === 'low')!;
    expect(high.observerSide).toBe('right');
    expect(low.observerSide).toBe('left');
    expect(high.files.flash).toBeTruthy();
    expect(low.files.flash).toBeTruthy();
  });

  it('gris/morado: alto a la izquierda y bajo a la derecha del observador', () => {
    for (const key of ['jeans-gris', 'jeans-morado']) {
      const pack = PRINT_PACKS.find((p) => p.key === key)!;
      const front = pack.legs!.filter((l) => l.face === 'front');
      expect(front.find((l) => l.vertical === 'high')!.observerSide).toBe('left');
      expect(front.find((l) => l.vertical === 'low')!.observerSide).toBe('right');
    }
  });
});

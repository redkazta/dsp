import { describe, expect, it } from 'vitest';
import {
  buildManifest,
  categoryToGarment,
  classifyView,
  isFlashShot,
} from '../src/lib/outfit/manifest';

/**
 * Manifiesto de activos visuales.
 *
 * La vista de cada foto sale solo de información verificable (nombre de
 * archivo / alt). Si nada coincide se queda en `unknown` con confianza baja:
 * nunca se asume que la primera foto es el frente.
 */
describe('classifyView', () => {
  it('reconoce el frente por el nombre de archivo', () => {
    const result = classifyView('/img/camisas/camisa-dsp-2-01-frente.jpg');
    expect(result.view).toBe('front');
    expect(result.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('reconoce la espalda por el nombre de archivo', () => {
    expect(classifyView('/img/camisas/camisa-dsp-2-02-espalda.jpg').view).toBe('back');
  });

  it('una toma con flash sigue siendo frente y marca flash', () => {
    const url = '/img/camisas/camisa-dsp-2-03-frente-flash.jpg';
    expect(classifyView(url).view).toBe('front');
    expect(isFlashShot(url)).toBe(true);
  });

  it('una foto sin coincidencias queda en unknown con confianza baja', () => {
    const result = classifyView('/img/camisas/camisa-dsp-2.jpg');
    expect(result.view).toBe('unknown');
    expect(result.confidence).toBeLessThanOrEqual(0.3);
  });
});

describe('isFlashShot', () => {
  it('`no_flash` no cuenta como flash', () => {
    expect(isFlashShot('camisa-01-frente-no_flash.jpg')).toBe(false);
    expect(isFlashShot('camisa-03-frente-flash.jpg')).toBe(true);
  });
});

describe('categoryToGarment', () => {
  it('mapea camisas al torso', () => {
    expect(categoryToGarment('camisas')).toEqual({ category: 'tops', zone: 'torso' });
  });

  it('mapea jeans a las piernas', () => {
    expect(categoryToGarment('jeans')).toEqual({ category: 'bottoms', zone: 'legs' });
  });

  it('devuelve null para categorías que no sabe vestir', () => {
    expect(categoryToGarment('accesorios')).toBeNull();
  });
});

describe('buildManifest', () => {
  it('prefiere el frente sin flash y toma la espalda de su foto', () => {
    const manifest = buildManifest({
      productId: 'p1',
      categorySlug: 'camisas',
      categoryName: 'Camisas',
      images: [
        { url: '/img/camisas/camisa-dsp-2-03-frente-flash.jpg' },
        { url: '/img/camisas/camisa-dsp-2-01-frente.jpg' },
        { url: '/img/camisas/camisa-dsp-2-02-espalda.jpg' },
      ],
    });

    expect(manifest).not.toBeNull();
    expect(manifest!.category).toBe('tops');
    expect(manifest!.zone).toBe('torso');
    expect(manifest!.front?.url).toBe('/img/camisas/camisa-dsp-2-01-frente.jpg');
    expect(manifest!.front?.flash).toBe(false);
    expect(manifest!.back?.url).toBe('/img/camisas/camisa-dsp-2-02-espalda.jpg');
  });

  it('devuelve null cuando la categoría no se puede vestir', () => {
    expect(
      buildManifest({
        productId: 'p1',
        categorySlug: 'accesorios',
        images: [{ url: '/img/x.jpg' }],
      })
    ).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { isStaticAsset } from '../src/lib/assets';

describe('isStaticAsset', () => {
  it('deja pasar los assets y endpoints de Vercel', () => {
    // Analytics: si el middleware lo procesa, Astro responde su 404 y el
    // script de medición nunca carga.
    expect(isStaticAsset('/_vercel/insights/script.js')).toBe(true);
    expect(isStaticAsset('/_vercel/speed-insights/script.js')).toBe(true);
    expect(isStaticAsset('/_astro/index.naATOJOh.css')).toBe(true);
    expect(isStaticAsset('/_image?href=x.png')).toBe(true);
    expect(isStaticAsset('/favicon.ico')).toBe(true);
    expect(isStaticAsset('/robots.txt')).toBe(true);
  });

  it('no deja pasar páginas ni la API', () => {
    expect(isStaticAsset('/')).toBe(false);
    expect(isStaticAsset('/tienda')).toBe(false);
    expect(isStaticAsset('/producto/camisa')).toBe(false);
    expect(isStaticAsset('/api/checkout')).toBe(false);
    expect(isStaticAsset('/api/coupon')).toBe(false);
  });
});

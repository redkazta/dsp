// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  availableSizes,
  loadOutfit,
  needsSizeChoice,
  reconcileOutfit,
  saveOutfit,
  slotForCategory,
  summarize,
  validatePurchase,
  variantForSize,
} from '../src/lib/outfit/state';
import type { OutfitProduct, OutfitVariant } from '../src/lib/outfit/types';

/**
 * Estado del outfit: sin DOM ni red. El precio y el stock salen del catálogo
 * real; estas funciones solo resumen y validan.
 */

function variant(
  id: string,
  size: string | null,
  stock: number,
  price = 35
): OutfitVariant {
  return { id, name: size ? `${size} · Negro` : 'Unitalla', size, color: 'Negro', price, stock };
}

function product(partial: Partial<OutfitProduct> & Pick<OutfitProduct, 'id'>): OutfitProduct {
  return {
    id: partial.id,
    slug: partial.slug ?? partial.id,
    name: partial.name ?? 'Pieza',
    categorySlug: partial.categorySlug ?? 'camisas',
    categoryName: partial.categoryName ?? 'Camisas',
    price: partial.price ?? 0,
    image: partial.image ?? null,
    images: partial.images ?? [],
    soldOut: partial.soldOut ?? false,
    variants: partial.variants ?? [],
  };
}

const top = product({
  id: 'top-1',
  name: 'Camisa D$P',
  price: 35,
  variants: [variant('t-s', 'S', 3), variant('t-m', 'M', 2), variant('t-l', 'L', 1)],
});

const topSoldOutSize = product({
  id: 'top-2',
  name: 'Camisa agotada en XS',
  price: 40,
  variants: [variant('t2-s', 'S', 2), variant('t2-xs', 'XS', 0)],
});

const jeans = product({
  id: 'jeans-1',
  name: 'Jeans D$P',
  categorySlug: 'jeans',
  categoryName: 'Jeans',
  price: 65,
  variants: [variant('j-unit', 'Unitalla', 4, 65)],
});

const jeansSoldOut = product({
  id: 'jeans-2',
  name: 'Jeans agotado',
  categorySlug: 'jeans',
  categoryName: 'Jeans',
  price: 65,
  soldOut: true,
  variants: [variant('j2-unit', 'Unitalla', 0, 65)],
});

const catalog = [top, topSoldOutSize, jeans, jeansSoldOut];

describe('slotForCategory', () => {
  it('mapea tops y bottoms', () => {
    expect(slotForCategory('camisas')).toBe('tops');
    expect(slotForCategory('playeras')).toBe('tops');
    expect(slotForCategory('jeans')).toBe('bottoms');
    expect(slotForCategory('pantalones')).toBe('bottoms');
  });

  it('devuelve null para categorías ajenas', () => {
    expect(slotForCategory('accesorios')).toBeNull();
    expect(slotForCategory(null)).toBeNull();
  });
});

describe('summarize', () => {
  it('suma el total y cuenta las piezas seleccionadas', () => {
    const summary = summarize({ tops: 'top-1', bottoms: 'jeans-1' }, catalog);
    expect(summary.count).toBe(2);
    expect(summary.total).toBe(35 + 65);
    expect(summary.items.map((i) => i.slot)).toEqual(['tops', 'bottoms']);
    expect(summary.soldOut).toEqual([]);
  });

  it('ignora ids que no existen en el catálogo', () => {
    const summary = summarize({ tops: 'no-existe', bottoms: 'jeans-1' }, catalog);
    expect(summary.count).toBe(1);
    expect(summary.total).toBe(65);
  });

  it('reporta las piezas agotadas', () => {
    expect(summarize({ bottoms: 'jeans-2' }, catalog).soldOut).toEqual(['jeans-2']);
  });
});

describe('availableSizes y needsSizeChoice', () => {
  it('solo oferta tallas con stock', () => {
    expect(availableSizes(top)).toEqual(['S', 'M', 'L']);
    expect(availableSizes(topSoldOutSize)).toEqual(['S']);
  });

  it('pide talla cuando hay tallas disponibles', () => {
    expect(needsSizeChoice(top)).toBe(true);
    expect(needsSizeChoice(jeansSoldOut)).toBe(false);
  });
});

describe('variantForSize', () => {
  it('elige la variante de la talla pedida', () => {
    expect(variantForSize(top, 'M')?.id).toBe('t-m');
  });

  it('sin talla devuelve la primera con stock', () => {
    expect(variantForSize(jeans, null)?.id).toBe('j-unit');
  });
});

describe('validatePurchase', () => {
  it('acepta el outfit cuando cada pieza tiene talla', () => {
    const result = validatePurchase(
      summarize({ tops: 'top-1', bottoms: 'jeans-1' }, catalog).items,
      [
        { productId: 'top-1', size: 'M' },
        { productId: 'jeans-1', size: 'Unitalla' },
      ]
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items.map((i) => i.variant.id)).toEqual(['t-m', 'j-unit']);
    }
  });

  it('marca missing cuando falta elegir talla', () => {
    const result = validatePurchase(summarize({ tops: 'top-1' }, catalog).items, []);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.missing).toContain('top-1');
      expect(result.unavailable).toEqual([]);
    }
  });

  it('detecta una pieza agotada', () => {
    const result = validatePurchase(
      summarize({ bottoms: 'jeans-2' }, catalog).items,
      [{ productId: 'jeans-2', size: null }]
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.soldOut).toContain('jeans-2');
  });

  it('marca unavailable cuando la variante elegida no tiene stock', () => {
    const result = validatePurchase(summarize({ tops: 'top-2' }, catalog).items, [
      { productId: 'top-2', size: 'XS' },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.unavailable).toContain('top-2');
      expect(result.missing).toEqual([]);
      expect(result.soldOut).toEqual([]);
    }
  });
});

describe('saveOutfit / loadOutfit', () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', {
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      getItem: (k: string) => store[k] ?? null,
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        store = {};
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('guarda y recupera la selección', () => {
    saveOutfit({ tops: 'top-1', bottoms: 'jeans-1' });
    expect(loadOutfit()).toEqual({ version: 1, tops: 'top-1', bottoms: 'jeans-1' });
  });

  it('devuelve null si no hay nada guardado', () => {
    expect(loadOutfit()).toBeNull();
  });
});

describe('reconcileOutfit', () => {
  it('descarta ids que ya no están en el catálogo', () => {
    const result = reconcileOutfit(
      { version: 1, tops: 'top-retirado', bottoms: 'jeans-1' },
      catalog
    );
    expect(result.selection).toEqual({ tops: null, bottoms: 'jeans-1' });
    expect(result.removed).toEqual(['top-retirado']);
  });

  it('conserva la selección válida completa', () => {
    const result = reconcileOutfit(
      { version: 1, tops: 'top-1', bottoms: 'jeans-1' },
      catalog
    );
    expect(result.selection).toEqual({ tops: 'top-1', bottoms: 'jeans-1' });
    expect(result.removed).toEqual([]);
  });
});

/**
 * Estado del outfit: quitar/poner prendas, total y validación de compra.
 *
 * Es puro (sin DOM, sin red): recibe productos del catálogo real y devuelve el
 * resumen comercial. El precio **nunca** sale del personaje 3D ni de estas
 * funciones creativas: se recalcula en `/api/checkout` con esta misma lista de
 * `variantId`.
 */
import type { OutfitProduct, OutfitVariant, SavedOutfit } from './types';

export const OUTFIT_STORAGE_KEY = 'dsp_outfit';
const STORAGE_VERSION = 1;

/** Categoría → slot del outfit. */
export function slotForCategory(categorySlug: string | null): 'tops' | 'bottoms' | null {
  const key = String(categorySlug ?? '').toLowerCase();
  if (/camisa|playera|shirt|tee/.test(key)) return 'tops';
  if (/jean|denim|pantal/.test(key)) return 'bottoms';
  return null;
}

export interface OutfitItem {
  product: OutfitProduct;
  slot: 'tops' | 'bottoms';
}

export interface OutfitSummary {
  items: OutfitItem[];
  count: number;
  total: number;
  soldOut: string[];
}

/** Arma el resumen a partir de los ids seleccionados y el catálogo cargado. */
export function summarize(
  selection: { tops?: string | null; bottoms?: string | null },
  catalog: OutfitProduct[]
): OutfitSummary {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const items: OutfitItem[] = [];

  if (selection.tops) {
    const product = byId.get(selection.tops);
    if (product) items.push({ product, slot: 'tops' });
  }
  if (selection.bottoms) {
    const product = byId.get(selection.bottoms);
    if (product) items.push({ product, slot: 'bottoms' });
  }

  return {
    items,
    count: items.length,
    total: items.reduce((sum, i) => sum + i.product.price, 0),
    soldOut: items.filter((i) => i.product.soldOut).map((i) => i.product.id),
  };
}

/** Tallas ofertadas por un producto (solo variantes con stock). */
export function availableSizes(product: OutfitProduct): string[] {
  return [...new Set(product.variants.filter((v) => v.stock > 0 && v.size).map((v) => v.size!))];
}

/** ¿Este producto se compra sin elegir talla? (variante única sin talla). */
export function needsSizeChoice(product: OutfitProduct): boolean {
  return availableSizes(product).length > 0;
}

/**
 * Variante que corresponde a una talla en un producto. Prefiere la de stock;
 * si el color se fijó antes, lo respeta.
 */
export function variantForSize(
  product: OutfitProduct,
  size: string | null,
  color?: string | null
): OutfitVariant | null {
  const pool = product.variants.filter((v) => !color || v.color === color);
  const withStock = pool.filter((v) => v.stock > 0);

  if (!size) {
    // Sin talla: la primera variante con stock (jeans Unitalla, por ejemplo).
    return withStock[0] ?? pool[0] ?? null;
  }
  return withStock.find((v) => v.size === size) ?? pool.find((v) => v.size === size) ?? null;
}

export interface SizeChoice {
  productId: string;
  size: string | null;
}

export type OutfitValidation =
  | { ok: true; items: { product: OutfitProduct; variant: OutfitVariant }[] }
  | { ok: false; missing: string[]; soldOut: string[]; unavailable: string[] };

/**
 * Valida que cada producto tenga una variante comprable. Devuelve exactamente
 * qué falta para que la interfaz no afirme un éxito parcial.
 */
export function validatePurchase(
  items: OutfitItem[],
  choices: SizeChoice[]
): OutfitValidation {
  const missing: string[] = [];
  const soldOut: string[] = [];
  const unavailable: string[] = [];

  const resolved: { product: OutfitProduct; variant: OutfitVariant }[] = [];

  for (const { product } of items) {
    if (product.soldOut) {
      soldOut.push(product.id);
      continue;
    }

    const choice = choices.find((c) => c.productId === product.id);
    const size = choice?.size ?? null;

    if (needsSizeChoice(product) && !size) {
      missing.push(product.id);
      continue;
    }

    const variant = variantForSize(product, size);
    if (!variant || variant.stock <= 0) {
      unavailable.push(product.id);
      continue;
    }

    resolved.push({ product, variant });
  }

  if (missing.length || soldOut.length || unavailable.length) {
    return { ok: false, missing, soldOut, unavailable };
  }
  return { ok: true, items: resolved };
}

// ---------------------------------------------------------------------------
// Persistencia ligera (solo ids + versión)
// ---------------------------------------------------------------------------

export function saveOutfit(selection: { tops?: string | null; bottoms?: string | null }): void {
  if (typeof localStorage === 'undefined') return;
  const payload: SavedOutfit = {
    version: STORAGE_VERSION,
    tops: selection.tops ?? null,
    bottoms: selection.bottoms ?? null,
  };
  try {
    localStorage.setItem(OUTFIT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* modo privado: el outfit no se persiste, pero la sesión sigue */
  }
}

export function loadOutfit(): SavedOutfit | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = JSON.parse(localStorage.getItem(OUTFIT_STORAGE_KEY) ?? 'null');
    if (!raw || raw.version !== STORAGE_VERSION) return null;
    return {
      version: STORAGE_VERSION,
      tops: typeof raw.tops === 'string' ? raw.tops : null,
      bottoms: typeof raw.bottoms === 'string' ? raw.bottoms : null,
    };
  } catch {
    return null;
  }
}

/**
 * Filtra un outfit guardado contra el catálogo actual: descarta productos
 * retirados y conserva los compatibles.
 */
export function reconcileOutfit(
  saved: SavedOutfit,
  catalog: OutfitProduct[]
): { selection: { tops: string | null; bottoms: string | null }; removed: string[] } {
  const ids = new Set(catalog.map((p) => p.id));
  const removed: string[] = [];

  const tops = saved.tops && ids.has(saved.tops) ? saved.tops : null;
  if (saved.tops && !tops) removed.push(saved.tops);

  const bottoms = saved.bottoms && ids.has(saved.bottoms) ? saved.bottoms : null;
  if (saved.bottoms && !bottoms) removed.push(saved.bottoms);

  return { selection: { tops, bottoms }, removed };
}

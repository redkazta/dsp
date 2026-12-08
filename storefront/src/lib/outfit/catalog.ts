/**
 * Adaptador del catálogo real para el configurador.
 *
 * No existe un catálogo paralelo: se reutiliza `getProducts`/`getCategories`
 * de Supabase y se reduce cada pieza a lo que la interfaz necesita. Precio,
 * stock y tallas salen de `product_variants`; el precio mostrado pasa por
 * `demoPrice` igual que en la tienda.
 */
import { getProducts, getCategories, TENANT_SLUG } from '../supabase';
import { demoPrice } from '../demo';
import { liveVariants, cardStockState } from '../product-variants';
import { productName } from '../product-texts';
import { classifyView, isFlashShot } from './manifest';
import type { OutfitProduct, OutfitVariant } from './types';
import type { Lang } from '../i18n';

/** Categorías del outfit y su slug real en el catálogo. */
export const OUTFIT_SLOTS = [
  { slot: 'tops' as const, match: /(camisa|playera|shirt|tee)/i },
  { slot: 'bottoms' as const, match: /(jean|denim|pantal)/i },
];

export interface OutfitCatalog {
  products: OutfitProduct[];
  byCategory: { tops: OutfitProduct[]; bottoms: OutfitProduct[] };
  categories: { id: string; name: string; slug: string | null }[];
}

function toOutfitProduct(raw: any, lang: Lang): OutfitProduct | null {
  if (!raw || raw.is_deleted || !raw.is_active) return null;

  const category = Array.isArray(raw.categories) ? raw.categories[0] : raw.categories;
  const variants = liveVariants(raw.product_variants);
  const stock = cardStockState(raw.product_variants);

  // Fotos: se prefieren las tomas sin flash y se ordenan frente → espalda.
  const images = [...(raw.product_images ?? [])]
    .map((img: any) => ({ url: String(img.url), alt: img.alt_text ?? null }))
    .filter((img: any) => Boolean(img.url));

  const ordered = images
    .map((img: any) => {
      const { view, confidence } = classifyView(img.url, img.alt);
      return { ...img, view, confidence, flash: isFlashShot(`${img.url} ${img.alt ?? ''}`) };
    })
    .sort((a: any, b: any) => {
      const rank = (v: string) => (v === 'front' ? 0 : v === 'back' ? 1 : v === 'side' ? 2 : 3);
      return Number(a.flash) - Number(b.flash) || rank(a.view) - rank(b.view) || b.confidence - a.confidence;
    })
    .map((img: any) => img.url);

  const list: OutfitVariant[] = variants.map((v: any) => ({
    id: String(v.id),
    name: String(v.name ?? ''),
    size: v.size ? String(v.size) : null,
    color: v.color ? String(v.color) : null,
    price: demoPrice(Number(v.price) || 0),
    stock: Number(v.stock) || 0,
  }));

  return {
    id: String(raw.id),
    slug: raw.slug ?? null,
    name: productName(raw, lang),
    categorySlug: category?.slug ?? null,
    categoryName: category?.name ?? null,
    price: list[0]?.price ?? demoPrice(Number(raw.base_price) || 0),
    image: ordered[0] ?? null,
    images: ordered,
    soldOut: stock.soldOut || list.every((v) => v.stock <= 0),
    variants: list,
  };
}

/** Carga el catálogo utilizable por el configurador (playeras y jeans). */
export async function loadOutfitCatalog(lang: Lang): Promise<OutfitCatalog> {
  const [cats, first, second] = await Promise.all([
    getCategories(TENANT_SLUG),
    getProducts(TENANT_SLUG, { page: 1, limit: 48, sort: 'newest' }),
    getProducts(TENANT_SLUG, { page: 1, limit: 48, sort: 'newest', categoryId: undefined }),
  ]);

  const categoryRows = (cats?.data ?? []) as any[];

  // Se aceptan productos que traigan su propia categoría; el segundo fetch
  // cubre el caso de catálogos que paginan.
  const merged = new Map<string, any>();
  for (const row of [...(first?.data ?? []), ...(second?.data ?? [])]) {
    if (row?.id) merged.set(row.id, row);
  }

  const products = [...merged.values()]
    .map((row) => toOutfitProduct(row, lang))
    .filter(Boolean) as OutfitProduct[];

  const byCategory = { tops: [] as OutfitProduct[], bottoms: [] as OutfitProduct[] };

  for (const product of products) {
    const key = `${product.categorySlug ?? ''} ${product.categoryName ?? ''}`;
    if (OUTFIT_SLOTS[0].match.test(key)) byCategory.tops.push(product);
    else if (OUTFIT_SLOTS[1].match.test(key)) byCategory.bottoms.push(product);
  }

  return {
    products,
    byCategory,
    categories: categoryRows.map((c: any) => ({
      id: String(c.id),
      name: String(c.name ?? ''),
      slug: c.slug ?? null,
    })),
  };
}

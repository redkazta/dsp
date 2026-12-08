/**
 * Manifiesto de activos visuales.
 *
 * Decide **qué representa cada fotografía** usando solo información
 * verificable: el nombre del archivo y el texto alternativo que ya guarda el
 * catálogo (`01-frente`, `02-espalda`, `03-frente-flash`, «frente con flash»…).
 * No se asume que la primera foto sea el frente: si nada coincide, la vista
 * queda en `unknown` y la confianza baja.
 *
 * Este módulo es puro y se prueba en `tests/outfit-manifest.test.ts`.
 */
import type { GarmentCategory, GarmentView } from './types';

/** Normaliza acentos y mayúsculas para comparar nombres de archivo. */
function normalize(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** ¿La toma tiene el flash encendido? `no_flash` cuenta como apagado. */
export function isFlashShot(urlOrAlt: string): boolean {
  return /flash/.test(normalize(urlOrAlt).replace(/no[_-]?flash/g, ''));
}

/**
 * Vista de una foto según nombre de archivo y alt. La confianza acompaña:
 * - 0.95 nombre de archivo explícito en español o inglés,
 * - 0.7  alt explícito sin nombre de archivo,
 * - 0.25 portada sin coincidencia (queda `unknown`).
 */
export function classifyView(url: string, altText?: string | null): {
  view: GarmentView;
  confidence: number;
} {
  const file = normalize(url);
  const alt = normalize(altText ?? '');

  const byName = (patterns: RegExp[]): boolean =>
    patterns.some((re) => re.test(file));
  const byAlt = (patterns: RegExp[]): boolean =>
    patterns.some((re) => re.test(alt));

  if (byName([/espalda/, /\bback\b/, /-back/, /rear/])) return { view: 'back', confidence: 0.95 };
  if (byName([/frente/, /\bfront\b/, /-front/])) return { view: 'front', confidence: 0.95 };
  if (byName([/lateral/, /\bside\b/, /perfil/])) return { view: 'side', confidence: 0.9 };
  if (byName([/detalle/, /\bdetail\b/, /estampa/, /close/])) return { view: 'detail', confidence: 0.9 };

  if (byAlt([/espalda/, /\bback\b/])) return { view: 'back', confidence: 0.7 };
  if (byAlt([/frente/, /\bfront\b/])) return { view: 'front', confidence: 0.7 };
  if (byAlt([/lateral/, /\bside\b/])) return { view: 'side', confidence: 0.65 };
  if (byAlt([/detalle/, /\bdetail\b/])) return { view: 'detail', confidence: 0.6 };

  return { view: 'unknown', confidence: 0.25 };
}

export interface ImageEntry {
  url: string;
  view: GarmentView;
  confidence: number;
  flash: boolean;
}

export interface AssetManifest {
  productId: string;
  category: GarmentCategory;
  zone: 'torso' | 'legs';
  images: ImageEntry[];
  /** Vista elegida como portada del panel (frente limpia si existe). */
  front: ImageEntry | null;
  back: ImageEntry | null;
  /** Confianza global del manifiesto (mínimo entre las vistas clave). */
  confidence: number;
}

/** Categorías de producto que el configurador sabe vestir. */
export function categoryToGarment(categorySlug: string | null, categoryName?: string | null): {
  category: GarmentCategory;
  zone: 'torso' | 'legs';
} | null {
  const key = normalize(`${categorySlug ?? ''} ${categoryName ?? ''}`);
  if (/(camisa|playera|shirt|tee\b|tshirt|top)/.test(key)) return { category: 'tops', zone: 'torso' };
  if (/(jean|pantalon|pant|bottom|denim)/.test(key)) return { category: 'bottoms', zone: 'legs' };
  if (/(hoodie|sudadera|chamarra|jacket|outer)/.test(key)) return { category: 'outerwear', zone: 'torso' };
  if (/(gorra|cap|hat|headwear)/.test(key)) return { category: 'headwear', zone: 'torso' };
  return null;
}

/**
 * Construye el manifiesto de un producto. Se prefiere la foto **sin flash**
 * para la textura: la toma con flash es para la animación de la ficha, no
 * para vestir al personaje.
 */
export function buildManifest(input: {
  productId: string;
  categorySlug: string | null;
  categoryName?: string | null;
  images: { url: string; alt?: string | null }[];
}): AssetManifest | null {
  const mapped = categoryToGarment(input.categorySlug, input.categoryName ?? null);
  if (!mapped) return null;

  const entries: ImageEntry[] = input.images.map((img) => {
    const { view, confidence } = classifyView(img.url, img.alt ?? null);
    return { url: img.url, view, confidence, flash: isFlashShot(`${img.url} ${img.alt ?? ''}`) };
  });

  /** Prefiere sin flash; entre iguales, la de mayor confianza. */
  const pick = (view: GarmentView): ImageEntry | null => {
    const candidates = entries.filter((e) => e.view === view && !e.flash);
    if (candidates.length === 0) return null;
    return candidates.sort((a, b) => b.confidence - a.confidence)[0];
  };

  // Portada: frente identificada o, si no hay, la primera foto (confianza baja).
  const front = pick('front') ?? entries[0] ?? null;
  const back = pick('back');

  const confidence = front
    ? Math.min(front.confidence, back ? Math.max(back.confidence, 0.5) : 0.6)
    : 0.2;

  return {
    productId: input.productId,
    category: mapped.category,
    zone: mapped.zone,
    images: entries,
    front,
    back,
    confidence: Number(confidence.toFixed(2)),
  };
}

/** Nivel legible a partir de la confianza. */
export function confidenceLevel(confidence: number): 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE' {
  if (confidence >= 0.9) return 'HIGH';
  if (confidence >= 0.6) return 'MEDIUM';
  if (confidence > 0.2) return 'LOW';
  return 'UNAVAILABLE';
}

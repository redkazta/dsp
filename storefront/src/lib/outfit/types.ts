import type { PrintPack } from './prints';

/**
 * Contratos del configurador "ARMA TU OUTFIT / BUILD YOUR FIT".
 *
 * Todo lo que vive en `lib/outfit/` es puro: no importa Three.js ni toca el
 * DOM salvo en `avatar.ts` (que es un builder de escena, no un renderer).
 * Así se puede probar con Vitest y sustituir el proveedor de prendas por uno
 * preparado con IA sin tocar el carrito, el selector ni la interfaz.
 *
 * El producto comercial sigue siendo la fuente de verdad de precio, stock y
 * tallas. `GarmentAsset` solo describe **cómo se ve** la prenda.
 */

/** Zonas del cuerpo que el configurador sabe vestir. */
export type BodyZone = 'torso' | 'legs' | 'head' | 'feet';

/** Categorías compatibles hoy. El resto existe para no cerrar la puerta. */
export type GarmentCategory = 'tops' | 'bottoms' | 'outerwear' | 'headwear' | 'accessories';

/** Confianza del activo visual (controla cómo se pinta la prenda). */
export type AssetConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';

/** Origen del procesamiento del activo. */
export type AssetOrigin = 'procedural-web' | 'preprocessed-ai' | 'manual';

/** Qué parte de la prenda representa una fotografía. */
export type GarmentView = 'front' | 'back' | 'side' | 'detail' | 'unknown';

export type GarmentGeometryKind = 't-shirt' | 'jeans';

/**
 * Contrato de un activo visual de prenda (esquema independiente del producto
 * comercial). Los campos opcionales pueden llegar vacíos hoy y llenarse cuando
 * un proveedor preprocesado los entregue.
 */
export interface GarmentAsset {
  /** Producto comercial al que representa. */
  productId: string;
  /** Variante visual (normalmente el id de `product_variants`). */
  visualVariantId?: string | null;
  category: GarmentCategory;
  zone: BodyZone;
  /** Tipo de geometría de la prenda (t-shirt, jeans…). */
  geometry: GarmentGeometryKind;
  /** Versión del activo: invalida cachés cuando cambia el procesamiento. */
  version: number;
  origin: AssetOrigin;

  /** URLs originales que se usaron para construir el activo. */
  sourceImages: { url: string; view: GarmentView }[];

  /** Texturas (data URLs) listas para un `CanvasTexture`. */
  textures?: {
    front?: string | null;
    back?: string | null;
    side?: string | null;
    sleeveLeft?: string | null;
    sleeveRight?: string | null;
    legLeft?: string | null;
    legRight?: string | null;
  };

  /** Color base estimado de la tela (solo la prenda, sin fondo). */
  baseColor: string;
  confidence: AssetConfidence;

  /** Dimensiones de la textura base generada. */
  size?: { width: number; height: number };

  /** Parámetros de escala finos que puede afinar un proveedor futuro. */
  scale?: { x: number; y: number };

  /** Modelo 3D opcional (GLB/GLTF) para una fase posterior. */
  modelUrl?: string | null;

  /** Pack de decals curados (estampados transparentes D$P) cuando aplica. */
  printPack?: PrintPack | null;

  /** Fecha de generación (ISO) y hash del recurso original. */
  generatedAt?: string;
  sourceHash?: string;
}

/**
 * Proveedor de activos visuales. Hoy se implementa con Canvas + heurísticas
 * (`ProceduralWebGarmentProvider`); en el futuro puede ser
 * `PreprocessedAIGarmentProvider` sin cambiar el resto del sistema.
 */
export interface GarmentAssetProvider {
  /** Devuelve el activo de una prenda, o `null` si no se puede representar. */
  resolve(input: GarmentResolveInput, signal?: AbortSignal): Promise<GarmentAsset | null>;
}

export interface GarmentResolveInput {
  productId: string;
  category: GarmentCategory;
  name: string;
  baseColorHint?: string | null;
  images: { url: string; view: GarmentView; confidence: number }[];
}

/** Pieza mínima que el configurador necesita del catálogo real. */
export interface OutfitProduct {
  id: string;
  slug: string | null;
  name: string;
  categorySlug: string | null;
  categoryName: string | null;
  price: number;
  image: string | null;
  images: string[];
  soldOut: boolean;
  variants: OutfitVariant[];
}

export interface OutfitVariant {
  id: string;
  name: string;
  size: string | null;
  color: string | null;
  price: number;
  stock: number;
}

/** Lo que el usuario armó. Solo identificadores: nunca precios. */
export interface OutfitSelection {
  tops?: string | null;
  bottoms?: string | null;
}

/** Preferencias persistidas del outfit. */
export interface SavedOutfit {
  version: 1;
  tops: string | null;
  bottoms: string | null;
}

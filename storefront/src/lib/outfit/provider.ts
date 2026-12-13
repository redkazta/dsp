/**
 * `ProceduralWebGarmentProvider`
 *
 * Proveedor de activos visuales que construye texturas cacheadas on-demand a
 * partir de las fotos reales del catálogo, con Canvas API. Nada de IA ni
 * servicios externos.
 *
 * Reglas:
 * - Si CORS impide leer píxeles, no se rompe la compra: devuelve un activo de
 *   confianza LOW con solo el color de tela (`UNAVAILABLE` si tampoco eso).
 * - La caché vive en memoria y por `productId + versión`; una selección nueva
 *   cancela la anterior (`Signal`).
 * - Nunca se modifican las fotos originales.
 */
import {
  buildBottomTextures,
  buildTopTexture,
  segment,
  toWorkingImage,
} from './segment';
import { buildManifest, confidenceLevel } from './manifest';
import { findPrintPack } from './prints';
import type {
  AssetConfidence,
  GarmentAsset,
  GarmentAssetProvider,
  GarmentGeometryKind,
  GarmentResolveInput,
} from './types';

export const ASSET_VERSION = 3;
const TEXTURE_SIZE = 512;

/** Caché en memoria de texturas procesadas (por activo + versión). */
const cache = new Map<string, GarmentAsset>();

export function clearAssetCache(): void {
  cache.clear();
}

/** Carga una imagen externa como `HTMLImageElement` respetando CORS. */
export function loadImage(url: string, crossOrigin = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
    img.src = url;
  });
}

/** Color de respaldo por nombre/categoría cuando no hay textura utilizable. */
function fallbackColor(name: string, geometry: GarmentGeometryKind): string {
  const key = name.toLowerCase();
  if (/gris|metal/.test(key)) return '#3a3f45';
  if (/morad|violet/.test(key)) return '#2a0b3a';
  if (/naranja/.test(key)) return '#3a1a05';
  if (/crimson|rojo/.test(key)) return '#1c0709';
  if (/jade|verde/.test(key)) return '#06180f';
  if (/azul|aurora/.test(key)) return '#0a1220';
  return geometry === 'jeans' ? '#1a1a1c' : '#08090b';
}

/**
 * Procesa la vista frontal (y la posterior, si existe) de una prenda.
 * Lanza si el canvas no puede leer la imagen (CORS) para que el llamador
 * degrade a color plano.
 */
function processViews(input: GarmentResolveInput, signal?: AbortSignal): Promise<GarmentAsset> {
  const manifest = buildManifest({
    productId: input.productId,
    categorySlug: input.category,
    images: input.images.map((i) => ({ url: i.url, alt: null })),
  });

  if (!manifest) throw new Error('categoría no soportada');
  const geometry: GarmentGeometryKind = manifest.zone === 'legs' ? 'jeans' : 't-shirt';
  const frontEntry = manifest.front;
  if (!frontEntry) throw new Error('sin foto frontal');

  const abortIfNeeded = () => {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  };

  return (async () => {
    const img = await loadImage(frontEntry.url);
    abortIfNeeded();

    const work = toWorkingImage(img, TEXTURE_SIZE * 2);
    const seg = segment(work);
    abortIfNeeded();

    const textures: GarmentAsset['textures'] = {};

    if (geometry === 't-shirt') {
      const top = buildTopTexture(work, seg, TEXTURE_SIZE);
      textures.front = top.toDataURL('image/png');
    } else {
      const bottoms = buildBottomTextures(work, seg, TEXTURE_SIZE);
      textures.legLeft = bottoms.left.toDataURL('image/png');
      textures.legRight = bottoms.right.toDataURL('image/png');
      textures.front = textures.legLeft; // vista general del panel
    }

    // La espalda se procesa solo si fue identificada con confianza razonable.
    if (manifest.back && manifest.back.confidence >= 0.7) {
      try {
        const backImg = await loadImage(manifest.back.url);
        const backWork = toWorkingImage(backImg, TEXTURE_SIZE * 2);
        const backSeg = segment(backWork);
        const backPanel = buildTopTexture(backWork, backSeg, TEXTURE_SIZE);
        textures.back = backPanel.toDataURL('image/png');
      } catch {
        textures.back = null; // la espalda es opcional: no bloquea nada
      }
    }

    const confidence: AssetConfidence = confidenceLevel(manifest.confidence);

    return {
      productId: input.productId,
      category: input.category,
      zone: manifest.zone,
      geometry,
      version: ASSET_VERSION,
      origin: 'procedural-web',
      sourceImages: manifest.images.map((i) => ({ url: i.url, view: i.view })),
      textures,
      baseColor: seg.fabric,
      confidence,
      size: { width: TEXTURE_SIZE, height: TEXTURE_SIZE },
      generatedAt: new Date().toISOString(),
    } satisfies GarmentAsset;
  })();
}

export const ProceduralWebGarmentProvider: GarmentAssetProvider = {
  async resolve(input, signal) {
    const geometry: GarmentGeometryKind = input.category === 'bottoms' ? 'jeans' : 't-shirt';
    const key = `${input.productId}:${geometry}:v${ASSET_VERSION}`;
    const cached = cache.get(key);
    if (cached) return cached;

    // Activo curado: tela negra base + decals PNG transparentes (sin procesar
    // la fotografía completa). Cubre los 8 productos del catálogo D$P.
    const pack = findPrintPack(input.name, input.category);
    if (pack) {
      const decal: GarmentAsset = {
        productId: input.productId,
        category: input.category,
        zone: pack.geometry === 'jeans' ? 'legs' : 'torso',
        geometry: pack.geometry,
        version: ASSET_VERSION,
        origin: 'manual',
        sourceImages: [],
        textures: {},
        baseColor: pack.baseColor,
        confidence: 'HIGH',
        printPack: pack,
        size: { width: TEXTURE_SIZE, height: TEXTURE_SIZE },
        generatedAt: new Date().toISOString(),
      };
      cache.set(key, decal);
      return decal;
    }

    try {
      const asset = await processViews(input, signal);
      cache.set(key, asset);
      return asset;
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;

      // CORS, imagen corrupta o sin contraste: se pinta con color de tela.
      const fallback: GarmentAsset = {
        productId: input.productId,
        category: input.category,
        zone: input.category === 'bottoms' ? 'legs' : 'torso',
        geometry,
        version: ASSET_VERSION,
        origin: 'procedural-web',
        sourceImages: input.images.map((i) => ({ url: i.url, view: i.view })),
        textures: {},
        baseColor: input.baseColorHint ?? fallbackColor(input.name, geometry),
        confidence: 'LOW',
        size: { width: TEXTURE_SIZE, height: TEXTURE_SIZE },
        generatedAt: new Date().toISOString(),
      };
      cache.set(key, fallback);
      return fallback;
    }
  },
};

/**
 * Proveedor futuro (no implementado): consumiría activos ya procesados por un
 * modelo local (segmentación, UV, texturas optimizadas) y los serviría desde
 * el almacenamiento del e-commerce con una forma idéntica a `GarmentAsset`.
 * Ver OUTFIT_BUILDER_ARCHITECTURE.md → "Roadmap de IA".
 */
export const PreprocessedAIGarmentProvider: GarmentAssetProvider = {
  async resolve() {
    throw new Error('PreprocessedAIGarmentProvider aún no está implementado (fase futura).');
  },
};

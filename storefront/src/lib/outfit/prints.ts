/**
 * Registro de estampados transparentes D$P para el configurador 3D.
 *
 * Fuente de verdad de los PNG recortados (sin fotografía completa): cada
 * `PrintPack` describe el color base de la tela y los decals (pecho en
 * playeras; dos piernas independientes en jeans), con sus variantes
 * normal/flash y su colocación por cara y lado del observador.
 *
 * El flash es un estado de vista global, NO una SKU: las prendas sin
 * variante flash conservan siempre su textura normal. Los archivos y la
 * correspondencia vienen de `manifest.json` (carpeta de assets); los IDs de
 * producto en Supabase se resuelven por slug/nombre, no se inventan UUIDs.
 */

export type GarmentSlot = 'tops' | 'bottoms';
export type PrintGeometry = 't-shirt' | 'jeans';
export type PrintFace = 'front' | 'back';
/** Lado tal como se ve en la fotografía de esa cara (observador). */
export type ObserverSide = 'left' | 'right';
export type VerticalPlacement = 'high' | 'low';

export interface PrintFiles {
  /** URL del decal normal (sobre /textures/outfit/). */
  normal: string;
  /** Variante reflectiva/flash si existe; si no, la prenda no cambia. */
  flash?: string;
}

export interface ChestDecal {
  kind: 'chest';
  files: PrintFiles;
}

export interface LegDecal {
  kind: 'leg';
  /** front = +Z; back = -Z (grupo trasero rotado Y=π). */
  face: PrintFace;
  /** Lado del observador en la foto de esa cara. */
  observerSide: ObserverSide;
  /** Gráfico superior o inferior dentro de la pierna. */
  vertical: VerticalPlacement;
  files: PrintFiles;
}

export interface PrintPack {
  key: string;
  geometry: PrintGeometry;
  /** Coincidencia contra el nombre normalizado del producto + slot. */
  match: RegExp;
  /** Color de la tela base (negro/denim oscuro), independiente del estampado. */
  baseColor: string;
  /** Qué caras tienen variante flash. */
  flash: { front: boolean; back: boolean };
  chest?: ChestDecal;
  legs?: LegDecal[];
}

const TEX = '/textures/outfit/';
export const printUrl = (file: string): string => `${TEX}${file}`;

const tee = (
  key: string,
  match: RegExp,
  baseColor: string,
  normal: string,
  flash?: string
): PrintPack => ({
  key,
  geometry: 't-shirt',
  match,
  baseColor,
  flash: { front: Boolean(flash), back: false },
  chest: {
    kind: 'chest',
    files: { normal: printUrl(normal), ...(flash ? { flash: printUrl(flash) } : {}) },
  },
});

const leg = (
  id: string,
  face: PrintFace,
  observerSide: ObserverSide,
  vertical: VerticalPlacement,
  normal: string,
  flash?: string
): LegDecal => ({
  kind: 'leg',
  face,
  observerSide,
  vertical,
  files: { normal: printUrl(normal), ...(flash ? { flash: printUrl(flash) } : {}) },
});

export const PRINT_PACKS: PrintPack[] = [
  // ------------------------------------------------------------- Playeras
  tee('violet', /violet/, '#0b0b0f', 'violet_normal_front_chest.png'),
  tee(
    'azul-acero',
    /azul|acero/,
    '#0b0b0f',
    'azul-acero_normal_front_chest.png',
    'azul-acero_flash_front_chest.png'
  ),
  tee('crimson', /crimson/, '#0b0b0f', 'crimson_normal_front_chest.png'),
  tee(
    'aurora',
    /aurora/,
    '#0b0b0f',
    'aurora_normal_front_chest.png',
    'aurora_flash_front_chest.png'
  ),
  tee('jade', /jade/, '#0b0b0f', 'jade_normal_front_chest.png'),

  // --------------------------------------------------------------- Jeans
  // Gris metálico: frente solo normal (sin flash front); espalda normal+flash.
  {
    key: 'jeans-gris',
    geometry: 'jeans',
    match: /gris|metalico|metálico/,
    baseColor: '#15151a',
    flash: { front: false, back: true },
    legs: [
      // Frente: alto a la izquierda del observador, bajo a la derecha.
      leg('gris-f-hi-l', 'front', 'left', 'high', 'jeans-gris_normal_front_image-left.png'),
      leg('gris-f-lo-r', 'front', 'right', 'low', 'jeans-gris_normal_front_image-right.png'),
      // Espalda: misma distribución; image-left = anatómico izquierdo.
      leg(
        'gris-b-hi-l',
        'back',
        'left',
        'high',
        'jeans-gris_normal_back_image-left.png',
        'jeans-gris_flash_back_image-left.png'
      ),
      leg(
        'gris-b-lo-r',
        'back',
        'right',
        'low',
        'jeans-gris_normal_back_image-right.png',
        'jeans-gris_flash_back_image-right.png'
      ),
    ],
  },

  // Morado reflectivo: frente y espalda, normal+flash, L/R independientes.
  {
    key: 'jeans-morado',
    geometry: 'jeans',
    match: /morado/,
    baseColor: '#141318',
    flash: { front: true, back: true },
    legs: [
      leg(
        'morado-f-hi-l',
        'front',
        'left',
        'high',
        'jeans-morado_normal_front_image-left.png',
        'jeans-morado_flash_front_image-left.png'
      ),
      leg(
        'morado-f-lo-r',
        'front',
        'right',
        'low',
        'jeans-morado_normal_front_image-right.png',
        'jeans-morado_flash_front_image-right.png'
      ),
      leg(
        'morado-b-hi-l',
        'back',
        'left',
        'high',
        'jeans-morado_normal_back_image-left.png',
        'jeans-morado_flash_back_image-left.png'
      ),
      leg(
        'morado-b-lo-r',
        'back',
        'right',
        'low',
        'jeans-morado_normal_back_image-right.png',
        'jeans-morado_flash_back_image-right.png'
      ),
    ],
  },

  // Naranja reflectivo: solo frente (sin espalda). Distribución invertida:
  // alto a la derecha del observador, bajo a la izquierda.
  {
    key: 'jeans-naranja',
    geometry: 'jeans',
    match: /naranja/,
    baseColor: '#171310',
    flash: { front: true, back: false },
    legs: [
      leg(
        'naranja-f-hi-r',
        'front',
        'right',
        'high',
        'jeans-naranja_normal_front_image-right.png',
        'jeans-naranja_flash_front_image-right.png'
      ),
      leg(
        'naranja-f-lo-l',
        'front',
        'left',
        'low',
        'jeans-naranja_normal_front_image-left.png',
        'jeans-naranja_flash_front_image-left.png'
      ),
    ],
  },
];

function normalize(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Encuentra el pack de estampados para un producto por su nombre y slot.
 * `slot` ('tops'|'bottoms') filtra por geometría para evitar colisiones de
 * color (p. ej. el morado de un jean no debe casar con una playera).
 */
export function findPrintPack(
  productName: string,
  slot?: GarmentSlot | string | null
): PrintPack | null {
  const name = normalize(productName);
  const geometry: PrintGeometry | null =
    slot === 'tops' ? 't-shirt' : slot === 'bottoms' ? 'jeans' : null;

  for (const pack of PRINT_PACKS) {
    if (geometry && pack.geometry !== geometry) continue;
    if (pack.match.test(name)) return pack;
  }
  return null;
}

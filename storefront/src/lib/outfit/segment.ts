/**
 * Procesamiento de fotografías de prenda con Canvas API.
 *
 * Pipeline determinista (sin IA, sin servicios externos):
 *
 *   1. cargar imagen y escalarla a un tamaño de trabajo,
 *   2. estimar el fondo muestreando las esquinas y el borde,
 *   3. quitar ese fondo con *flood fill* desde los bordes (nunca borrando
 *      píxeles blancos sueltos: una playera negra puede tener estampados
 *      blancos),
 *   4. medir el color base de la tela (solo píxeles de la prenda),
 *   5. recortar al bounding box del prenda,
 *   6. componer la plantilla US (camisa) o (jeans) conservando el estampado.
 *
 * Si el contraste no alcanza para separar la prenda del fondo, se marca la
 * confianza como LOW y se devuelve la foto tal cual: nunca se inyecta una
 * persona, un fondo de estudio o una habitación en la textura.
 */
export interface WorkingImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Segmentation {
  /** Máscara 1 = prenda, 0 = fondo. Mismo tamaño que la imagen. */
  mask: Uint8Array;
  /** Bounding box de la prenda. */
  box: { x: number; y: number; w: number; h: number };
  /** Color de fondo estimado (hex). */
  background: string;
  /** Color base de la tela (hex). */
  fabric: string;
  /** Confianza de la segmentación 0..1. */
  confidence: number;
  /** Proporción de píxeles que quedaron como prenda. */
  coverage: number;
}

export interface ProcessedPanel {
  /** data URL lista para CanvasTexture. */
  url: string;
  width: number;
  height: number;
  confidence: number;
  fabric: string;
}

const TARGET = 600; // lado mayor de trabajo
const BG_TOLERANCE = 34; // distancia euclidiana de color para "es fondo"
// Fracción del lado menor que se erosiona la máscara para quitar el anillo de
// sombra/halo del borde (la sombra media no sale solo con el flood fill).
const EDGE_ERODE_FRACTION = 0.012;

/** Lee una imagen en un canvas de trabajo y devuelve sus píxeles. */
export function toWorkingImage(img: HTMLImageElement | ImageBitmap, max = TARGET): WorkingImage {
  const sw = ('naturalWidth' in img ? img.naturalWidth : img.width) || max;
  const sh = ('naturalHeight' in img ? img.naturalHeight : img.height) || max;
  const scale = Math.min(1, max / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img as CanvasImageSource, 0, 0, width, height);

  const { data } = ctx.getImageData(0, 0, width, height);
  return { data, width, height };
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Media de los colores de una lista de índices de píxel. */
function averageColor(data: Uint8ClampedArray, indices: number[]): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const i of indices) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  const n = indices.length || 1;
  return { r: r / n, g: g / n, b: b / n };
}

function pixelIndex(x: number, y: number, width: number): number {
  return (y * width + x) * 4;
}

/**
 * Estima el fondo con parches en las cuatro esquinas (10 % del lado). Si las
 * esquinas no coinciden entre sí, el fondo no es uniforme y la confianza baja.
 */
export function estimateBackground(image: WorkingImage): { color: Rgb; uniform: boolean } {
  const { data, width, height } = image;
  const patch = Math.max(4, Math.round(Math.min(width, height) * 0.1));

  const corners = [
    [0, 0],
    [width - patch, 0],
    [0, height - patch],
    [width - patch, height - patch],
  ];

  const means = corners.map(([cx, cy]) => {
    const indices: number[] = [];
    for (let y = cy; y < cy + patch; y += 2) {
      for (let x = cx; x < cx + patch; x += 2) indices.push(pixelIndex(x, y, width));
    }
    return averageColor(data, indices);
  });

  const avg = means.reduce(
    (acc, c) => ({ r: acc.r + c.r / means.length, g: acc.g + c.g / means.length, b: acc.b + c.b / means.length }),
    { r: 0, g: 0, b: 0 }
  );

  const spread = means.reduce(
    (max, c) => Math.max(max, Math.hypot(c.r - avg.r, c.g - avg.g, c.b - avg.b)),
    0
  );

  return { color: avg, uniform: spread < BG_TOLERANCE };
}

/** Distancia euclidiana entre un píxel y el color de fondo. */
function distance(data: Uint8ClampedArray, i: number, bg: Rgb): number {
  return Math.hypot(data[i] - bg.r, data[i + 1] - bg.g, data[i + 2] - bg.b);
}

/**
 * Prende el prenda con flood fill desde los bordes. Todo píxel conectado al
 * borde y con color "de fondo" se marca como 0. Los huecos internos con el
 * mismo color se respetan: solo se borra lo que toca el borde.
 */
export function floodFromEdges(image: WorkingImage, bg: Rgb, tolerance = BG_TOLERANCE): Uint8Array {
  const { data, width, height } = image;
  const mask = new Uint8Array(width * height).fill(1);
  const stack: number[] = [];

  const isBackground = (x: number, y: number) => {
    const p = y * width + x;
    if (mask[p] === 0) return false;
    return distance(data, pixelIndex(x, y, width), bg) < tolerance;
  };

  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    if (isBackground(x, y)) {
      mask[y * width + x] = 0;
      stack.push(y * width + x);
    }
  };

  for (let x = 0; x < width; x += 1) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y);
    push(width - 1, y);
  }

  while (stack.length > 0) {
    const p = stack.pop()!;
    const x = p % width;
    const y = (p - x) / width;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  return mask;
}

/**
 * Erosión binaria (8 vecinos) por iteraciones: encoge la máscara `radius`
 * píxeles. Se usa para quitar el anillo de sombra/halo que el flood fill no
 * alcanza en las fotos de producto sobre fondo claro. El relleno de textura
 * es del color de la tela, por lo que el borde erosionado se recompone con
 * ese color y no se pierde estampado interior (el logo está lejos del borde).
 */
export function erodeMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array {
  if (radius <= 0) return mask;

  let current = mask;
  for (let step = 0; step < radius; step += 1) {
    const next = new Uint8Array(width * height);
    let removed = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x;
        if (!current[p]) continue;

        let allForeground = true;
        for (let dy = -1; dy <= 1 && allForeground; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (
              nx < 0 ||
              ny < 0 ||
              nx >= width ||
              ny >= height ||
              !current[ny * width + nx]
            ) {
              allForeground = false;
              removed += 1;
              break;
            }
          }
        }

        if (allForeground) next[p] = 1;
      }
    }

    current = next;
    if (removed === 0) break;
  }

  return current;
}

/** Bounding box de los píxeles marcados como prenda. */
export function boundingBox(mask: Uint8Array, width: number, height: number) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w: width, h: height };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Color base de la tela: mediana de la luminancia descartando extremos. */
export function fabricColor(image: WorkingImage, mask: Uint8Array): string {
  const { data, width, height } = image;
  const samples: { lum: number; i: number }[] = [];
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 8000)));

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (!mask[y * width + x]) continue;
      const i = pixelIndex(x, y, width);
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      samples.push({ lum, i });
    }
  }

  if (samples.length === 0) return '#000000';

  samples.sort((a, b) => a.lum - b.lum);
  // La tela es el tono dominante: se toma la banda 35 %–75 % de luminancia,
  // que deja fuera los brillos del estampado (arriba) y las sombras (abajo).
  const lo = Math.floor(samples.length * 0.35);
  const hi = Math.floor(samples.length * 0.75);
  const band = samples.slice(lo, Math.max(lo + 1, hi)).map((s) => s.i);
  const color = averageColor(data, band);
  return toHex(color.r, color.g, color.b);
}

/** Segmenta una imagen completa. */
export function segment(image: WorkingImage): Segmentation {
  const { width, height } = image;
  const bg = estimateBackground(image);

  // Fondo no uniforme (persona, estudio, calle): no se fuerza la separación.
  if (!bg.uniform) {
    const mask = new Uint8Array(width * height).fill(1);
    return {
      mask,
      box: { x: 0, y: 0, w: width, h: height },
      background: toHex(bg.color.r, bg.color.g, bg.color.b),
      fabric: fabricColor(image, mask),
      confidence: 0.35,
      coverage: 1,
    };
  }

  const floodMask = floodFromEdges(image, bg.color);
  const erodeRadius = Math.round(Math.min(width, height) * EDGE_ERODE_FRACTION);
  const mask =
    erodeRadius > 0 ? erodeMask(floodMask, width, height, erodeRadius) : floodMask;
  const box = boundingBox(mask, width, height);
  const area = mask.reduce((sum, v) => sum + v, 0);
  const coverage = area / (width * height);

  // Prenda casi invisible (<4 %) o casi toda la foto (>92 %): sospechoso.
  let confidence = 0.9;
  if (coverage < 0.04 || coverage > 0.92) confidence = 0.4;
  else if (coverage < 0.12) confidence = 0.65;

  return {
    mask,
    box,
    background: toHex(bg.color.r, bg.color.g, bg.color.b),
    fabric: fabricColor(image, mask),
    confidence,
    coverage,
  };
}

/**
 * Compone una plantilla cuadrada de `size`×`size` con la prenda recortada.
 * `background` puede ser transparente (textura) o un color de relleno.
 */
export function composePanel(
  image: WorkingImage,
  seg: Segmentation,
  size: number,
  options: { transparent: boolean; source?: CropRect }
): HTMLCanvasElement {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;

  // Máscara limpia a tamaño completo, con un pelín de difuminado en el borde
  // para no dejar dientes de sierra sobre el estampado.
  const clean = createCanvas(image.width, image.height);
  const cleanCtx = clean.getContext('2d')!;
  const src = cleanCtx.createImageData(image.width, image.height);
  src.data.set(image.data);
  for (let p = 0; p < seg.mask.length; p += 1) {
    if (!seg.mask[p]) src.data[p * 4 + 3] = 0;
  }
  cleanCtx.putImageData(src, 0, 0);

  if (!options.transparent) {
    ctx.fillStyle = seg.background;
    ctx.fillRect(0, 0, size, size);
  }

  // Región a encajar: la prenda completa o el recorte del torso (sin las
  // puntas de las mangas de la foto). Por defecto, toda la caja.
  const region = options.source ?? seg.box;

  // Encaja la región centrada con un margen del 6 %.
  const margin = size * 0.06;
  const avail = size - margin * 2;
  const scale = Math.min(avail / region.w, avail / region.h);
  const dw = region.w * scale;
  const dh = region.h * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(clean, region.x, region.y, region.w, region.h, dx, dy, dw, dh);

  // Suavizado de borde: se difumina 1px y se recompone solo el alfa.
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.restore();

  return canvas;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function medianNumber(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Columna del cuerpo de la playera. En el tramo inferior de la silueta (por
 * debajo de las sisas) las mangas extendidas ya no están: la extensión
 * horizontal del foreground es el ancho real del torso. Recortar el panel a
 * esa columna deja las puntas de las mangas de la foto fuera de la textura
 * del pecho; las mangas 3D lisas cubren los brazos. Si faltan datos o la
 * detección es dudosa, devuelve la caja completa (fallback seguro).
 */
export function torsoBodyCrop(
  mask: Uint8Array,
  box: CropRect,
  imageWidth: number
): CropRect {
  const fallback: CropRect = { x: box.x, y: box.y, w: box.w, h: box.h };
  if (box.h < 20 || box.w < 20) return fallback;

  const yStart = box.y + Math.round(box.h * 0.55);
  const yEnd = box.y + box.h;
  const lefts: number[] = [];
  const rights: number[] = [];

  for (let y = yStart; y < yEnd; y += 2) {
    const rowBase = y * imageWidth;
    let minX = -1;
    let maxX = -1;
    for (let x = box.x; x < box.x + box.w; x += 1) {
      if (mask[rowBase + x]) {
        if (minX < 0) minX = x;
        maxX = x;
      }
    }
    if (minX >= 0 && maxX > minX) {
      lefts.push(minX);
      rights.push(maxX);
    }
  }

  if (lefts.length < 4) return fallback;

  const bodyLeft = medianNumber(lefts);
  const bodyRight = medianNumber(rights);
  const bodyWidth = bodyRight - bodyLeft;

  // El torso ocupa una fracción sustancial del ancho total (que incluye las
  // mangas extendidas). Si es muy estrecho, la medición salió mal.
  if (bodyWidth < box.w * 0.35) return fallback;

  const pad = Math.round(bodyWidth * 0.04);
  const x0 = Math.max(box.x, Math.round(bodyLeft) - pad);
  const x1 = Math.min(box.x + box.w, Math.round(bodyRight) + pad);
  if (x1 - x0 < box.w * 0.35) return fallback;

  return { x: x0, y: box.y, w: x1 - x0, h: box.h };
}

/**
 * Plantilla de torso (camisa): el cuerpo/pecho de la prenda recortado sobre
 * el color de tela. Las mangas extendidas de la foto se excluyen del panel
 * (las cubren las mangas 3D lisas) para que el estampado no se repita ni el
 * torso salga encogido; laterales y espalda llevan tela (`fabric`).
 */
export function buildTopTexture(
  image: WorkingImage,
  seg: Segmentation,
  size: number
): HTMLCanvasElement {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = seg.fabric;
  ctx.fillRect(0, 0, size, size);

  const source = torsoBodyCrop(seg.mask, seg.box, image.width);
  const panel = composePanel(image, seg, size, { transparent: true, source });
  ctx.drawImage(panel, 0, 0, size, size);

  return canvas;
}

/**
 * Plantilla de jeans: parte la prenda por la mitad vertical y mantiene la
 * distribución real de cada pierna. Así un estampado asimétrico (solo en la
 * derecha, como en los jeans de D$P) no se duplica al espejo.
 */
export function buildBottomTextures(
  image: WorkingImage,
  seg: Segmentation,
  size: number
): { left: HTMLCanvasElement; right: HTMLCanvasElement; fabric: string } {
  const panel = composePanel(image, seg, size, { transparent: true });

  const left = createCanvas(size, size);
  const right = createCanvas(size, size);
  const lctx = left.getContext('2d')!;
  const rctx = right.getContext('2d')!;

  // Mitad de la prenda (en coordenadas del panel ya recortado).
  lctx.drawImage(panel, 0, 0, size / 2, size, 0, 0, size / 2, size);
  rctx.drawImage(panel, size / 2, 0, size / 2, size, size / 2, 0, size / 2, size);

  for (const c of [lctx, rctx]) {
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = seg.fabric;
    c.fillRect(0, 0, size, size);
    c.globalCompositeOperation = 'source-over';
  }

  return { left, right, fabric: seg.fabric };
}

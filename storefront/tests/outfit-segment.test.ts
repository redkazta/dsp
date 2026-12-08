// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  boundingBox,
  estimateBackground,
  fabricColor,
  floodFromEdges,
  segment,
  type WorkingImage,
} from '../src/lib/outfit/segment';

/**
 * Segmentación de prendas.
 *
 * Se prueban SOLO las funciones puras de imagen (sin `createCanvas`): se
 * construye un `WorkingImage` a mano con `Uint8ClampedArray`. El caso base es
 * un lienzo blanco con un cuadrado negro en el centro.
 */

const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];

function paint(
  image: WorkingImage,
  x: number,
  y: number,
  [r, g, b]: [number, number, number]
): void {
  const i = (y * image.width + x) * 4;
  image.data[i] = r;
  image.data[i + 1] = g;
  image.data[i + 2] = b;
  image.data[i + 3] = 255;
}

/** 40x40 blanco con un cuadrado negro de 20x20 centrado (x, y: 10..29). */
function squareImage(size = 40, square = 20): WorkingImage {
  const data = new Uint8ClampedArray(size * size * 4);
  const image: WorkingImage = { data, width: size, height: size };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) paint(image, x, y, WHITE);
  }
  const start = Math.floor((size - square) / 2);
  for (let y = start; y < start + square; y += 1) {
    for (let x = start; x < start + square; x += 1) paint(image, x, y, BLACK);
  }
  return image;
}

function fullyWhiteImage(size = 40): WorkingImage {
  const data = new Uint8ClampedArray(size * size * 4);
  const image: WorkingImage = { data, width: size, height: size };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) paint(image, x, y, WHITE);
  }
  return image;
}

function luminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('estimateBackground', () => {
  it('detecta un fondo blanco uniforme', () => {
    const { color, uniform } = estimateBackground(squareImage());
    expect(color.r).toBeGreaterThan(240);
    expect(color.g).toBeGreaterThan(240);
    expect(color.b).toBeGreaterThan(240);
    expect(uniform).toBe(true);
  });
});

describe('floodFromEdges', () => {
  it('marca las esquinas como fondo y el centro como prenda', () => {
    const image = squareImage();
    const { color } = estimateBackground(image);
    const mask = floodFromEdges(image, color);

    const at = (x: number, y: number) => mask[y * image.width + x];
    expect(at(0, 0)).toBe(0);
    expect(at(39, 0)).toBe(0);
    expect(at(0, 39)).toBe(0);
    expect(at(39, 39)).toBe(0);
    expect(at(20, 20)).toBe(1);
  });
});

describe('boundingBox', () => {
  it('encaja el cuadrado central', () => {
    const image = squareImage();
    const { color } = estimateBackground(image);
    const mask = floodFromEdges(image, color);
    const box = boundingBox(mask, image.width, image.height);

    expect(box.x).toBeGreaterThanOrEqual(9);
    expect(box.x).toBeLessThanOrEqual(11);
    expect(box.y).toBeGreaterThanOrEqual(9);
    expect(box.y).toBeLessThanOrEqual(11);
    expect(box.w).toBeGreaterThanOrEqual(18);
    expect(box.w).toBeLessThanOrEqual(22);
    expect(box.h).toBeGreaterThanOrEqual(18);
    expect(box.h).toBeLessThanOrEqual(22);
  });
});

describe('fabricColor', () => {
  it('devuelve un tono oscuro para una prenda negra', () => {
    const image = squareImage();
    const { color } = estimateBackground(image);
    const mask = floodFromEdges(image, color);
    expect(luminance(fabricColor(image, mask))).toBeLessThan(60);
  });
});

describe('segment', () => {
  it('separa el cuadrado con buena confianza y tela oscura', () => {
    const result = segment(squareImage());
    expect(result.confidence).toBeGreaterThanOrEqual(0.6);
    expect(luminance(result.fabric)).toBeLessThan(60);
    expect(result.coverage).toBeGreaterThan(0.2);
    expect(result.coverage).toBeLessThan(0.3);
    expect(result.box.w).toBeGreaterThanOrEqual(18);
    expect(result.box.w).toBeLessThanOrEqual(22);
  });

  it('una imagen totalmente blanca baja la confianza (cobertura sospechosa)', () => {
    const result = segment(fullyWhiteImage());
    expect(result.confidence < 0.6 || result.coverage > 0.92).toBe(true);
  });
});

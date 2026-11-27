// Cor do terreno em qualquer ponto do mapa (puro, determinístico). Usado pelo render 2D (texels)
// e pelo 3D (cores por vértice), por isso os dois modos têm exatamente o mesmo aspeto.

import { TERRAINS, terrainByCode } from './catalog';
import type { MapProject } from './model';

/** Hash inteiro 2D -> [0, 1). */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Hash de texto -> [0, 1) (para variar objetos pelo id). */
export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Ruído de valor suave, [0, 1). */
export function valueNoise(x: number, y: number, seed = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Variação de brilho por terreno (amplitude do ruído) — a relva alta e a lama são mais "manchadas". */
const AMPLITUDE: Record<string, number> = { tallgrass: 1.5, grass: 1.1, mud: 1.3, dirt: 1.2, swamp: 1.4, water: 0.6, deepwater: 0.6, asphalt: 0.5, snow: 0.45, ice: 0.6 };

export interface ColorField {
  width: number;
  height: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  amp: Float32Array;
  water: Uint8Array;
  /** Sombreado por célula (-0.4..0.4), somado ao brilho. */
  shade: Float32Array;
}

export interface FieldOptions {
  /** Sombreado pela altitude (relevo). */
  shading?: boolean;
}

export function buildColorField(p: MapProject, options: FieldOptions = {}): ColorField {
  const n = p.width * p.height;
  const f: ColorField = { width: p.width, height: p.height, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), amp: new Float32Array(n), water: new Uint8Array(n), shade: new Float32Array(n) };
  const rgb = new Map(TERRAINS.map((t) => [t.code, hexToRgb(t.color)]));
  const shading = options.shading !== false;
  const hAt = (x: number, y: number): number => p.elevation[Math.min(p.height - 1, Math.max(0, y)) * p.width + Math.min(p.width - 1, Math.max(0, x))]!;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const i = y * p.width + x;
      const t = terrainByCode(p.ground[i]!);
      const c = rgb.get(t.code)!;
      f.r[i] = c[0];
      f.g[i] = c[1];
      f.b[i] = c[2];
      f.amp[i] = AMPLITUDE[t.id] ?? 1;
      f.water[i] = t.water ? 1 : 0;
      if (shading) {
        const gx = (hAt(x + 1, y) - hAt(x - 1, y)) / 2;
        const gy = (hAt(x, y + 1) - hAt(x, y - 1)) / 2;
        const relief = t.water ? 0 : (-gx - gy) * 0.1;
        f.shade[i] = Math.max(-0.4, Math.min(0.4, relief + p.elevation[i]! * 0.012));
      }
    }
  }
  return f;
}

const smooth = (u: number): number => u * u * (3 - 2 * u);
const sharpen = (t: number, n: number): number => smooth(Math.max(0, Math.min(1, (t - 0.5 + (n - 0.5) * 0.7) / 0.34 + 0.5)));

/**
 * Cor (r, g, b em 0..255) no ponto (px, py), em células. Mistura suave entre células vizinhas
 * (fronteiras irregulares por ruído), espuma na margem da água, manchas e grão.
 */
export function sampleTerrainColor(f: ColorField, px: number, py: number, out: number[]): void {
  const fx = Math.min(f.width - 0.001, Math.max(0, px)) - 0.5;
  const fy = Math.min(f.height - 0.001, Math.max(0, py)) - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const sx = sharpen(fx - x0, valueNoise(px * 2.3, py * 2.3, 1));
  const sy = sharpen(fy - y0, valueNoise(px * 2.3 + 50, py * 2.3 + 50, 2));
  const xa = Math.max(0, x0);
  const xb = Math.min(f.width - 1, x0 + 1);
  const ya = Math.max(0, y0);
  const yb = Math.min(f.height - 1, y0 + 1);
  const i00 = ya * f.width + xa;
  const i10 = ya * f.width + xb;
  const i01 = yb * f.width + xa;
  const i11 = yb * f.width + xb;
  const w00 = (1 - sx) * (1 - sy);
  const w10 = sx * (1 - sy);
  const w01 = (1 - sx) * sy;
  const w11 = sx * sy;
  let r = f.r[i00]! * w00 + f.r[i10]! * w10 + f.r[i01]! * w01 + f.r[i11]! * w11;
  let g = f.g[i00]! * w00 + f.g[i10]! * w10 + f.g[i01]! * w01 + f.g[i11]! * w11;
  let b = f.b[i00]! * w00 + f.b[i10]! * w10 + f.b[i01]! * w01 + f.b[i11]! * w11;
  const amp = f.amp[i00]! * w00 + f.amp[i10]! * w10 + f.amp[i01]! * w01 + f.amp[i11]! * w11;
  const shade = f.shade[i00]! * w00 + f.shade[i10]! * w10 + f.shade[i01]! * w01 + f.shade[i11]! * w11;
  const water = f.water[i00]! * w00 + f.water[i10]! * w10 + f.water[i01]! * w01 + f.water[i11]! * w11;

  const blotch = (valueNoise(px * 1.1, py * 1.1, 3) - 0.5) * 0.14 + (valueNoise(px * 4.7, py * 4.7, 4) - 0.5) * 0.08;
  const grain = (hash2(Math.floor(px * 12), Math.floor(py * 12), 5) - 0.5) * 0.05;
  let k = 1 + (blotch + grain) * amp + shade;
  if (water > 0.5) k += Math.sin(px * 3.1 + py * 1.7 + valueNoise(px * 0.8, py * 0.8, 6) * 7) * 0.035 * water;
  r *= k;
  g *= k;
  b *= k;
  // Espuma onde a água encontra a terra.
  if (water > 0.03 && water < 0.97) {
    const foam = Math.pow(1 - Math.abs(water - 0.55) * 2.2, 2) * 0.4;
    if (foam > 0) {
      r += (238 - r) * foam;
      g += (247 - g) * foam;
      b += (250 - b) * foam;
    }
  }
  out[0] = Math.max(0, Math.min(255, r));
  out[1] = Math.max(0, Math.min(255, g));
  out[2] = Math.max(0, Math.min(255, b));
}

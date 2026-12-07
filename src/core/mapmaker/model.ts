// Modelo do criador de mapas (puro: sem DOM nem Node). Os modos 2D e 3D partilham os MESMOS dados:
// `mode` guarda só a vista preferida. Todas as operações devolvem um projeto novo (os arrays
// inalterados são partilhados), por isso um "snapshot" de undo é só guardar a referência anterior.
//
// Nota: o enunciado chama `height` tanto ao tamanho do mapa como à altitude por célula; aqui a
// altitude chama-se `elevation` para não haver conflito.

import { randomSuffix } from '../lib/id';
import { BASE_TERRAIN, MAX_CELL, MAX_HEIGHT, MAX_OBJECTS, MAX_SIZE, MIN_CELL, MIN_HEIGHT, MIN_SIZE, isValidObjectType, isValidTerrain, objectDef, terrainByCode } from './catalog';

export type MapMode = '2d' | '3d';
export type BrushShape = 'round' | 'square';

export interface MapObject {
  id: string;
  type: string;
  /** Posição em células (decimais; 0..width / 0..height). */
  x: number;
  y: number;
  /** Rotação em graus (0..360). */
  rot: number;
  scale: number;
}

export interface MapProject {
  version: 1;
  id: string;
  name: string;
  /** Vista preferida; os dados são os mesmos nos dois modos. */
  mode: MapMode;
  /** Largura e altura em células (8..200). */
  width: number;
  height: number;
  /** Píxeis por célula no export 2D. */
  cell: number;
  /** Código de terreno por célula, linha a linha (índice = y * width + x). */
  ground: Uint8Array;
  /** Altitude por célula (-4..16), mesma ordem de `ground`. */
  elevation: Float32Array;
  objects: MapObject[];
  createdAt: string;
  updatedAt: string;
}

export interface Pt {
  x: number;
  y: number;
}

export const MAP_ID = /^[a-z0-9_-]{1,64}$/;
export const MAX_MAP_BYTES = 5 * 1024 * 1024;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const int = (v: number): number => Math.trunc(v);
const round2 = (v: number): number => Math.round(v * 100) / 100;
const newObjectId = (): string => `o_${randomSuffix(8)}`;
export const newMapId = (): string => `map_${randomSuffix(10)}`;

/** Gerador pseudo-aleatório determinístico (para testes e espalhar objetos de forma repetível). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- criar ---------------------------------------------------------------------------------

export interface CreateMapOptions {
  id?: string;
  name?: string;
  mode?: MapMode;
  width?: number;
  height?: number;
  cell?: number;
  /** Terreno inicial (por omissão, relva). */
  terrain?: number;
  now?: string;
}

const sizeOf = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), MIN_SIZE, MAX_SIZE) : fallback);

export function createMap(options: CreateMapOptions = {}): MapProject {
  const width = sizeOf(options.width, 50);
  const height = sizeOf(options.height, 35);
  const now = options.now ?? new Date().toISOString();
  const terrain = options.terrain !== undefined && isValidTerrain(options.terrain) ? options.terrain : BASE_TERRAIN;
  return {
    version: 1,
    id: options.id && MAP_ID.test(options.id) ? options.id : newMapId(),
    name: cleanName(options.name),
    mode: options.mode === '3d' ? '3d' : '2d',
    width,
    height,
    cell: typeof options.cell === 'number' && Number.isFinite(options.cell) ? clamp(Math.round(options.cell), MIN_CELL, MAX_CELL) : 64,
    ground: new Uint8Array(width * height).fill(terrain),
    elevation: new Float32Array(width * height),
    objects: [],
    createdAt: now,
    updatedAt: now,
  };
}

function cleanName(name: unknown): string {
  const text = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return text || 'Mapa sem nome';
}

// --- células e pincéis -------------------------------------------------------------------------

export const inBounds = (p: Pick<MapProject, 'width' | 'height'>, x: number, y: number): boolean => x >= 0 && y >= 0 && x < p.width && y < p.height;
export const cellIndex = (p: Pick<MapProject, 'width'>, x: number, y: number): number => y * p.width + x;

/** Índices das células sob um pincel centrado em (cx, cy). Raio 0 = 1 célula; 1 = cruz; 2 = ~disco de 5. */
export function brushCells(p: Pick<MapProject, 'width' | 'height'>, cx: number, cy: number, radius: number, shape: BrushShape = 'round'): number[] {
  const r = clamp(int(radius), 0, 60);
  const out: number[] = [];
  const limit = (r + 0.4) * (r + 0.4);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (shape === 'round' && dx * dx + dy * dy > limit) continue;
      const x = int(cx) + dx;
      const y = int(cy) + dy;
      if (inBounds(p, x, y)) out.push(y * p.width + x);
    }
  }
  return out;
}

const touch = (p: MapProject, patch: Partial<MapProject>): MapProject => ({ ...p, ...patch });

// --- terreno -------------------------------------------------------------------------------

/** Pinta com um pincel. Devolve o MESMO projeto se nada mudou (não suja o histórico). */
export function paintTerrain(p: MapProject, cx: number, cy: number, code: number, radius = 0, shape: BrushShape = 'round'): MapProject {
  if (!isValidTerrain(code)) return p;
  const cells = brushCells(p, cx, cy, radius, shape);
  let ground: Uint8Array | null = null;
  for (const i of cells) {
    if (p.ground[i] === code) continue;
    ground ??= p.ground.slice();
    ground[i] = code;
  }
  return ground ? touch(p, { ground }) : p;
}

/** Borracha: volta ao terreno base (relva). */
export const eraseTerrain = (p: MapProject, cx: number, cy: number, radius = 0, shape: BrushShape = 'round'): MapProject => paintTerrain(p, cx, cy, BASE_TERRAIN, radius, shape);

/** Balde de tinta: preenche a região contígua (4 vizinhos) do mesmo terreno. */
export function floodFill(p: MapProject, x: number, y: number, code: number): MapProject {
  x = int(x);
  y = int(y);
  if (!isValidTerrain(code) || !inBounds(p, x, y)) return p;
  const start = y * p.width + x;
  const target = p.ground[start]!;
  if (target === code) return p;
  const ground = p.ground.slice();
  const stack = [start];
  ground[start] = code;
  while (stack.length) {
    const i = stack.pop()!;
    const cx = i % p.width;
    const cy = (i - cx) / p.width;
    if (cx > 0 && ground[i - 1] === target) ((ground[i - 1] = code), stack.push(i - 1));
    if (cx < p.width - 1 && ground[i + 1] === target) ((ground[i + 1] = code), stack.push(i + 1));
    if (cy > 0 && ground[i - p.width] === target) ((ground[i - p.width] = code), stack.push(i - p.width));
    if (cy < p.height - 1 && ground[i + p.width] === target) ((ground[i + p.width] = code), stack.push(i + p.width));
  }
  return touch(p, { ground });
}

/** Sobe (delta > 0) ou desce (delta < 0) a altitude com um pincel suave (mais forte ao centro). */
export function adjustHeight(p: MapProject, cx: number, cy: number, delta: number, radius = 1, shape: BrushShape = 'round'): MapProject {
  if (!Number.isFinite(delta) || delta === 0) return p;
  const r = clamp(int(radius), 0, 60);
  let elevation: Float32Array | null = null;
  for (const i of brushCells(p, cx, cy, r, shape)) {
    const x = i % p.width;
    const y = (i - x) / p.width;
    const d = Math.hypot(x - int(cx), y - int(cy));
    const falloff = r === 0 ? 1 : Math.max(0, Math.cos((Math.min(d, r + 0.5) / (r + 0.5)) * (Math.PI / 2)));
    const next = round2(clamp(p.elevation[i]! + delta * falloff, MIN_HEIGHT, MAX_HEIGHT));
    if (next === p.elevation[i]) continue;
    elevation ??= p.elevation.slice();
    elevation[i] = next;
  }
  return elevation ? touch(p, { elevation }) : p;
}

/** Alisa a altitude das células sob o pincel (média com os vizinhos). */
export function smoothHeight(p: MapProject, cx: number, cy: number, radius = 1, shape: BrushShape = 'round'): MapProject {
  let elevation: Float32Array | null = null;
  for (const i of brushCells(p, cx, cy, radius, shape)) {
    const x = i % p.width;
    const y = (i - x) / p.width;
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inBounds(p, x + dx, y + dy)) ((sum += p.elevation[(y + dy) * p.width + x + dx]!), n++);
    const next = round2(clamp(sum / n, MIN_HEIGHT, MAX_HEIGHT));
    if (next === p.elevation[i]) continue;
    elevation ??= p.elevation.slice();
    elevation[i] = next;
  }
  return elevation ? touch(p, { elevation }) : p;
}

function distToSegment(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - a.x) * dx + (py - a.y) * dy) / len2, 0, 1);
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

/**
 * Estrada: polilinha entre pontos (em coordenadas de célula, o centro da célula (3,2) é (3.5,2.5)).
 * Pinta as células cujo centro fica a menos de width/2 do traçado, com o terreno de estrada dado.
 */
export function paintRoad(p: MapProject, points: readonly Pt[], code: number, width = 2): MapProject {
  if (!isValidTerrain(code)) return p;
  const pts = points.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  if (!pts.length) return p;
  const half = Math.max(clamp(Number.isFinite(width) ? width : 1, 1, 12) / 2, 0.72);
  const segments: Array<[Pt, Pt]> = pts.length === 1 ? [[pts[0]!, pts[0]!]] : pts.slice(1).map((q, k) => [pts[k]!, q] as [Pt, Pt]);
  let ground: Uint8Array | null = null;
  for (const [a, b] of segments) {
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - half - 1));
    const x1 = Math.min(p.width - 1, Math.ceil(Math.max(a.x, b.x) + half + 1));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - half - 1));
    const y1 = Math.min(p.height - 1, Math.ceil(Math.max(a.y, b.y) + half + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (distToSegment(x + 0.5, y + 0.5, a, b) > half) continue;
        const i = y * p.width + x;
        if ((ground ?? p.ground)[i] === code) continue;
        ground ??= p.ground.slice();
        ground[i] = code;
      }
    }
  }
  return ground ? touch(p, { ground }) : p;
}

// --- objetos -------------------------------------------------------------------------------

export interface NewObject {
  type: string;
  x: number;
  y: number;
  rot?: number;
  scale?: number;
  id?: string;
}

const normRot = (r: number): number => ((r % 360) + 360) % 360;
const normScale = (s: number): number => clamp(Number.isFinite(s) ? s : 1, 0.3, 3);

export function addObject(p: MapProject, o: NewObject): MapProject {
  if (!isValidObjectType(o.type) || !Number.isFinite(o.x) || !Number.isFinite(o.y) || p.objects.length >= MAX_OBJECTS) return p;
  const obj: MapObject = {
    id: o.id ?? newObjectId(),
    type: o.type,
    x: round2(clamp(o.x, 0, p.width)),
    y: round2(clamp(o.y, 0, p.height)),
    rot: Math.round(normRot(o.rot ?? 0)),
    scale: round2(normScale(o.scale ?? 1)),
  };
  return touch(p, { objects: [...p.objects, obj] });
}

export function removeObject(p: MapProject, id: string): MapProject {
  return p.objects.some((o) => o.id === id) ? touch(p, { objects: p.objects.filter((o) => o.id !== id) }) : p;
}

export function moveObject(p: MapProject, id: string, x: number, y: number): MapProject {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return p;
  let changed = false;
  const objects = p.objects.map((o) => {
    if (o.id !== id) return o;
    changed = true;
    return { ...o, x: round2(clamp(x, 0, p.width)), y: round2(clamp(y, 0, p.height)) };
  });
  return changed ? touch(p, { objects }) : p;
}

export function updateObject(p: MapProject, id: string, patch: Partial<Pick<MapObject, 'rot' | 'scale'>>): MapProject {
  let changed = false;
  const objects = p.objects.map((o) => {
    if (o.id !== id) return o;
    changed = true;
    return {
      ...o,
      ...(patch.rot !== undefined && Number.isFinite(patch.rot) ? { rot: Math.round(normRot(patch.rot)) } : {}),
      ...(patch.scale !== undefined ? { scale: round2(normScale(patch.scale)) } : {}),
    };
  });
  return changed ? touch(p, { objects }) : p;
}

/** Remove os objetos cujo centro está a menos de `radius` células de (cx, cy). */
export function removeObjectsNear(p: MapProject, cx: number, cy: number, radius: number): MapProject {
  const objects = p.objects.filter((o) => Math.hypot(o.x - cx, o.y - cy) > radius);
  return objects.length === p.objects.length ? p : touch(p, { objects });
}

/** O objeto mais próximo de (x, y) se o ponto cair dentro dele (com folga em células). */
export function findObjectAt(p: MapProject, x: number, y: number, slack = 0.15): MapObject | undefined {
  let best: MapObject | undefined;
  let bestD = Infinity;
  for (const o of p.objects) {
    const reach = Math.max(((objectDef(o.type)?.size ?? 1) * o.scale) / 2, 0.35) + slack;
    const d = Math.hypot(o.x - x, o.y - y);
    if (d <= reach && d <= bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

/**
 * «Espalhar»: lança objetos aleatórios num disco de `radius` células, com `density` objetos por
 * célula² (0.02..2), sem sobrepor os existentes nem pôr em água (exceto pontes).
 */
export function scatterObjects(p: MapProject, cx: number, cy: number, radius: number, type: string, density: number, rng: () => number = Math.random): MapProject {
  const def = objectDef(type);
  if (!def || !Number.isFinite(density) || density <= 0) return p;
  const r = clamp(radius, 0.5, 60);
  const expected = Math.PI * r * r * clamp(density, 0.02, 2);
  const count = Math.floor(expected) + (rng() < expected - Math.floor(expected) ? 1 : 0);
  const objects = p.objects.slice();
  let added = 0;
  for (let k = 0; k < count * 3 && added < count && objects.length < MAX_OBJECTS; k++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * r;
    const x = clamp(cx + Math.cos(a) * d, 0, p.width);
    const y = clamp(cy + Math.sin(a) * d, 0, p.height);
    const cell = Math.min(p.width - 1, int(x)) + Math.min(p.height - 1, int(y)) * p.width;
    if (type !== 'bridge' && terrainByCode(p.ground[cell]!).water) continue;
    const scale = round2(0.8 + rng() * 0.4);
    const gap = def.size * scale * 0.5;
    if (objects.some((o) => Math.hypot(o.x - x, o.y - y) < gap)) continue;
    objects.push({ id: newObjectId(), type, x: round2(x), y: round2(y), rot: Math.floor(rng() * 360), scale });
    added++;
  }
  return added ? touch(p, { objects }) : p;
}

// --- redimensionar e metadados ----------------------------------------------------------------

/**
 * Muda o tamanho do mapa (8..200). O conteúdo mantém-se alinhado ao canto superior esquerdo,
 * deslocado de (offsetX, offsetY) células; o que fica de fora é cortado e o novo espaço é relva.
 */
export function resizeMap(p: MapProject, width: number, height: number, offsetX = 0, offsetY = 0): MapProject {
  const w = sizeOf(width, p.width);
  const h = sizeOf(height, p.height);
  const ox = int(offsetX);
  const oy = int(offsetY);
  if (w === p.width && h === p.height && !ox && !oy) return p;
  const ground = new Uint8Array(w * h).fill(BASE_TERRAIN);
  const elevation = new Float32Array(w * h);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      ground[ny * w + nx] = p.ground[y * p.width + x]!;
      elevation[ny * w + nx] = p.elevation[y * p.width + x]!;
    }
  }
  const objects = p.objects.map((o) => ({ ...o, x: o.x + ox, y: o.y + oy })).filter((o) => o.x >= 0 && o.y >= 0 && o.x <= w && o.y <= h);
  return touch(p, { width: w, height: h, ground, elevation, objects });
}

export const renameMap = (p: MapProject, name: string): MapProject => (cleanName(name) === p.name && name.trim() ? p : touch(p, { name: cleanName(name) }));
export const setMode = (p: MapProject, mode: MapMode): MapProject => (p.mode === mode ? p : touch(p, { mode }));

/** Cópia independente (novo id e nome) para «Duplicar». */
export function duplicateMap(p: MapProject, name: string, now = new Date().toISOString()): MapProject {
  return { ...p, id: newMapId(), name: cleanName(name), ground: p.ground.slice(), elevation: p.elevation.slice(), objects: p.objects.map((o) => ({ ...o })), createdAt: now, updatedAt: now };
}

// --- serialização -------------------------------------------------------------------------------

export function serializeMapProject(p: MapProject): string {
  return JSON.stringify({
    version: 1,
    id: p.id,
    name: p.name,
    mode: p.mode,
    width: p.width,
    height: p.height,
    cell: p.cell,
    ground: Array.from(p.ground),
    elevation: Array.from(p.elevation, round2),
    objects: p.objects,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const asDate = (v: unknown, fallback: string): string => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fallback);

/**
 * Lê um mapa de dados desconhecidos. Tolerante: corrige/recorta o que for possível e nunca lança;
 * devolve `null` só se não houver mapa utilizável (não é objeto, sem tamanho, versão mais recente).
 */
export function parseMapProject(input: unknown, now = new Date().toISOString()): MapProject | null {
  try {
    if (!isRecord(input)) return null;
    if (typeof input.version === 'number' && input.version > 1) return null;
    const ow = Number(input.width);
    const oh = Number(input.height);
    if (!Number.isFinite(ow) || !Number.isFinite(oh) || ow < 1 || oh < 1 || ow > 100_000 || oh > 100_000) return null;
    const srcW = int(ow);
    const srcH = int(oh);
    const width = clamp(srcW, MIN_SIZE, MAX_SIZE);
    const height = clamp(srcH, MIN_SIZE, MAX_SIZE);
    const g = input.ground;
    const e = input.elevation;
    const gl = isRecord(g) || Array.isArray(g) || ArrayBuffer.isView(g) ? (g as ArrayLike<unknown>) : null;
    const el = isRecord(e) || Array.isArray(e) || ArrayBuffer.isView(e) ? (e as ArrayLike<unknown>) : null;
    const ground = new Uint8Array(width * height).fill(BASE_TERRAIN);
    const elevation = new Float32Array(width * height);
    for (let y = 0; y < Math.min(srcH, height); y++) {
      for (let x = 0; x < Math.min(srcW, width); x++) {
        const gv = Number(gl?.[y * srcW + x]);
        if (Number.isInteger(gv) && isValidTerrain(gv)) ground[y * width + x] = gv;
        const ev = Number(el?.[y * srcW + x]);
        if (Number.isFinite(ev)) elevation[y * width + x] = round2(clamp(ev, MIN_HEIGHT, MAX_HEIGHT));
      }
    }
    const objects: MapObject[] = [];
    const used = new Set<string>();
    if (Array.isArray(input.objects)) {
      for (const raw of input.objects) {
        if (objects.length >= MAX_OBJECTS) break;
        if (!isRecord(raw) || typeof raw.type !== 'string' || !isValidObjectType(raw.type)) continue;
        const x = Number(raw.x);
        const y = Number(raw.y);
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) continue;
        let id = typeof raw.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : newObjectId();
        while (used.has(id)) id = newObjectId();
        used.add(id);
        objects.push({ id, type: raw.type, x: round2(x), y: round2(y), rot: Math.round(normRot(Number(raw.rot) || 0)), scale: round2(normScale(Number(raw.scale ?? 1))) });
      }
    }
    const createdAt = asDate(input.createdAt, now);
    return {
      version: 1,
      id: typeof input.id === 'string' && MAP_ID.test(input.id) ? input.id : newMapId(),
      name: cleanName(input.name),
      mode: input.mode === '3d' ? '3d' : '2d',
      width,
      height,
      cell: Number.isFinite(Number(input.cell)) ? clamp(Math.round(Number(input.cell)), MIN_CELL, MAX_CELL) : 64,
      ground,
      elevation,
      objects,
      createdAt,
      updatedAt: asDate(input.updatedAt, createdAt),
    };
  } catch {
    return null;
  }
}

export function parseMapProjectText(text: string): MapProject | null {
  if (text.length > MAX_MAP_BYTES * 2) return null;
  try {
    return parseMapProject(JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text));
  } catch {
    return null;
  }
}

export interface MapSummary {
  id: string;
  name: string;
  mode: MapMode;
  width: number;
  height: number;
  updatedAt: string;
}
export const summarizeMap = (p: MapProject): MapSummary => ({ id: p.id, name: p.name, mode: p.mode, width: p.width, height: p.height, updatedAt: p.updatedAt });

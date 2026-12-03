import { describe, expect, it } from 'vitest';
import { OBJECTS, TERRAINS, terrainByCode } from './catalog';
import { buildColorField, hash2, sampleTerrainColor } from './colors';
import { emptyHistory, pushHistory, redo, undo } from './history';
import {
  MAX_MAP_BYTES, adjustHeight, addObject, brushCells, createMap, duplicateMap, eraseTerrain, findObjectAt, floodFill, moveObject, mulberry32, paintRoad, paintTerrain,
  parseMapProject, parseMapProjectText, removeObject, removeObjectsNear, resizeMap, scatterObjects, serializeMapProject, setMode, smoothHeight, updateObject,
} from './model';

const SAND = 3;
const WATER = 6;
const ASPHALT = 11;
const at = (p: ReturnType<typeof createMap>, x: number, y: number) => p.ground[y * p.width + x];

describe('catálogo', () => {
  it('códigos únicos e cores válidas; desconhecido cai na relva', () => {
    expect(new Set(TERRAINS.map((t) => t.code)).size).toBe(TERRAINS.length);
    for (const t of TERRAINS) expect(t.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(terrainByCode(250).id).toBe('grass');
    expect(TERRAINS.filter((t) => t.road).length).toBeGreaterThanOrEqual(3);
    expect(new Set(OBJECTS.map((o) => o.id)).size).toBe(OBJECTS.length);
  });
});

describe('createMap', () => {
  it('cria com tamanho limitado e relva', () => {
    const p = createMap({ name: '  Vale  ', width: 30, height: 20, mode: '3d' });
    expect([p.width, p.height, p.mode, p.name]).toEqual([30, 20, '3d', 'Vale']);
    expect(p.ground).toHaveLength(600);
    expect(p.elevation).toHaveLength(600);
    expect(createMap({ width: 1, height: 9999 })).toMatchObject({ width: 8, height: 200 });
    expect(createMap({ name: '' }).name).toBe('Mapa sem nome');
    expect(createMap().id).toMatch(/^[a-z0-9_-]{1,64}$/);
  });
});

describe('pincel e terreno', () => {
  it('raio 0 = 1 célula, raio 1 = cruz, quadrado = 3x3; corta nos limites', () => {
    const p = createMap({ width: 10, height: 10 });
    expect(brushCells(p, 5, 5, 0)).toHaveLength(1);
    expect(brushCells(p, 5, 5, 1)).toHaveLength(5);
    expect(brushCells(p, 5, 5, 1, 'square')).toHaveLength(9);
    expect(brushCells(p, 0, 0, 1, 'square')).toHaveLength(4);
  });
  it('pinta, é imutável e devolve o mesmo projeto se nada muda', () => {
    const p = createMap({ width: 10, height: 10 });
    const q = paintTerrain(p, 3, 3, SAND, 1, 'square');
    expect(at(q, 3, 3)).toBe(SAND);
    expect(at(q, 4, 4)).toBe(SAND);
    expect(at(p, 3, 3)).toBe(0);
    expect(paintTerrain(q, 3, 3, SAND, 0)).toBe(q);
    expect(paintTerrain(p, 3, 3, 99)).toBe(p);
  });
  it('borracha volta ao terreno base', () => {
    const p = paintTerrain(createMap({ width: 10, height: 10 }), 2, 2, WATER);
    expect(at(eraseTerrain(p, 2, 2), 2, 2)).toBe(0);
  });
  it('balde preenche só a região contígua', () => {
    let p = createMap({ width: 10, height: 10 });
    for (let y = 0; y < 10; y++) p = paintTerrain(p, 5, y, WATER); // muro vertical
    const q = floodFill(p, 0, 0, SAND);
    expect(at(q, 0, 0)).toBe(SAND);
    expect(at(q, 4, 9)).toBe(SAND);
    expect(at(q, 5, 4)).toBe(WATER);
    expect(at(q, 9, 0)).toBe(0); // outro lado do muro
    expect(floodFill(p, 0, 0, 0)).toBe(p);
    expect(floodFill(p, -1, 0, SAND)).toBe(p);
  });
});

describe('altura', () => {
  it('sobe suave (centro > borda), respeita limites e desce', () => {
    const p = createMap({ width: 12, height: 12 });
    const up = adjustHeight(p, 6, 6, 2, 2);
    expect(up.elevation[6 * 12 + 6]).toBeCloseTo(2);
    expect(up.elevation[6 * 12 + 7]!).toBeLessThan(2);
    expect(up.elevation[6 * 12 + 7]!).toBeGreaterThan(0);
    expect(p.elevation[6 * 12 + 6]).toBe(0);
    let high = p;
    for (let i = 0; i < 20; i++) high = adjustHeight(high, 1, 1, 5, 0);
    expect(high.elevation[13]).toBe(16);
    let low = p;
    for (let i = 0; i < 20; i++) low = adjustHeight(low, 1, 1, -5, 0);
    expect(low.elevation[13]).toBe(-4);
    expect(adjustHeight(p, 1, 1, 0)).toBe(p);
  });
  it('alisar aproxima de vizinhos', () => {
    const peak = adjustHeight(createMap({ width: 10, height: 10 }), 5, 5, 8, 0);
    const flat = smoothHeight(peak, 5, 5, 0);
    expect(flat.elevation[55]!).toBeLessThan(8);
  });
});

describe('estradas', () => {
  it('liga dois pontos sem falhas (inclui diagonal) e só pinta estrada', () => {
    const p = createMap({ width: 20, height: 20 });
    const q = paintRoad(p, [{ x: 1.5, y: 1.5 }, { x: 15.5, y: 15.5 }], ASPHALT, 1);
    for (let i = 1; i <= 15; i++) expect(at(q, i, i)).toBe(ASPHALT);
    // contínua: cada célula pintada tem um vizinho 4-conexo pintado (exceto extremos)
    expect(at(q, 1, 2) === ASPHALT || at(q, 2, 1) === ASPHALT).toBe(true);
    expect(at(q, 10, 2)).toBe(0);
  });
  it('largura e polilinha com várias pontas', () => {
    const p = createMap({ width: 20, height: 20 });
    const wide = paintRoad(p, [{ x: 2, y: 10 }, { x: 18, y: 10 }], 9, 4);
    expect(at(wide, 10, 8)).toBe(9);
    expect(at(wide, 10, 11)).toBe(9);
    expect(at(wide, 10, 6)).toBe(0);
    const bent = paintRoad(p, [{ x: 2.5, y: 2.5 }, { x: 10.5, y: 2.5 }, { x: 10.5, y: 12.5 }], 10, 1);
    expect(at(bent, 6, 2)).toBe(10);
    expect(at(bent, 10, 8)).toBe(10);
    expect(paintRoad(p, [], 10, 2)).toBe(p);
    expect(paintRoad(p, [{ x: 1, y: 1 }], 200, 2)).toBe(p);
    expect(paintRoad(p, [{ x: NaN, y: 1 }], 10, 2)).toBe(p);
  });
});

describe('objetos', () => {
  const base = createMap({ width: 20, height: 20 });
  it('colocar, mover, atualizar, remover', () => {
    const a = addObject(base, { type: 'tree', x: 5.5, y: 6.5, id: 'o1', rot: 400, scale: 9 });
    expect(a.objects).toEqual([{ id: 'o1', type: 'tree', x: 5.5, y: 6.5, rot: 40, scale: 3 }]);
    expect(addObject(base, { type: 'nada', x: 1, y: 1 })).toBe(base);
    expect(addObject(base, { type: 'tree', x: NaN, y: 1 })).toBe(base);
    expect(addObject(base, { type: 'tree', x: 99, y: -5 }).objects[0]).toMatchObject({ x: 20, y: 0 });
    const moved = moveObject(a, 'o1', 8, 9);
    expect(moved.objects[0]).toMatchObject({ x: 8, y: 9 });
    expect(moveObject(a, 'zz', 1, 1)).toBe(a);
    expect(updateObject(a, 'o1', { rot: -90, scale: 1.5 }).objects[0]).toMatchObject({ rot: 270, scale: 1.5 });
    expect(removeObject(a, 'o1').objects).toHaveLength(0);
    expect(removeObject(a, 'zz')).toBe(a);
  });
  it('encontrar e apagar por raio', () => {
    let p = addObject(base, { type: 'rock', x: 3, y: 3, id: 'a' });
    p = addObject(p, { type: 'tree', x: 10, y: 10, id: 'b' });
    expect(findObjectAt(p, 3.1, 3.1)?.id).toBe('a');
    expect(findObjectAt(p, 15, 15)).toBeUndefined();
    expect(removeObjectsNear(p, 3, 3, 1).objects.map((o) => o.id)).toEqual(['b']);
    expect(removeObjectsNear(p, 18, 3, 1)).toBe(p);
  });
  it('espalhar: determinístico com rng, respeita densidade, água e espaçamento', () => {
    let p = paintTerrain(createMap({ width: 30, height: 30 }), 15, 15, WATER, 3);
    const s1 = scatterObjects(p, 15, 15, 8, 'tree', 0.2, mulberry32(7));
    const s2 = scatterObjects(p, 15, 15, 8, 'tree', 0.2, mulberry32(7));
    expect(s1.objects.map((o) => [o.x, o.y])).toEqual(s2.objects.map((o) => [o.x, o.y]));
    expect(s1.objects.length).toBeGreaterThan(5);
    for (const o of s1.objects) expect(terrainByCode(s1.ground[Math.floor(o.y) * 30 + Math.floor(o.x)]!).water).toBeFalsy();
    for (let i = 0; i < s1.objects.length; i++) for (let j = i + 1; j < s1.objects.length; j++) expect(Math.hypot(s1.objects[i]!.x - s1.objects[j]!.x, s1.objects[i]!.y - s1.objects[j]!.y)).toBeGreaterThan(0.5);
    const sparse = scatterObjects(createMap({ width: 30, height: 30 }), 15, 15, 8, 'bush', 0.03, mulberry32(7));
    const dense = scatterObjects(createMap({ width: 30, height: 30 }), 15, 15, 8, 'bush', 0.5, mulberry32(7));
    expect(dense.objects.length).toBeGreaterThan(sparse.objects.length);
    expect(scatterObjects(p, 5, 5, 3, 'nada', 1)).toBe(p);
    expect(scatterObjects(p, 5, 5, 3, 'tree', 0)).toBe(p);
    p = scatterObjects(p, 5, 5, 3, 'tree', 1, mulberry32(1));
    expect(p.objects.length).toBeGreaterThan(0);
  });
});

describe('redimensionar e duplicar', () => {
  it('mantém o conteúdo, corta o que sai e enche de relva', () => {
    let p = paintTerrain(createMap({ width: 20, height: 20 }), 15, 15, SAND);
    p = addObject(p, { type: 'tree', x: 15.5, y: 15.5, id: 'x' });
    p = addObject(p, { type: 'tree', x: 2, y: 2, id: 'y' });
    const small = resizeMap(p, 10, 10);
    expect(small.ground).toHaveLength(100);
    expect(small.objects.map((o) => o.id)).toEqual(['y']);
    const big = resizeMap(p, 40, 30);
    expect(at(big, 15, 15)).toBe(SAND);
    expect(big.ground).toHaveLength(1200);
    const shifted = resizeMap(p, 20, 20, 2, 2);
    expect(at(shifted, 17, 17)).toBe(SAND);
    expect(resizeMap(p, 20, 20)).toBe(p);
    expect(resizeMap(p, 1000, 3)).toMatchObject({ width: 200, height: 8 });
  });
  it('duplicar é independente', () => {
    const p = addObject(createMap({ width: 10, height: 10 }), { type: 'rock', x: 1, y: 1 });
    const d = duplicateMap(p, 'Cópia');
    expect(d.id).not.toBe(p.id);
    d.ground[0] = 5;
    d.objects[0]!.x = 9;
    expect(p.ground[0]).toBe(0);
    expect(p.objects[0]!.x).toBe(1);
  });
});

describe('serialização', () => {
  it('ida e volta sem perder nada, incluindo trocar de modo', () => {
    let p = createMap({ name: 'Ilha', width: 12, height: 9, mode: '3d' });
    p = paintTerrain(p, 3, 3, WATER, 2);
    p = adjustHeight(p, 6, 6, 3.456, 1);
    p = addObject(p, { type: 'pine', x: 4.25, y: 5.75, rot: 33, scale: 1.2, id: 'p1' });
    const back = parseMapProject(JSON.parse(serializeMapProject(p)))!;
    expect(back.ground).toEqual(p.ground);
    const r2 = (a: Float32Array) => Array.from(a, (v) => Math.round(v * 100) / 100);
    expect(r2(back.elevation)).toEqual(r2(p.elevation));
    expect(back.objects).toEqual(p.objects);
    expect([back.id, back.name, back.mode, back.width, back.height]).toEqual([p.id, 'Ilha', '3d', 12, 9]);
    const as2d = setMode(back, '2d');
    expect(as2d.ground).toBe(back.ground);
    expect(as2d.objects).toBe(back.objects);
    expect(setMode(as2d, '2d')).toBe(as2d);
  });
  it('é tolerante a lixo e nunca lança', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}, { width: 'a', height: 3 }, { width: 10, height: -1 }, { version: 2, width: 10, height: 10 }, { width: 1e9, height: 10 }]) expect(parseMapProject(bad)).toBeNull();
    const weird = parseMapProject({
      width: 10, height: 10, name: 42, mode: 'xyz', cell: 'gigante', ground: [1, 2, 'a', 999, null, -3, 1.5], elevation: [100, -100, NaN, 'x'],
      objects: [{ type: 'tree', x: 1, y: 1, id: 'dup' }, { type: 'tree', x: 2, y: 2, id: 'dup' }, { type: 'dragão', x: 1, y: 1 }, { type: 'rock', x: 'a', y: 1 }, null, 7, { type: 'rock', x: 500, y: 1 }],
      createdAt: 'ontem',
    })!;
    expect(weird.name).toBe('Mapa sem nome');
    expect(weird.mode).toBe('2d');
    expect(weird.cell).toBe(64);
    expect(weird.ground).toHaveLength(100);
    expect(Array.from(weird.ground.slice(0, 7))).toEqual([1, 2, 0, 0, 0, 0, 0]);
    expect(weird.elevation[0]).toBe(16);
    expect(weird.elevation[1]).toBe(-4);
    expect(weird.elevation[2]).toBe(0);
    expect(weird.objects).toHaveLength(2);
    expect(new Set(weird.objects.map((o) => o.id)).size).toBe(2);
    expect(Number.isNaN(Date.parse(weird.createdAt))).toBe(false);
  });
  it('recorta mapas grandes demais e reorganiza as linhas', () => {
    const w = 300;
    const ground = new Array(w * 10).fill(0);
    ground[0 * w + 199] = 3; // dentro
    ground[0 * w + 250] = 4; // fora (cortado)
    const p = parseMapProject({ width: w, height: 10, ground })!;
    expect(p.width).toBe(200);
    expect(p.ground[199]).toBe(3);
    expect(p.ground).toHaveLength(2000);
  });
  it('texto: JSON inválido ou enorme dá null', () => {
    expect(parseMapProjectText('{não é json')).toBeNull();
    expect(parseMapProjectText('x'.repeat(MAX_MAP_BYTES * 2 + 1))).toBeNull();
    expect(parseMapProjectText('﻿' + serializeMapProject(createMap()))).not.toBeNull();
  });
});

describe('histórico', () => {
  it('desfaz, refaz, limpa o futuro e respeita o limite', () => {
    let h = emptyHistory<number>();
    h = pushHistory(h, 1);
    h = pushHistory(h, 2);
    const u = undo(h, 3)!;
    expect(u.value).toBe(2);
    const r = redo(u.history, u.value)!;
    expect(r.value).toBe(3);
    expect(undo(emptyHistory<number>(), 1)).toBeNull();
    expect(redo(h, 1)).toBeNull();
    expect(pushHistory(u.history, 9).future).toEqual([]);
    let big = emptyHistory<number>();
    for (let i = 0; i < 200; i++) big = pushHistory(big, i, 50);
    expect(big.past).toHaveLength(50);
    expect(big.past[49]).toBe(199);
  });
});

describe('cores', () => {
  it('determinístico, no intervalo e com espuma/mistura entre terrenos', () => {
    expect(hash2(3, 4)).toBe(hash2(3, 4));
    let p = createMap({ width: 10, height: 10 });
    p = paintTerrain(p, 5, 5, WATER, 2);
    const f = buildColorField(p);
    const a: number[] = [0, 0, 0];
    const b: number[] = [0, 0, 0];
    sampleTerrainColor(f, 5.5, 5.5, a);
    sampleTerrainColor(f, 5.5, 5.5, b);
    expect(a).toEqual(b);
    expect(a[2]!).toBeGreaterThan(a[0]!); // água é azulada
    sampleTerrainColor(f, 0.5, 0.5, b);
    expect(b[1]!).toBeGreaterThan(b[2]!); // relva é esverdeada
    for (const [x, y] of [[-5, -5], [99, 99], [3.3, 4.7]] as const) {
      sampleTerrainColor(f, x, y, a);
      for (const v of a) expect(v >= 0 && v <= 255 && Number.isFinite(v)).toBe(true);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { describeEffect, effectiveMax, effectiveValue, modifiersOf, movementOf } from './conditions';
import { applyCommand, emptyTable, viewFor } from './reducer';
import { testsOf } from './rolls';
import type { Actor, Command, SheetCollection, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };

const collections: SheetCollection[] = [
  { key: 'a', label: 'Atributos', role: 'attributes', entries: [{ id: 'forca', name: 'Força' }] },
  { key: 's', label: 'Perícias', role: 'skills', entries: [{ id: 'atletismo', name: 'Atletismo', dice: '1d20', bonusRef: 'forca' }] },
  { key: 'sp', label: 'Espécies', role: 'species', entries: [{ id: 'anao', name: 'Anão', effects: [{ target: 'movement', mode: 'add', value: -1 }] }, { id: 'elfo', name: 'Elfo', effects: [{ target: 'movement', mode: 'add', value: 1 }] }] },
  {
    key: 'c',
    label: 'Condições',
    role: 'conditions',
    entries: [
      { id: 'caido', name: 'Caído', summary: 'No chão.', effects: [{ target: 'movement', mode: 'mul', value: 0.5 }] },
      { id: 'sangrar', name: 'A sangrar', effects: [{ target: 'resource', name: 'Vida', mode: 'add', value: -3 }, { target: 'movement', mode: 'add', value: -1 }] },
      { id: 'veneno', name: 'Envenenado', effects: [{ target: 'tests', mode: 'add', value: -2 }, { target: 'attribute', ref: 'forca', mode: 'add', value: -1 }] },
      { id: 'atordoado', name: 'Atordoado', effects: [{ target: 'movement', mode: 'mul', value: 0 }] },
    ],
  },
];
const limits = { baseMovement: 6 };
const base = { id: 'pc1', name: 'Brynn', species: 'anao', attributes: [{ ref: 'forca', value: 3 }], skills: [{ ref: 'atletismo', value: 2 }], resources: [{ name: 'Vida', current: 14, max: 14 }], conditions: [] as unknown[] };
const withCond = (...refs: Array<string | [string, number]>) => ({ ...base, conditions: refs.map((r) => (Array.isArray(r) ? { ref: r[0], value: r[1] } : { ref: r, value: 0 })) });

describe('condições com efeitos', () => {
  it('movimento: base do sistema +/- espécie e carreira, mínimo 1', () => {
    expect(movementOf(base, collections, limits)).toBe(5); // anão: 6 - 1
    expect(movementOf({ ...base, species: 'elfo' }, collections, limits)).toBe(7);
    expect(movementOf({ ...base, species: 'x' }, collections, limits)).toBe(6); // sem efeito
    expect(movementOf({ ...base, species: 'x' }, collections, {})).toBe(6); // base por omissão
    expect(movementOf({ ...base, movement: 99 }, collections, limits)).toBe(5); // o valor à mão já não conta
    expect(movementOf(withCond('atordoado'), collections, limits)).toBe(1); // nunca abaixo de 1
  });
  it('as condições somam e multiplicam o movimento', () => {
    expect(movementOf(withCond('caido'), collections, limits)).toBe(2.5);
    expect(movementOf(withCond('sangrar'), collections, limits)).toBe(4);
        expect(movementOf(withCond(['sangrar', 2]), collections, limits)).toBe(3); // dois níveis: -2
  });
  it('vida máxima e atributos mudam, e os testes contam a penalização', () => {
    const mods = modifiersOf(withCond('sangrar', 'veneno'), collections);
    expect(effectiveMax('Vida', 14, mods)).toBe(11);
    expect(effectiveValue(3, 'forca', mods)).toBe(2);
    expect(mods.tests).toBe(-2);
    const sheet = { characterId: 'pc1', playerId: 'p', character: withCond('veneno') };
    const t = testsOf(sheet, collections, '1d20').find((x) => x.label === 'Atletismo')!;
    expect(t.expr).toBe('1d20+2'); // perícia 2 + força 2 (3-1 pelo veneno) - 2 de todos os testes
  });
  it('descreve os efeitos em texto', () => {
    const names = new Map([['forca', 'Força']]);
    expect(describeEffect({ target: 'movement', mode: 'add', value: -1 }, names)).toBe('Movimento −1');
    expect(describeEffect({ target: 'resource', name: 'Vida', mode: 'mul', value: 0.5 }, names)).toBe('Vida máx. ×0,5');
    expect(describeEffect({ target: 'attribute', ref: 'forca', mode: 'add', value: 1 }, names)).toBe('Força +1');
  });
});

function table(): TableState {
  let s = emptyTable('c');
  const run = (c: Command, a: Actor = gm) => {
    const o = applyCommand(s, a, c);
    if (!o.ok) throw new Error(o.error);
    s = o.state;
  };
  run({ type: 'scene.create', name: 'Cena' });
  const sceneId = s.scenes[0]!.id;
  run({ type: 'sheet.system', collections, limits });
  run({ type: 'token.add', sceneId, token: { name: 'Brynn', characterId: 'pc1', x: 100, y: 100 } });
  run({ type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: base });
  return s;
}
const run = (s: TableState, a: Actor, c: Command) => {
  const o = applyCommand(s, a, c);
  if (!o.ok) throw new Error(o.error);
  return o.state;
};

describe('movimento em círculo', () => {
  it('o servidor calcula o alcance (casas × tamanho da grelha)', () => {
    const s = table();
    const grid = s.scenes[0]!.grid.size;
    expect(s.scenes[0]!.tokens[0]!.reach).toBe(5 * grid);
  });
  it('o jogador fica retido na borda do círculo; dentro dele move-se à vontade', () => {
    let s = table();
    const sc = s.scenes[0]!;
    const t = sc.tokens[0]!;
    const reach = t.reach!;
    s = run(s, ana, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: t.x + reach * 5, y: t.y });
    expect(s.scenes[0]!.tokens[0]!.x).toBeCloseTo(t.x + reach);
    expect(s.scenes[0]!.tokens[0]!.y).toBeCloseTo(t.y);
    // continua a contar a partir do início do turno: não pode «andar mais» do outro lado
    s = run(s, ana, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: t.x, y: t.y + reach * 3 });
    expect(Math.hypot(s.scenes[0]!.tokens[0]!.x - t.x, s.scenes[0]!.tokens[0]!.y - t.y)).toBeCloseTo(reach);
    // dentro do círculo, qualquer sítio vale
    s = run(s, ana, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: t.x + reach / 2, y: t.y });
    expect(s.scenes[0]!.tokens[0]!.x).toBeCloseTo(t.x + reach / 2);
  });
  it('«Novo turno» volta a contar de onde o token está', () => {
    let s = table();
    const sc = s.scenes[0]!;
    const t = sc.tokens[0]!;
    s = run(s, ana, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: t.x + t.reach! * 2, y: t.y });
    const edge = s.scenes[0]!.tokens[0]!.x;
    s = run(s, gm, { type: 'token.resetMovement', sceneId: sc.id });
    s = run(s, ana, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: edge + t.reach! * 2, y: t.y });
    expect(s.scenes[0]!.tokens[0]!.x).toBeCloseTo(edge + t.reach!);
  });
  it('o mestre não tem limite e mudar a posição reinicia o círculo', () => {
    let s = table();
    const sc = s.scenes[0]!;
    const t = sc.tokens[0]!;
    s = run(s, gm, { type: 'token.move', sceneId: sc.id, tokenId: t.id, x: t.x + 1000, y: t.y });
    expect(s.scenes[0]!.tokens[0]!.x).toBe(t.x + 1000);
    expect(s.scenes[0]!.tokens[0]!.origin).toEqual({ x: t.x + 1000, y: t.y });
  });
  it('as condições mudam o alcance já a seguir', () => {
    let s = table();
    const grid = s.scenes[0]!.grid.size;
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: withCond('caido') });
    expect(s.scenes[0]!.tokens[0]!.reach).toBe(2.5 * grid);
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: withCond('atordoado') });
    expect(s.scenes[0]!.tokens[0]!.reach).toBe(grid); // mínimo 1 casa
  });
  it('o mestre pode fixar o movimento no token e tirá-lo', () => {
    let s = table();
    const sc = s.scenes[0]!;
    const grid = sc.grid.size;
    s = run(s, gm, { type: 'token.update', sceneId: sc.id, tokenId: sc.tokens[0]!.id, patch: { movement: 3 } });
    expect(s.scenes[0]!.tokens[0]!.reach).toBe(3 * grid);
    s = run(s, gm, { type: 'token.update', sceneId: sc.id, tokenId: sc.tokens[0]!.id, patch: { movement: null } });
    expect(s.scenes[0]!.tokens[0]!.reach).toBe(5 * grid);
  });
  it('as barras do token usam a vida máxima com as condições', () => {
    let s = table();
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: withCond('sangrar') });
    expect(s.scenes[0]!.tokens[0]!.bars?.[0]).toMatchObject({ label: 'Vida', max: 11, current: 11 });
  });
  it('um jogador não passa da vida máxima atual', () => {
    let s = table();
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: withCond('sangrar') });
    const o = applyCommand(s, ana, { type: 'sheet.edit', characterId: 'pc1', patches: [{ path: ['resources', 0, 'current'], value: 14 }] });
    expect(o.ok).toBe(false);
  });
  it('os jogadores recebem o alcance e a origem no token', () => {
    const s = table();
    const view = viewFor(s, ana);
    expect(view.kind === 'player' && view.scene?.tokens[0]!.reach).toBeGreaterThan(0);
  });
});

describe('efeitos do mapa com posição', () => {
  it('guarda onde, o tamanho e limita aos extremos do mapa', () => {
    let s = table();
    const sc = s.scenes[0]!;
    s = run(s, gm, { type: 'scene.burst', sceneId: sc.id, kind: 'fire', x: 300, y: 200, size: 4 });
    expect(s.scenes[0]!.burst).toMatchObject({ kind: 'fire', x: 300, y: 200, size: 4 });
    s = run(s, gm, { type: 'scene.burst', sceneId: sc.id, kind: 'frost', x: -50, y: 99999, size: 99 });
    expect(s.scenes[0]!.burst).toMatchObject({ x: 0, y: sc.height, size: 6 });
    expect(applyCommand(s, gm, { type: 'scene.burst', sceneId: sc.id, kind: 'meteoro' }).ok).toBe(false);
  });
  it('os jogadores não disparam efeitos', () => {
    const s = table();
    expect(applyCommand(s, ana, { type: 'scene.burst', sceneId: s.scenes[0]!.id, kind: 'heal' }).ok).toBe(false);
  });
});

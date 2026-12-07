import { describe, expect, it } from 'vitest';
import { cleanTables, coverage, coverageWarnings, diceRange, lookup, naturalHit, parseValues, shouldTrigger } from './chance';
import type { RollResult } from './dice';
import { applyCommand, defaultDeps, emptyTable, viewFor, type Deps } from './reducer';
import type { Actor, Command, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };

const raw = {
  id: 'wild', name: 'Surto de magia', dice: '1d100', trigger: 'natural', values: '1', sides: 20, onLabel: 'magia',
  entries: [
    { from: 1, to: 50, text: 'Nada acontece' },
    { from: 51, to: 90, text: 'Bola de fogo', ref: 'fogo' },
    { from: 91, to: 100, text: 'Explosão arcana' },
  ],
};

const d20 = (value: number): RollResult => ({ expr: '1d20', total: value, terms: [{ kind: 'dice', sign: 1, count: 1, sides: 20, rolls: [value], kept: [true] }] });

describe('tabelas de acaso: leitura', () => {
  it('parseValues aceita listas e intervalos', () => {
    expect(parseValues('1, 20, 5-7')).toEqual([1, 5, 6, 7, 20]);
    expect(parseValues('')).toEqual([]);
    expect(parseValues('x, 3')).toEqual([3]);
  });
  it('cleanTables ignora o que não presta e dá valores por omissão', () => {
    const t = cleanTables([raw, { id: '', name: 'x' }, 'lixo', { id: 'b', name: 'B', entries: [{ from: 5, text: 'só' }, { from: 1 }] }]);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ id: 'wild', trigger: 'natural', values: [1], sides: 20, active: true });
    expect(t[1]).toMatchObject({ dice: '1d100', trigger: 'none', active: true });
    expect(t[1]!.entries).toEqual([{ from: 5, to: 5, text: 'só' }]);
  });
  it('lookup acha o intervalo', () => {
    const [t] = cleanTables([raw]);
    expect(lookup(t!, 1)?.text).toBe('Nada acontece');
    expect(lookup(t!, 50)?.text).toBe('Nada acontece');
    expect(lookup(t!, 51)?.text).toBe('Bola de fogo');
    expect(lookup(t!, 100)?.text).toBe('Explosão arcana');
    expect(lookup(t!, 101)).toBeUndefined();
  });
});

describe('tabelas de acaso: conferência', () => {
  it('diceRange', () => {
    expect(diceRange('1d100')).toEqual({ min: 1, max: 100 });
    expect(diceRange('2d6+1')).toEqual({ min: 3, max: 13 });
    expect(diceRange('4d6kh3')).toBeNull();
  });
  it('tabela certa não tem avisos', () => {
    const [t] = cleanTables([raw]);
    expect(coverageWarnings(t!)).toEqual([]);
  });
  it('encontra buracos, sobreposições e intervalos fora do dado', () => {
    const t = cleanTables([{ id: 'a', name: 'A', dice: '1d20', entries: [{ from: 1, to: 5, text: 'a' }, { from: 5, to: 8, text: 'b' }, { from: 12, to: 20, text: 'c' }, { from: 30, to: 40, text: 'd' }] }])[0]!;
    const c = coverage(t);
    expect(c.gaps).toEqual([[9, 11]]);
    expect(c.overlaps).toEqual([[5, 5]]);
    expect(c.outside.map((e) => e.text)).toEqual(['d']);
    expect(coverageWarnings(t)).toHaveLength(3);
  });
});

describe('tabelas de acaso: disparos', () => {
  const [wild] = cleanTables([raw]);
  it('natural: só nas faces escolhidas do dado certo', () => {
    expect(naturalHit(wild!, d20(1))).toBe(true);
    expect(naturalHit(wild!, d20(2))).toBe(false);
    expect(naturalHit(wild!, { expr: '1d8', total: 1, terms: [{ kind: 'dice', sign: 1, count: 1, sides: 8, rolls: [1], kept: [true] }] })).toBe(false);
  });
  it('a etiqueta tem de conter o texto pedido', () => {
    expect(shouldTrigger(wild!, d20(1), 'Bola de Magia', undefined, () => 1)).toBe(true);
    expect(shouldTrigger(wild!, d20(1), 'Ataque', undefined, () => 1)).toBe(false);
  });
  it('chance: dispara quando o d100 fica dentro da percentagem', () => {
    const t = cleanTables([{ ...raw, trigger: 'chance', chance: 10, onLabel: '' }])[0]!;
    expect(shouldTrigger(t, d20(15), '', undefined, () => 10)).toBe(true);
    expect(shouldTrigger(t, d20(15), '', undefined, () => 11)).toBe(false);
  });
  it('ligada a entradas do sistema: só dispara quando se rola essa entrada', () => {
    const t = cleanTables([{ ...raw, onLabel: '', onRefs: [{ ref: 'bola-fogo' }, { ref: 'raio' }] }])[0]!;
    expect(t.onRefs).toEqual(['bola-fogo', 'raio']);
    expect(shouldTrigger(t, d20(1), '', 'raio', () => 1)).toBe(true);
    expect(shouldTrigger(t, d20(1), '', 'atletismo', () => 1)).toBe(false);
    expect(shouldTrigger(t, d20(1), '', undefined, () => 1)).toBe(false);
  });
  it('tabela desligada nunca dispara', () => {
    const t = cleanTables([{ ...raw, active: false }])[0]!;
    expect(shouldTrigger(t, d20(1), 'magia', undefined, () => 1)).toBe(false);
  });
});

describe('tabelas de acaso: na mesa', () => {
  const rolls: number[] = [];
  const deps = (seq: number[]): Deps => {
    let i = 0;
    return { ...defaultDeps, roll: (expr) => {
      const v = seq[i++ % seq.length]!;
      const sides = Number(expr.match(/d(\d+)/)?.[1] ?? 20);
      return { ok: true, result: { expr, total: v, terms: [{ kind: 'dice', sign: 1, count: 1, sides, rolls: [v], kept: [true] }] } };
    } };
  };
  const run = (state: TableState, actor: Actor, command: Command, d: Deps = defaultDeps) => {
    const r = applyCommand(state, actor, command, d);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  const start = () => run(emptyTable('c'), gm, { type: 'chance.sync', tables: [raw] }).state;
  void rolls;

  it('um d20 natural 1 numa «magia» dispara a tabela e o resultado vai a todos', () => {
    // 1.ª rolagem: o d20 (1); 2.ª: o d100 da tabela (70 → Bola de fogo)
    const r = run(start(), ana, { type: 'dice.roll', expr: '1d20', label: 'Magia: Raio' }, deps([1, 70]));
    expect(r.extra).toHaveLength(1);
    expect(r.extra![0]!.from.name).toBe('Surto de magia');
    expect(r.extra![0]!.text).toContain('= 70');
    expect(r.extra![0]!.text).toContain('Bola de fogo');
    expect(r.extra![0]!.to).toBe('all');
    expect(r.state.chat).toHaveLength(2);
  });
  it('um 2 natural não dispara', () => {
    const r = run(start(), ana, { type: 'dice.roll', expr: '1d20', label: 'Magia: Raio' }, deps([2, 70]));
    expect(r.extra).toBeUndefined();
  });
  it('tabela secreta: só o mestre vê o resultado', () => {
    const s = run(emptyTable('c'), gm, { type: 'chance.sync', tables: [{ ...raw, secret: true }] }).state;
    const r = run(s, ana, { type: 'dice.roll', expr: '1d20', label: 'Magia' }, deps([1, 95]));
    expect(r.extra![0]!.to).toBe('gm');
    const view = viewFor(r.state, ana);
    if (view.kind !== 'player') throw new Error('vista');
    expect(view.chat.some((m) => m.from.name === 'Surto de magia')).toBe(false);
  });
  it('o mestre rola a tabela à mão; o jogador não pode', () => {
    const r = run(start(), gm, { type: 'chance.roll', tableId: 'wild' }, deps([95]));
    expect(r.message!.text).toContain('Explosão arcana');
    expect(applyCommand(start(), ana, { type: 'chance.roll', tableId: 'wild' }).ok).toBe(false);
    expect(applyCommand(start(), ana, { type: 'chance.sync', tables: [] }).ok).toBe(false);
  });
});

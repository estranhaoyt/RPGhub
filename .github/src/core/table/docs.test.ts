import { describe, expect, it } from 'vitest';
import { applyCommand, emptyTable, viewFor, type Deps } from './reducer';
import { rollDice } from './dice';
import type { Actor, Command, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };
const rui: Actor = { role: 'player', id: 'inv-rui', name: 'Rui' };
let n = 0;
const deps: Deps = { now: () => new Date('2030-01-01T00:00:00Z'), id: (p) => `${p}_${++n}`, roll: (e) => rollDice(e, () => 3) };
const run = (s: TableState, a: Actor, c: Command) => {
  const o = applyCommand(s, a, c, deps);
  if (!o.ok) throw new Error(o.error);
  return o.state;
};
const bad = (s: TableState, a: Actor, c: Command) => {
  const o = applyCommand(s, a, c, deps);
  return o.ok ? '' : o.error;
};
const P1 = '1'.repeat(32) + '.png';

describe('documentos', () => {
  it('o mestre dá o documento a um jogador; só esse o vê e o pode mostrar a todos', () => {
    let s = emptyTable('c');
    s = run(s, gm, { type: 'doc.add', title: 'Carta', pages: [P1, 'lixo'] });
    const id = s.docs![0]!.id;
    expect(s.docs![0]!.pages).toEqual([P1]);
    const seen = (a: Actor) => { const v = viewFor(s, a); return v.kind === 'player' ? v.docs.map((d) => d.title) : []; };
    expect(seen(ana)).toEqual([]);
    s = run(s, gm, { type: 'doc.give', docId: id, playerId: ana.id });
    expect(seen(ana)).toEqual(['Carta']);
    expect(seen(rui)).toEqual([]);
    expect(bad(s, rui, { type: 'doc.show', docId: id })).toMatch(/Só quem tem/);
    s = run(s, ana, { type: 'doc.show', docId: id });
    expect(seen(rui)).toEqual(['Carta']); // agora está à vista de todos
    expect(bad(s, rui, { type: 'doc.hide' })).toMatch(/Só quem mostra/);
    s = run(s, ana, { type: 'doc.hide' });
    expect(seen(rui)).toEqual([]);
  });
  it('só o mestre importa, dá e apaga', () => {
    const s = run(emptyTable('c'), gm, { type: 'doc.add', title: 'X', pages: [P1] });
    const id = s.docs![0]!.id;
    expect(bad(s, ana, { type: 'doc.add', title: 'Y', pages: [P1] })).toMatch(/Só o mestre/);
    expect(bad(s, ana, { type: 'doc.give', docId: id, playerId: ana.id })).toMatch(/Só o mestre/);
    expect(bad(s, ana, { type: 'doc.remove', docId: id })).toMatch(/Só o mestre/);
  });
});

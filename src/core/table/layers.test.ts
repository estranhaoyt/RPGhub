import { describe, expect, it } from 'vitest';
import { applyCommand, emptyTable, viewFor, type Deps } from './reducer';
import { rollDice } from './dice';
import type { Actor, Command, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };
let n = 0;
const deps: Deps = { now: () => new Date('2030-01-01T00:00:00Z'), id: (p) => `${p}_${++n}`, roll: (e) => rollDice(e, () => 3) };
const run = (s: TableState, a: Actor, c: Command) => {
  const o = applyCommand(s, a, c, deps);
  if (!o.ok) throw new Error(o.error);
  return o.state;
};
const A = 'a'.repeat(32) + '.png';
const B = 'b'.repeat(32) + '.png';

describe('camadas do mapa', () => {
  it('só o mestre as muda e as escondidas nunca chegam aos jogadores', () => {
    let s = emptyTable('c');
    s = run(s, gm, { type: 'scene.create', name: 'Cena' });
    const sceneId = s.scenes[0]!.id;
    s = run(s, gm, { type: 'scene.activate', sceneId });
    const layers = [
      { id: 'l1', name: 'Chão', asset: A, x: 0, y: 0, width: 100, height: 100, visible: true, opacity: 1 },
      { id: 'l2', name: 'Armadilhas', asset: B, x: 10, y: 10, width: 50, height: 50, visible: false, opacity: 0.5 },
    ];
    expect(applyCommand(s, ana, { type: 'scene.layers', sceneId, layers }, deps).ok).toBe(false);
    s = run(s, gm, { type: 'scene.layers', sceneId, layers });
    expect(s.scenes[0]!.layers).toHaveLength(2);
    const v = viewFor(s, ana);
    expect(v.kind === 'player' && v.scene?.layers?.map((l) => l.name)).toEqual(['Chão']);
    expect(JSON.stringify(v)).not.toContain(B);
  });
  it('recusa imagens que não são ficheiros guardados e limita valores', () => {
    let s = emptyTable('c');
    s = run(s, gm, { type: 'scene.create', name: 'Cena' });
    const sceneId = s.scenes[0]!.id;
    s = run(s, gm, { type: 'scene.layers', sceneId, layers: [{ id: 'x', name: 'mau', asset: 'http://evil/x.png', x: 0, y: 0, width: 10, height: 10, visible: true, opacity: 1 }, { id: 'y', name: 'ok', asset: A, x: 0, y: 0, width: 10, height: 10, visible: true, opacity: 9 }] });
    expect(s.scenes[0]!.layers).toEqual([expect.objectContaining({ id: 'y', opacity: 1 })]);
  });
});

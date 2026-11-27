import { describe, expect, it } from 'vitest';
import { applyCommand, emptyTable, viewFor } from './reducer';
import { diffLines } from './saves';
import type { Actor, Command, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };
const rui: Actor = { role: 'player', id: 'inv-rui', name: 'Rui' };

function run(state: TableState, actor: Actor, command: Command): TableState {
  const out = applyCommand(state, actor, command);
  if (!out.ok) throw new Error(out.error);
  return out.state;
}
const fails = (state: TableState, actor: Actor, command: Command) => {
  const out = applyCommand(state, actor, command);
  return out.ok ? '' : out.error;
};

const character = { id: 'pc1', name: 'Brynn', attributes: [{ ref: 'forca', value: 3 }], skills: [{ ref: 'atletismo', value: 2 }, { ref: 'furtividade', value: 1 }], resources: [{ name: 'Vida', current: 10, max: 10 }], abilities: [] };

function table(): TableState {
  let s = emptyTable('camp');
  s = run(s, gm, { type: 'scene.create', name: 'Cena' });
  const sceneId = s.scenes[0]!.id;
  s = run(s, gm, { type: 'token.add', sceneId, token: { name: 'Brynn', characterId: 'pc1', owners: [] } });
  return s;
}

describe('movimento: o dono do personagem move o token', () => {
  it('atribuir a ficha dá o token ao jogador, mesmo sem o marcar como dono', () => {
    let s = table();
    const sceneId = s.scenes[0]!.id;
    const tokenId = s.scenes[0]!.tokens[0]!.id;
    expect(fails(s, ana, { type: 'token.move', sceneId, tokenId, x: 5, y: 5 })).toMatch(/Não podes/);
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    s = run(s, ana, { type: 'token.move', sceneId, tokenId, x: 5, y: 5 });
    const t = s.scenes[0]!.tokens[0]!; // o movimento é limitado pelo alcance: aproxima-se, não salta
    expect(t.x).toBeLessThan(700);
  });
  it('passar o personagem a outro jogador tira o token ao anterior', () => {
    let s = table();
    const sceneId = s.scenes[0]!.id;
    const tokenId = s.scenes[0]!.tokens[0]!.id;
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: rui.id, character });
    expect(s.sheets).toHaveLength(1);
    expect(s.sheets![0]!.playerId).toBe(rui.id);
    expect(fails(s, ana, { type: 'token.move', sceneId, tokenId, x: 5, y: 5 })).toMatch(/Não podes/);
    run(s, rui, { type: 'token.move', sceneId, tokenId, x: 5, y: 5 });
  });
  it('tirar a ficha tira o token', () => {
    let s = table();
    const { id: sceneId, tokens } = s.scenes[0]!;
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    s = run(s, gm, { type: 'sheet.unassign', characterId: 'pc1' });
    expect(fails(s, ana, { type: 'token.move', sceneId, tokenId: tokens[0]!.id, x: 5, y: 5 })).toMatch(/Não podes/);
  });
});

describe('o jogador só muda vida, stamina, mochila e moedas', () => {
  it('atributos, perícias, habilidades e máximos são do mestre', () => {
    let s = run(table(), gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    const e = (path: Array<string | number>, value: unknown): Command => ({ type: 'sheet.edit', characterId: 'pc1', patches: [{ path, value }] });
    expect(fails(s, ana, e(['skills', 0, 'value'], 3))).toMatch(/mestre/);
    expect(fails(s, ana, e(['attributes', 0, 'value'], 4))).toMatch(/mestre/);
    expect(fails(s, ana, e(['resources', 0, 'max'], 99))).toMatch(/mestre/);
    expect(fails(s, ana, e(['abilities'], [{ ref: 'x' }]))).toMatch(/mestre/);
    s = run(s, ana, e(['resources', 0, 'current'], 4));
    expect((s.sheets![0]!.character.resources as Array<{ current: number }>)[0]!.current).toBe(4);
  });
});

describe('valores anteriores (saves)', () => {
  it('guardar, guardar sozinho ao tirar a ficha e apagar', () => {
    let s = run(table(), gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    s = run(s, gm, { type: 'sheet.save', characterId: 'pc1', label: 'Antes do chefe' });
    const list = s.saves!.pc1!;
    expect(list.some((x) => x.label === 'Antes do chefe' && x.kind === 'manual')).toBe(true);
    s = run(s, gm, { type: 'sheet.unassign', characterId: 'pc1' });
    expect(s.saves!.pc1!.length).toBeGreaterThan(list.length); // não se perdem ao tirar a ficha
    s = run(s, gm, { type: 'sheet.save.delete', characterId: 'pc1', saveId: list[0]!.id });
    expect(s.saves!.pc1!.some((x) => x.id === list[0]!.id)).toBe(false);
  });
  it('só o mestre guarda e os jogadores não recebem os saves', () => {
    const s = run(table(), gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    expect(fails(s, ana, { type: 'sheet.save', characterId: 'pc1' })).toMatch(/mestre/);
    expect(JSON.stringify(viewFor(s, ana))).not.toContain('"saves"');
  });
  it('no máximo 100 por personagem', () => {
    let s = run(table(), gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    for (let i = 0; i < 110; i++) s = run(s, gm, { type: 'sheet.save', characterId: 'pc1', label: `s${i}` });
    expect(s.saves!.pc1).toHaveLength(100);
    expect(s.saves!.pc1!.at(-1)!.label).toBe('s109');
  });
  it('cada alteração guarda um ponto automático, que se apaga passados 30 minutos (os manuais ficam)', () => {
    let now = new Date('2030-01-01T20:00:00Z').getTime();
    const deps = { now: () => new Date(now), id: (p: string) => `${p}_${now}_${Math.random()}`, roll: () => ({ ok: false as const, error: 'x' }) };
    const step = (st: TableState, actor: Actor, command: Command) => { const o = applyCommand(st, actor, command, deps); if (!o.ok) throw new Error(o.error); return o.state; };
    let s = step(table(), gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character });
    s = step(s, gm, { type: 'sheet.save', characterId: 'pc1', label: 'manual' });
    const edit = (v: number): Command => ({ type: 'sheet.edit', characterId: 'pc1', patches: [{ path: ['resources', 0, 'current'], value: v }] });
    s = step(s, ana, edit(9));
    s = step(s, ana, edit(8));
    s = step(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: { ...(s.sheets![0]!.character as object), name: 'Brynn 2' } });
    expect(s.saves!.pc1!.filter((x) => x.kind === 'auto').length).toBeGreaterThanOrEqual(3);
    now += 31 * 60 * 1000;
    s = step(s, ana, edit(7));
    expect(s.saves!.pc1!.filter((x) => x.kind === 'auto')).toHaveLength(1); // só o desta alteração
    expect(s.saves!.pc1!.some((x) => x.kind === 'manual')).toBe(true);
  });
  it('mostra o que muda ao restaurar', () => {
    const now = { ...character, resources: [{ name: 'Vida', current: 2, max: 10 }] };
    expect(diffLines(now, character, new Map())).toEqual(['Vida: 2/10 → 10/10']);
  });
});

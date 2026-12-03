import { describe, expect, it } from 'vitest';
import { applyCommand, emptyTable, viewFor, type Deps } from './reducer';
import { rollDice } from './dice';
import { sanitizeCollections } from './sheets';
import type { Actor, Command, RoundEntry, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };
const rui: Actor = { role: 'player', id: 'inv-rui', name: 'Rui' };
let n = 0;
const deps: Deps = { now: () => new Date('2030-01-01T00:00:00Z'), id: (p) => `${p}_${++n}`, roll: (e) => rollDice(e, () => 3) };

function run(state: TableState, actor: Actor, command: Command): TableState {
  const out = applyCommand(state, actor, command, deps);
  if (!out.ok) throw new Error(out.error);
  return out.state;
}
const fails = (state: TableState, actor: Actor, command: Command) => {
  const out = applyCommand(state, actor, command, deps);
  return out.ok ? '' : out.error;
};

const system = sanitizeCollections([
  {
    key: 'conds',
    label: 'Condições',
    role: 'conditions',
    entries: [
      { id: 'veneno', name: 'Veneno', duration: 2, turnEffects: [{ when: 'start', kind: 'damage', resource: 'Vida', amount: '1d4' }] },
      { id: 'atordoado', name: 'Atordoado', turnEffects: [{ when: 'start', kind: 'skip' }] },
      { id: 'regen', name: 'Regeneração', turnEffects: [{ when: 'end', kind: 'heal', amount: '2' }] },
    ],
  },
]);

const brynn = (conditions: unknown[] = []) => ({ id: 'pc1', name: 'Brynn', resources: [{ name: 'Vida', current: 10, max: 10 }], conditions });
const orin = { id: 'pc2', name: 'Orin', resources: [{ name: 'Vida', current: 10, max: 10 }], conditions: [] };

function table(conditions: unknown[] = []): TableState {
  let s = emptyTable('c');
  s = run(s, gm, { type: 'scene.create', name: 'Cena' });
  const sceneId = s.scenes[0]!.id;
  s = run(s, gm, { type: 'sheet.system', collections: system });
  s = run(s, gm, { type: 'token.add', sceneId, token: { name: 'Brynn', characterId: 'pc1' } });
  s = run(s, gm, { type: 'token.add', sceneId, token: { name: 'Orin', characterId: 'pc2' } });
  s = run(s, gm, { type: 'token.add', sceneId, token: { name: 'Lobo', hidden: true } });
  s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: brynn(conditions) });
  s = run(s, gm, { type: 'sheet.assign', characterId: 'pc2', playerId: rui.id, character: orin });
  const toks = s.scenes[0]!.tokens;
  const order: RoundEntry[] = [
    { id: 'e1', name: 'Brynn', tokenId: toks[0]!.id, characterId: 'pc1' },
    { id: 'e2', name: 'Orin', tokenId: toks[1]!.id, characterId: 'pc2' },
    { id: 'e3', name: 'Lobo', tokenId: toks[2]!.id, hidden: true },
  ];
  return run(s, gm, { type: 'round.config', order });
}

describe('modo ronda', () => {
  it('começa na primeira entrada e a vez passa em ordem, voltando a dar a volta', () => {
    let s = table();
    s = run(s, gm, { type: 'round.start' });
    expect(s.round).toMatchObject({ active: true, number: 1, current: 0 });
    s = run(s, gm, { type: 'round.next' });
    expect(s.round!.current).toBe(1);
    s = run(s, gm, { type: 'round.next' });
    s = run(s, gm, { type: 'round.next' });
    expect(s.round).toMatchObject({ number: 2, current: 0 });
  });

  it('só o mestre ou quem está a jogar passa a vez', () => {
    let s = table();
    s = run(s, gm, { type: 'round.start' });
    expect(fails(s, rui, { type: 'round.next' })).toMatch(/Só o mestre ou quem está a jogar/);
    expect(fails(s, ana, { type: 'round.config', order: [] })).toMatch(/Só o mestre/);
    s = run(s, ana, { type: 'round.next' });
    expect(s.round!.current).toBe(1);
  });

  it('os jogadores não veem as entradas escondidas', () => {
    let s = table();
    s = run(s, gm, { type: 'round.start' });
    const v = viewFor(s, ana);
    expect(v.kind === 'player' && v.round.order.map((e) => e.name)).toEqual(['Brynn', 'Orin']);
    expect(JSON.stringify(v)).not.toContain('Lobo');
  });

  it('a condição só age na ronda de quem a tem: veneno tira vida no início da vez e acaba depois da duração', () => {
    let s = table([{ ref: 'veneno', value: 1 }]);
    s = run(s, gm, { type: 'round.start' });
    // início da vez da Brynn: 1d4 com dado fixo a 3 → perde 3 (sem o 1d4 a correr na vez dos outros)
    expect((s.sheets![0]!.character.resources as any[])[0].current).toBe(7);
    s = run(s, gm, { type: 'round.next' }); // fim da vez dela (duração 2→1) e início do Orin
    expect((s.sheets![0]!.character.conditions as any[])[0].left).toBe(1);
    expect((s.sheets![1]!.character.resources as any[])[0].current).toBe(10);
    s = run(s, gm, { type: 'round.next' });
    s = run(s, gm, { type: 'round.next' }); // dá a volta: Brynn começa outra vez
    expect((s.sheets![0]!.character.resources as any[])[0].current).toBe(4);
    s = run(s, gm, { type: 'round.next' }); // fim da 2ª vez: a duração acaba
    expect((s.sheets![0]!.character.conditions as any[]).length).toBe(0);
  });

  it('atordoado perde a vez e a vez passa sozinha', () => {
    let s = table();
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc2', character: { ...orin, conditions: [{ ref: 'atordoado' }] } });
    s = run(s, gm, { type: 'round.start' });
    s = run(s, gm, { type: 'round.next' });
    expect(s.round!.order[s.round!.current]!.name).toBe('Lobo');
    expect(s.chat.at(-1)!.text).toMatch(/Orin perde a vez/);
  });

  it('cura no fim da vez e não passa do máximo', () => {
    let s = table();
    s = run(s, gm, { type: 'sheet.publish', characterId: 'pc1', character: { ...brynn([{ ref: 'regen' }]), resources: [{ name: 'Vida', current: 9, max: 10 }] } });
    s = run(s, gm, { type: 'round.start' });
    s = run(s, gm, { type: 'round.next' });
    expect((s.sheets![0]!.character.resources as any[])[0].current).toBe(10);
  });

  it('cada jogador rola a sua iniciativa; o mestre só rola os monstros; ordena do maior para o menor', () => {
    let s = table();
    let k = 0;
    const seq = [5, 15, 10];
    const d: Deps = { ...deps, roll: () => ({ ok: true, result: { total: seq[k++ % 3]! } } as never) };
    const step = (actor: Actor, cmd: Command) => { const o = applyCommand(s, actor, cmd, d); if (!o.ok) throw new Error(o.error); s = o.state; };
    const idOf = (name: string) => s.round!.order.find((e) => e.name === name)!.id;
    step(gm, { type: 'round.roll' }); // só o Lobo (5)
    expect(s.round!.order.find((e) => e.name === 'Lobo')!.initiative).toBe(5);
    expect(s.round!.order.find((e) => e.name === 'Brynn')!.initiative).toBeUndefined();
    expect(fails(s, rui, { type: 'round.roll', entryId: idOf('Brynn') })).toMatch(/teu personagem/);
    expect(fails(s, ana, { type: 'round.roll' })).toMatch(/teu personagem/);
    step(ana, { type: 'round.roll', entryId: idOf('Brynn') }); // 15
    step(rui, { type: 'round.roll', entryId: idOf('Orin') }); // 10
    expect(s.round!.order.map((e) => e.name)).toEqual(['Brynn', 'Orin', 'Lobo']);
    expect(fails(s, ana, { type: 'round.roll', entryId: idOf('Brynn') })).toMatch(/Já rolaste/);
  });

  it('a duração e os efeitos configurados chegam ao índice do sistema', () => {
    const veneno = system[0]!.entries.find((e) => e.id === 'veneno')!;
    expect(veneno.duration).toBe(2);
    expect(veneno.turnEffects).toEqual([{ when: 'start', kind: 'damage', resource: 'Vida', amount: '1d4' }]);
  });
});

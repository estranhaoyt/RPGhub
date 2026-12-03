import { describe, expect, it } from 'vitest';
import { armorOf, effectiveValue, modifiersOf, movementOf, weightLoad } from './conditions';
import { cleanLimits } from './limits';
import { clampCharacter } from './limits';
import { applyCommand, emptyTable, viewFor } from './reducer';
import { GM_OWNER } from './types';
import type { Actor, Command, SheetCollection, TableState } from './types';

const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const ana: Actor = { role: 'player', id: 'inv-ana', name: 'Ana' };
const bob: Actor = { role: 'player', id: 'inv-bob', name: 'Bob' };

const collections: SheetCollection[] = [
  { key: 'a', label: 'Atributos', role: 'attributes', entries: [{ id: 'forca', name: 'Força' }, { id: 'perc', name: 'Percepção', max: 10 }] },
  { key: 'sp', label: 'Espécies', role: 'species', entries: [
    { id: 'anao', name: 'Anão', effects: [{ target: 'attribute', ref: 'forca', mode: 'add', value: 2 }, { target: 'attribute', ref: 'perc', mode: 'add', value: -1 }] },
    { id: 'elfo', name: 'Elfo', movement: 7, effects: [{ target: 'attribute', ref: 'perc', mode: 'add', value: 3 }] },
  ] },
  { key: 'cl', label: 'Classes', role: 'classes', entries: [{ id: 'guerreiro', name: 'Guerreiro', effects: [{ target: 'attribute', ref: 'forca', mode: 'add', value: 2 }, { target: 'armor', mode: 'add', value: 2 }] }] },
  { key: 'i', label: 'Itens', role: 'items', entries: [{ id: 'escudo', name: 'Escudo', armor: 3 }, { id: 'placas', name: 'Placas', armor: 30 }] },
  { key: 'c', label: 'Condições', role: 'conditions', entries: [{ id: 'fortalecido', name: 'Fortalecido', effects: [{ target: 'attribute', ref: 'forca', mode: 'add', value: 4 }] }] },
];
const base = { id: 'pc1', name: 'Brynn', attributes: [{ ref: 'forca', value: 3 }, { ref: 'perc', value: 9 }], resources: [{ name: 'Vida', current: 14, max: 14 }], conditions: [] as unknown[] };

describe('características de espécie e classe', () => {
  it('aplicam-se sozinhas e a espécie sem movimento não mexe nele', () => {
    const c = { ...base, species: 'anao' };
    const mods = modifiersOf(c, collections);
    expect(effectiveValue(3, 'forca', mods)).toBe(5);
    expect(effectiveValue(9, 'perc', mods)).toBe(8);
  });
  it('o limite dos bónus é o TOTAL somado', () => {
    const c = { ...base, species: 'anao', class: 'guerreiro', conditions: [{ ref: 'fortalecido', value: 0 }] };
    // +2 espécie, +2 classe, +4 condição = +8; com limite total de 5 só entra +5
    const mods = modifiersOf(c, collections, { bonusMax: 5 });
    expect(effectiveValue(3, 'forca', mods)).toBe(8);
    expect(effectiveValue(3, 'forca', modifiersOf(c, collections))).toBe(11);
  });
  it('o valor final nunca passa do máximo do sistema', () => {
    const c = { ...base, species: 'elfo' };
    expect(effectiveValue(9, 'perc', modifiersOf(c, collections, {}))).toBeLessThanOrEqual(10);
  });
});

describe('armadura', () => {
  it('soma ficha, itens equipados e efeitos, até 20', () => {
    const eq = (id: string, equipped = true) => ({ itemRef: id, quantity: 1, equipped });
    expect(armorOf({ ...base }, collections)).toBe(0); // sem armadura equipada
    expect(armorOf({ ...base, armor: 9 }, collections)).toBe(0); // o valor à mão já não conta
    expect(armorOf({ ...base, class: 'guerreiro' }, collections)).toBe(0); // efeitos só com armadura equipada
    expect(armorOf({ ...base, inventory: [eq('escudo', false)] }, collections)).toBe(0);
    expect(armorOf({ ...base, inventory: [eq('escudo')] }, collections)).toBe(3);
    expect(armorOf({ ...base, class: 'guerreiro', inventory: [eq('escudo')] }, collections)).toBe(5);
    expect(armorOf({ ...base, inventory: [eq('placas'), eq('escudo')] }, collections)).toBe(20);
  });
  it('limites são aplicados à ficha', () => {
    const out = clampCharacter({ ...base, attributes: [{ ref: 'perc', value: 15 }, { ref: 'forca', value: 99 }] }, collections, { attributeMax: 12 });
    expect((out.attributes as Array<{ value: number }>).map((r) => r.value)).toEqual([10, 12]);
  });
});

function run(state: TableState, actor: Actor, command: Command): TableState {
  const r = applyCommand(state, actor, command);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('mesa: dano, tokens automáticos e nevoeiro', () => {
  const start = (): TableState => {
    let s = run(emptyTable('c'), gm, { type: 'scene.create', name: 'Taverna', width: 1400, height: 1400 });
    s = run(s, gm, { type: 'sheet.system', collections, limits: { attributeMax: 12 } });
    return s;
  };
  it('dano: a armadura trava pontos, e ignora-se quando pedido', () => {
    let s = start();
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: { ...base, inventory: [{ itemRef: 'escudo', quantity: 1, equipped: true }] } });
    s = run(s, gm, { type: 'sheet.damage', characterId: 'pc1', amount: 6 });
    expect((s.sheets![0]!.character.resources as Array<{ current: number }>)[0]!.current).toBe(11); // 6 − armadura 3 = 3
    s = run(s, gm, { type: 'sheet.damage', characterId: 'pc1', amount: 6, ignoreArmor: true });
    expect((s.sheets![0]!.character.resources as Array<{ current: number }>)[0]!.current).toBe(5); // 11 − 6, sem armadura
  });
  it('ficha de NPC: fica do mestre, liga ao token do NPC e os jogadores não a vêem', () => {
    let s = start();
    const sceneId = s.scenes[0]!.id;
    s = run(s, gm, { type: 'token.ensure', sceneId, items: [{ npcId: 'npc1', name: 'Ogre' }] } as Command);
    expect(s.scenes[0]!.tokens.filter((t) => t.npcId === 'npc1')).toHaveLength(1);
    s = run(s, gm, { type: 'sheet.assign', characterId: 'ch-ogre', playerId: GM_OWNER, npcId: 'npc1', character: { ...base, id: 'ch-ogre', name: 'Ogre' } });
    const tokens = s.scenes[0]!.tokens.filter((t) => t.npcId === 'npc1' || t.characterId === 'ch-ogre');
    expect(tokens).toHaveLength(1); // não nasce um token repetido
    expect(tokens[0]!.characterId).toBe('ch-ogre');
    expect(tokens[0]!.owners).toEqual([]);
    const player = viewFor(s, ana);
    if (player.kind !== 'player') throw new Error('esperava vista de jogador');
    expect(player.sheets).toHaveLength(0);
    expect(player.others).toHaveLength(0);
    const master = viewFor(s, gm);
    if (master.kind !== 'gm') throw new Error('esperava vista do mestre');
    expect(master.table.sheets).toHaveLength(1);
  });
  it('atribuir cria o token escondido e liga o jogador', () => {
    let s = start();
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: base });
    const t = s.scenes[0]!.tokens.find((x) => x.characterId === 'pc1')!;
    expect(t.owners).toEqual([ana.id]);
    expect(t.hidden && t.off).toBe(true);
    expect(viewFor(s, ana).kind === 'player' && (viewFor(s, ana) as { scene: { tokens: unknown[] } }).scene.tokens.length).toBe(0);
  });
  it('a ficha é posta dentro dos limites ao atribuir', () => {
    let s = start();
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: { ...base, attributes: [{ ref: 'perc', value: 15 }] } });
    expect((s.sheets![0]!.character.attributes as Array<{ value: number }>)[0]!.value).toBe(10);
  });
  it('nevoeiro: esconde tokens fora da zona revelada, e o jogador vê os seus', () => {
    let s = start();
    const sid = s.scenes[0]!.id;
    s = run(s, gm, { type: 'token.add', sceneId: sid, token: { name: 'Orc', x: 1000, y: 1000 } });
    s = run(s, gm, { type: 'token.add', sceneId: sid, token: { name: 'Ana', x: 100, y: 100, owners: [ana.id] } });
    s = run(s, gm, { type: 'fog.set', sceneId: sid, on: true, vision: 2 });
    const names = (a: Actor) => ((viewFor(s, a) as { scene: { tokens: Array<{ name: string }> } }).scene.tokens).map((t) => t.name);
    expect(names(bob)).toEqual(['Ana']); // a visão do jogador revela a sua zona, o Orc fica no escuro
    expect(names(ana)).toEqual(['Ana']);
    s = run(s, gm, { type: 'fog.all', sceneId: sid, reveal: true });
    expect(names(bob).sort()).toEqual(['Ana', 'Orc']);
    s = run(s, gm, { type: 'fog.all', sceneId: sid, reveal: false });
    expect(names(bob)).toEqual([]);
    expect(names(ana)).toEqual(['Ana']);
  });
});

describe('o jogador não edita a ficha', () => {
  const setup = (): TableState => {
    let s = run(emptyTable('c'), gm, { type: 'sheet.system', collections, limits: {} });
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: { ...base, name: 'Brynn', attributes: [{ ref: 'forca', value: 3 }] } });
    return s;
  };
  const edit = (s: TableState, patches: Array<{ path: Array<string | number>; value: unknown }>) => applyCommand(s, ana, { type: 'sheet.edit', characterId: 'pc1', patches } as Command);
  it('muda vida, mochila e moedas; o resto é do mestre', () => {
    const s = setup();
    expect(edit(s, [{ path: ['resources', 0, 'current'], value: 5 }]).ok).toBe(true);
    expect(edit(s, [{ path: ['name'], value: 'Outro' }]).ok).toBe(false);
    expect(edit(s, [{ path: ['attributes'], value: [{ ref: 'forca', value: 9 }] }]).ok).toBe(false);
    expect(edit(s, [{ path: ['attributes', 0, 'value'], value: 4 }]).ok).toBe(false);
  });
});

describe('mudar o limite do sistema corrige fichas já atribuídas', () => {
  it('baixar o limite desce logo os valores', () => {
    let s = run(emptyTable('c'), gm, { type: 'sheet.system', collections, limits: {} });
    s = run(s, gm, { type: 'sheet.assign', characterId: 'pc1', playerId: ana.id, character: { ...base, attributes: [{ ref: 'forca', value: 15 }] } });
    expect((s.sheets![0]!.character.attributes as Array<{ value: number }>)[0]!.value).toBe(15);
    s = run(s, gm, { type: 'sheet.system', collections, limits: { attributeMax: 10 } });
    expect((s.sheets![0]!.character.attributes as Array<{ value: number }>)[0]!.value).toBe(10);
  });
});

describe('peso', () => {
  const cols = [{ key: 'i', label: 'Itens', role: 'items', entries: [{ id: 'saco', name: 'Saco', weight: 4 }, { id: 'ouro', name: 'Ouro', weight: 1 }] }] as never;
  const lim = { weightIdeal: 5, weightMax: 10, weightEffects: { over: [{ target: 'movement', mode: 'add', value: -2 }], under: [{ target: 'movement', mode: 'add', value: 1 }] } } as never;
  const inv = (n: number, m: number) => ({ ...base, inventory: [{ itemRef: 'saco', quantity: n }, { itemRef: 'ouro', quantity: m }] });
  it('três faixas', () => {
    expect(weightLoad(inv(0, 2), cols, lim)).toMatchObject({ weight: 2, band: 'under' });
    expect(weightLoad(inv(1, 2), cols, lim)).toMatchObject({ weight: 6, band: 'ideal' });
    expect(weightLoad(inv(2, 4), cols, lim)).toMatchObject({ weight: 12, band: 'over' });
    expect(weightLoad(base, cols, {})).toBeNull();
  });
  it('efeitos da faixa entram nos modificadores', () => {
    const m = modifiersOf(inv(2, 4), cols, lim);
    expect(m.movement).toBeDefined();
  });
  it('limpa a configuração', () => {
    const l = cleanLimits({ weightIdeal: 5, weightMax: 10 } as never);
    expect(l.weightIdeal).toBe(5);
    expect(l.weightMax).toBe(10);
  });
});

describe('limites por personagem (definidos pelo mestre)', () => {
  const cols = [{ key: 'i', label: 'Itens', role: 'items', entries: [{ id: 'saco', name: 'Saco', weight: 4 }] }] as never;
  const lim = { baseMovement: 8, weightIdeal: 5, weightMax: 10 } as never;
  it('o peso do personagem sobrepõe os do sistema', () => {
    expect(movementOf({ ...base }, cols, lim)).toBe(8);
    const c = { ...base, inventory: [{ itemRef: 'saco', quantity: 3 }] }; // peso 12
    expect(weightLoad(c, cols, lim)?.band).toBe('over');
    expect(weightLoad({ ...c, weightMax: 20 }, cols, lim)?.band).toBe('ideal');
    const worn = { ...base, inventory: [{ itemRef: 'placas', quantity: 1, equipped: true }] };
    expect(armorOf(worn, collections)).toBe(20);
    expect(armorOf({ ...base, armorAdjust: 3 }, collections)).toBe(0); // sem peças equipadas
    expect(armorOf({ ...base, inventory: [{ itemRef: 'escudo', quantity: 1, equipped: true }], armorAdjust: -1 }, collections)).toBe(2);
    expect(movementOf({ ...base, movementAdjust: -2 }, cols, lim)).toBe(6);
    expect(movementOf({ ...base, movementAdjust: -50 }, cols, lim)).toBe(1);
  });
});

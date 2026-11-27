import { describe, expect, it } from 'vitest';
import { applyCommand, emptyTable, viewFor, type Deps } from './reducer';
import { checkPatch, describePatch, systemNames } from './sheets';
import type { Actor, Command, TableState } from './types';

let n = 0;
const deps: Deps = { now: () => new Date('2030-01-01T20:00:00Z'), id: (p) => `${p}_${++n}`, roll: () => ({ ok: false, error: 'x' }) };
const gm: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const rita: Actor = { role: 'player', id: 'p_rita', name: 'Rita' };
const joao: Actor = { role: 'player', id: 'p_joao', name: 'João' };

const character = () => ({
  id: 'pc_1',
  name: 'Aria',
  player: 'Rita',
  attributes: [{ ref: 'forca', value: 14 }, { name: 'Sorte', value: 3 }],
  resources: [{ name: 'PV', current: 8, max: 12 }],
  inventory: [{ id: 'inv_1', itemRef: 'espada', quantity: 1, equipped: false }],
  currency: [{ ref: 'ouro', value: 10 }],
});
const run = (state: TableState, actor: Actor, command: Command) => {
  const out = applyCommand(state, actor, command, deps);
  if (!out.ok) throw new Error(out.error);
  return out;
};
const fails = (state: TableState, actor: Actor, command: Command) => {
  const out = applyCommand(state, actor, command, deps);
  expect(out.ok).toBe(false);
  return out.ok ? '' : out.error;
};
const withSheet = () => {
  let state = emptyTable('c1');
  state = run(state, gm, { type: 'sheet.system', collections: [{ key: 'attributes', label: 'Atributos', role: 'attributes', entries: [{ id: 'forca', name: 'Força' }] }] }).state;
  return run(state, gm, { type: 'sheet.assign', characterId: 'pc_1', playerId: 'p_rita', character: character() }).state;
};

describe('fichas: o jogador só muda vida, stamina, mochila e moedas', () => {
  it('o jogador muda um recurso, uma quantidade, um equipado e as moedas', () => {
    let state = withSheet();
    state = run(state, rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['resources', 0, 'current'], value: 5 }, { path: ['inventory', 0, 'quantity'], value: 2 }, { path: ['inventory', 0, 'equipped'], value: true }, { path: ['currency', 0, 'value'], value: 7 }] }).state;
    const c = state.sheets![0]!.character as ReturnType<typeof character>;
    expect(c.resources[0]!.current).toBe(5);
    expect(c.inventory[0]!.quantity).toBe(2);
    expect(c.inventory[0]!.equipped).toBe(true);
    expect(c.currency[0]!.value).toBe(7);
  });
  it('atributos, perícias, estrutura, nome e máximos são só do mestre', () => {
    const state = withSheet();
    const edit = (path: Array<string | number>, value: unknown) => fails(state, rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path, value }] });
    expect(edit(['attributes'], [])).toContain('mestre');
    expect(edit(['name'], 'Outro')).toContain('mestre');
    expect(edit(['attributes', 0, 'value'], 16)).toContain('mestre');
    expect(edit(['skills', 0, 'value'], 2)).toContain('mestre');
    expect(edit(['attributes', 0, 'ref'], 'sorte')).toContain('mestre');
    expect(edit(['resources', 0, 'max'], 99)).toContain('mestre');
    expect(edit(['inventory', 0, 'itemRef'], 'arco')).toContain('mestre');
    expect(edit(['player'], 'João')).toContain('mestre');
  });
  it('recusa valores que não são números, linhas inexistentes e números absurdos', () => {
    const state = withSheet();
    const edit = (path: Array<string | number>, value: unknown) => fails(state, rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path, value }] });
    expect(edit(['currency', 0, 'value'], 'muito')).toContain('número');
    expect(edit(['currency', 0, 'value'], Infinity)).toContain('número');
    expect(edit(['currency', 0, 'value'], -3)).toContain('negativo');
    expect(edit(['currency', 9, 'value'], 1)).toContain('já não existe');
    expect(edit(['inventory', 0, 'equipped'], 'sim')).toContain('inválido');
  });
  it('uma alteração inválida no meio recusa o conjunto todo (nada fica a meio)', () => {
    const state = withSheet();
    fails(state, rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['currency', 0, 'value'], value: 20 }, { path: ['name'], value: 'x' }] });
    expect((state.sheets![0]!.character as any).currency[0].value).toBe(10);
  });
  it('um jogador não mexe na ficha de outro nem o mestre usa sheet.edit', () => {
    const state = withSheet();
    expect(fails(state, joao, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['currency', 0, 'value'], value: 1 }] })).toContain('não é tua');
    expect(fails(state, gm, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['currency', 0, 'value'], value: 1 }] })).toContain('mestre');
  });
  it('só o mestre atribui, retira e publica fichas', () => {
    const state = withSheet();
    for (const command of [
      { type: 'sheet.assign', characterId: 'pc_2', playerId: 'p_rita', character: {} },
      { type: 'sheet.unassign', characterId: 'pc_1' },
      { type: 'sheet.publish', characterId: 'pc_1', character: {} },
      { type: 'sheet.system', collections: [] },
    ] as Command[]) expect(fails(state, rita, command)).toContain('mestre');
  });
});

describe('fichas: notificações ao mestre', () => {
  it('cada alteração gera um aviso só para o mestre, com nome, valor antigo e novo', () => {
    const out = run(withSheet(), rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['resources', 0, 'current'], value: 5 }] });
    expect(out.message!.to).toBe('gm');
    expect(out.message!.kind).toBe('notice');
    expect(out.message!.text).toContain('Rita');
    expect(out.message!.text).toContain('PV (Recursos, atual): 8 → 5');
    expect(out.sheet).toMatchObject({ kind: 'patch', characterId: 'pc_1', playerName: 'Rita', patches: [{ path: ['resources', 0, 'current'], value: 5 }] });
  });
  it('o jogador nunca recebe esse aviso na conversa', () => {
    const out = run(withSheet(), rita, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['currency', 0, 'value'], value: 4 }] });
    expect(viewFor(out.state, rita).kind === 'player' && (viewFor(out.state, rita) as any).chat.some((m: any) => m.kind === 'notice')).toBe(false);
    expect((viewFor(out.state, gm) as any).table.chat.some((m: any) => m.kind === 'notice')).toBe(true);
  });
  it('descreve linhas sem nome no sistema pelo nome livre e muitas alterações num só aviso', () => {
    expect(describePatch(character(), { path: ['attributes', 1, 'value'], value: 5 }, systemNames([]))).toBe('Sorte (Atributos): 3 → 5');
    const many = run(withSheet(), rita, { type: 'sheet.edit', characterId: 'pc_1', patches: Array.from({ length: 6 }, (_, i) => ({ path: ['currency', 0, 'value'], value: i })) });
    expect(many.message!.text).toContain('e mais 2');
  });
});

describe('fichas: só o mestre dá fichas', () => {
  it('o jogador não cria fichas nem muda o estado delas', () => {
    expect(checkPatch(character(), { path: ['attributes'], value: [{ ref: 'forca', value: 3 }] }).ok).toBe(false);
    expect(checkPatch(character(), { path: ['inventory', 0, 'quantity'], value: 3 }).ok).toBe(true);
    expect(checkPatch(character(), { path: ['skills', 0, 'value'], value: 3 }).ok).toBe(false);
  });
});

describe('fichas: privacidade', () => {
  it('cada jogador só recebe a sua ficha; o mestre recebe todas', () => {
    let state = withSheet();
    state = run(state, gm, { type: 'sheet.assign', characterId: 'pc_2', playerId: 'p_joao', character: { id: 'pc_2', name: 'Bruto' } }).state;
    const r = viewFor(state, rita) as any;
    expect(r.sheets.map((s: any) => s.characterId)).toEqual(['pc_1']);
    expect((viewFor(state, joao) as any).sheets.map((s: any) => s.characterId)).toEqual(['pc_2']);
    expect((viewFor(state, gm) as any).table.sheets).toHaveLength(2);
  });
  it('mesas antigas, sem fichas, continuam a funcionar', () => {
    const old = { version: 1, campaignId: 'c', scenes: [], activeSceneId: null, chat: [] } as TableState;
    expect((viewFor(old, rita) as any).sheets).toEqual([]);
  });
  it('publicar do mestre atualiza a ficha do servidor sem avisos', () => {
    const out = run(withSheet(), gm, { type: 'sheet.publish', characterId: 'pc_1', character: { ...character(), name: 'Aria Nova' } });
    expect(out.message).toBeUndefined();
    expect((out.state.sheets![0]!.character as any).name).toBe('Aria Nova');
  });
});


describe('barras dos tokens ligados a fichas', () => {
  const gm: Actor = { id: 'gm', name: 'Mestre', role: 'gm' };
  const state: TableState = {
    scenes: [{ id: 's1', name: 'Cena', width: 1000, height: 1000, grid: { size: 50, show: true }, tokens: [{ id: 't1', name: 'Aria', x: 1, y: 1, size: 1, color: '#fff', hidden: false, owners: [], characterId: 'pc_1' }] }],
    activeSceneId: 's1',
    chat: [],
    sheets: [{ characterId: 'pc_1', playerId: 'p', character: { resources: [{ name: 'Vida', current: 7, max: 20 }, { name: 'Sem máximo', current: 1 }] } }],
  } as unknown as TableState;
  it('o servidor calcula as barras quando a ficha muda e quando o token é ligado', () => {
    const afterStatus = applyCommand(state, gm, { type: 'sheet.publish', characterId: 'pc_1', character: { resources: [{ name: 'Vida', current: 7, max: 20 }] } });
    expect(afterStatus.ok && afterStatus.state.scenes[0]!.tokens[0]!.bars).toEqual([{ label: 'Vida', current: 7, max: 20 }]);
    const player: Actor = { id: 'p', name: 'Rita', role: 'player' };
    const edited = applyCommand(afterStatus.ok ? afterStatus.state : state, player, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['resources', 0, 'current'], value: 3 }] });
    expect(edited.ok && edited.state.scenes[0]!.tokens[0]!.bars?.[0]!.current).toBe(3);
  });
  it('aceita imagem válida e recusa nomes de ficheiro estranhos', () => {
    const ok = applyCommand(state, gm, { type: 'token.update', sceneId: 's1', tokenId: 't1', patch: { image: 'a'.repeat(32) + '.png' } });
    expect(ok.ok && ok.state.scenes[0]!.tokens[0]!.image).toBe('a'.repeat(32) + '.png');
    const bad = applyCommand(state, gm, { type: 'token.update', sceneId: 's1', tokenId: 't1', patch: { image: '../../etc/passwd' } });
    expect(bad.ok && bad.state.scenes[0]!.tokens[0]!.image).toBeUndefined();
  });
});

describe('fichas: o jogador acrescenta e tira itens da mochila', () => {
  const withItems = () => {
    let state = emptyTable('c1');
    state = run(state, gm, { type: 'sheet.system', collections: [{ key: 'i', label: 'Itens', role: 'items', entries: [{ id: 'espada', name: 'Espada' }, { id: 'arco', name: 'Arco' }] }] }).state;
    return run(state, gm, { type: 'sheet.assign', characterId: 'pc_1', playerId: 'p_rita', character: character() }).state;
  };
  const inv = (rows: unknown[]): Command => ({ type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['inventory'], value: rows }] });
  const base = { id: 'inv_1', itemRef: 'espada', quantity: 1, equipped: false };
  it('acrescenta um item do sistema ou livre, tira outro, e o mestre é avisado', () => {
    const out = run(withItems(), rita, inv([base, { id: 'inv_2', itemRef: 'arco', quantity: 1 }, { id: 'inv_3', name: 'Pedra bonita', quantity: 2 }]));
    expect((out.state.sheets![0]!.character as any).inventory).toHaveLength(3);
    expect(out.message!.text).toContain('acrescentou Arco, Pedra bonita');
    const less = run(out.state, rita, inv([]));
    expect(less.message!.text).toContain('tirou');
  });
  it('recusa itens que não existem, peso inventado e mexer num item que já tem', () => {
    const s = withItems();
    expect(fails(s, rita, inv([base, { id: 'x', itemRef: 'dragao', quantity: 1 }]))).toContain('não existe no sistema');
    expect(fails(s, rita, inv([base, { id: 'x', name: 'Pena', weight: 0, quantity: 1 }]))).toContain('peso');
    expect(fails(s, rita, inv([{ ...base, itemRef: 'arco' }]))).toContain('Só o mestre muda');
    expect(fails(s, rita, inv([base, { id: 'inv_1', name: 'Pena' }]))).toContain('repetidos');
  });
});

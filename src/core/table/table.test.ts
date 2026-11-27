import { describe, expect, it } from 'vitest';
import { formatRoll, MAX_DICE_TOTAL, rollDice, secureInt } from './dice';
import { applyCommand, emptyTable, viewFor, type Deps } from './reducer';
import type { Actor, Command, TableState } from './types';

const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};
const ok = (expr: string, rng = sequence(1)) => {
  const outcome = rollDice(expr, rng);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.result;
};

describe('dados', () => {
  it('soma dados e modificadores', () => {
    expect(ok('2d6+3', sequence(4, 5)).total).toBe(12);
    expect(ok('1d20-2', sequence(10)).total).toBe(8);
    expect(ok('d8', sequence(7)).total).toBe(7);
    expect(ok('2D6 + 1d4 - 1', sequence(1, 2, 3)).total).toBe(1 + 2 + 3 - 1);
  });

  it('keep/drop: kh, kl, dh, dl', () => {
    expect(ok('4d6dl1', sequence(6, 2, 5, 3)).total).toBe(6 + 5 + 3); // descarta o mais baixo
    expect(ok('2d20kh1', sequence(7, 15)).total).toBe(15);
    expect(ok('2d20kl1', sequence(7, 15)).total).toBe(7);
    expect(ok('3d6dh1', sequence(6, 2, 5)).total).toBe(2 + 5);
  });

  it('mostra os dados descartados na descrição', () => {
    expect(formatRoll(ok('4d6dl1', sequence(6, 2, 5, 3)))).toBe('4d6dl1 = [6, ~2~, 5, 3] = 14');
    expect(formatRoll(ok('2d6+3', sequence(4, 5)))).toBe('2d6+3 = [4, 5] + 3 = 12');
  });

  it('rejeita expressões inválidas ou abusivas com mensagens claras', () => {
    const bad = ['', 'abc', '2d', 'd', '5', '1d1', `1d${1001}`, '101d6', `${MAX_DICE_TOTAL / 2 + 1}d6+${MAX_DICE_TOTAL / 2 + 1}d6`, '2d6++3', '2d6+', '4d6dl4', '4d6kh0', '1d20; drop table', 'x'.repeat(200)];
    for (const expr of bad) {
      const outcome = rollDice(expr, sequence(1));
      expect(outcome.ok, `"${expr.slice(0, 20)}"`).toBe(false);
      if (!outcome.ok) expect(outcome.error.length).toBeGreaterThan(5);
    }
  });

  it('o gerador seguro devolve sempre valores válidos e cobre todas as faces', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = secureInt(6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

const GM: Actor = { role: 'gm', id: 'gm', name: 'Mestre' };
const RITA: Actor = { role: 'player', id: 'p_rita', name: 'Rita' };
const JOAO: Actor = { role: 'player', id: 'p_joao', name: 'João' };
let n = 0;
const deps: Deps = { now: () => new Date('2030-01-01T00:00:00Z'), id: (p) => `${p}_${++n}`, roll: (e) => rollDice(e, sequence(3)) };
const run = (state: TableState, actor: Actor, command: Command) => {
  const outcome = applyCommand(state, actor, command, deps);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.state;
};
const error = (state: TableState, actor: Actor, command: Command) => {
  const outcome = applyCommand(state, actor, command, deps);
  expect(outcome.ok).toBe(false);
  return outcome.ok ? '' : outcome.error;
};

function scenario(): TableState {
  let s = emptyTable('sess_1');
  s = run(s, GM, { type: 'scene.create', name: 'Taverna' });
  const scene = s.scenes[0]!.id;
  s = run(s, GM, { type: 'token.add', sceneId: scene, token: { name: 'Aria', x: 100, y: 100, owners: [RITA.id] } });
  s = run(s, GM, { type: 'token.add', sceneId: scene, token: { name: 'Bruto', x: 300, y: 300, owners: [JOAO.id] } });
  s = run(s, GM, { type: 'token.add', sceneId: scene, token: { name: 'Emboscada SEGREDO', x: 500, y: 500, hidden: true } });
  return s;
}

describe('mesa — permissões', () => {
  it('o mestre cria a cena, que fica ativa; jogadores não gerem cenas nem tokens', () => {
    const s = scenario();
    expect(s.activeSceneId).toBe(s.scenes[0]!.id);
    const scene = s.scenes[0]!.id;
    for (const command of [
      { type: 'scene.create', name: 'x' },
      { type: 'scene.delete', sceneId: scene },
      { type: 'scene.activate', sceneId: null },
      { type: 'token.add', sceneId: scene, token: { name: 'x' } },
      { type: 'token.update', sceneId: scene, tokenId: s.scenes[0]!.tokens[0]!.id, patch: { hidden: true } },
      { type: 'token.remove', sceneId: scene, tokenId: s.scenes[0]!.tokens[0]!.id },
      { type: 'chat.clear' },
    ] as Command[]) {
      expect(error(s, RITA, command)).toContain('mestre');
    }
  });

  it('um jogador só move os tokens que lhe pertencem, e só se visíveis e na cena ativa', () => {
    const s = scenario();
    const scene = s.scenes[0]!;
    const [aria, bruto, secret] = scene.tokens;
    expect(run(s, RITA, { type: 'token.move', sceneId: scene.id, tokenId: aria!.id, x: 150, y: 160 }).scenes[0]!.tokens[0]).toMatchObject({ x: 150, y: 160 });
    expect(error(s, RITA, { type: 'token.move', sceneId: scene.id, tokenId: bruto!.id, x: 1, y: 1 })).toContain('Não podes');
    // mesmo sendo dono, um token escondido não se move
    const owned = run(s, GM, { type: 'token.update', sceneId: scene.id, tokenId: secret!.id, patch: { owners: [RITA.id] } });
    expect(error(owned, RITA, { type: 'token.move', sceneId: scene.id, tokenId: secret!.id, x: 1, y: 1 })).toContain('Não podes');
    // cena inativa
    const second = run(s, GM, { type: 'scene.create', name: 'Floresta' });
    const switched = run(second, GM, { type: 'scene.activate', sceneId: second.scenes[1]!.id });
    expect(error(switched, RITA, { type: 'token.move', sceneId: scene.id, tokenId: aria!.id, x: 1, y: 1 })).toContain('Não podes');
    // o mestre move qualquer um
    expect(run(s, GM, { type: 'token.move', sceneId: scene.id, tokenId: bruto!.id, x: 10, y: 10 }).scenes[0]!.tokens[1]).toMatchObject({ x: 10, y: 10 });
  });

  it('valida e limita os dados: coordenadas dentro do mapa, cores, tamanhos, nomes, ids inexistentes', () => {
    const s = scenario();
    const scene = s.scenes[0]!;
    const moved = run(s, GM, { type: 'token.move', sceneId: scene.id, tokenId: scene.tokens[0]!.id, x: 99999, y: -50 });
    expect(moved.scenes[0]!.tokens[0]).toMatchObject({ x: scene.width, y: 0 });
    expect(error(s, GM, { type: 'token.move', sceneId: scene.id, tokenId: scene.tokens[0]!.id, x: NaN, y: 1 })).toContain('inválida');
    const styled = run(s, GM, { type: 'token.update', sceneId: scene.id, tokenId: scene.tokens[0]!.id, patch: { color: 'javascript:alert(1)', size: 999 } });
    expect(styled.scenes[0]!.tokens[0]).toMatchObject({ color: '#c0392b', size: 10 });
    expect(error(s, GM, { type: 'token.add', sceneId: scene.id, token: { name: '   ' } })).toContain('nome');
    expect(error(s, GM, { type: 'token.move', sceneId: 'nada', tokenId: 'x', x: 1, y: 1 })).toContain('não existe');
    expect(error(s, GM, { type: 'scene.update', sceneId: scene.id, patch: { image: { asset: '../../etc/passwd', width: 10, height: 10 } } })).toContain('Imagem');
    expect(error(s, GM, { type: 'whatever' } as unknown as Command)).toContain('desconhecido');
  });

  it('imagem de cena: aceita ficheiros de assets e ajusta o tamanho do mapa', () => {
    const s = scenario();
    const withImage = run(s, GM, { type: 'scene.update', sceneId: s.scenes[0]!.id, patch: { image: { asset: 'a1b2c3d4e5f60718.png', width: 1920, height: 1080 } } });
    expect(withImage.scenes[0]).toMatchObject({ width: 1920, height: 1080, image: { asset: 'a1b2c3d4e5f60718.png' } });
    const removed = run(withImage, GM, { type: 'scene.update', sceneId: s.scenes[0]!.id, patch: { image: null } });
    expect(removed.scenes[0]).not.toHaveProperty('image');
  });

  it('apagar a cena ativa passa a ativa para outra; o comando não altera o estado original', () => {
    const s = scenario();
    const before = JSON.stringify(s);
    const two = run(s, GM, { type: 'scene.create', name: 'Outra' });
    const after = run(two, GM, { type: 'scene.delete', sceneId: two.scenes[0]!.id });
    expect(after.activeSceneId).toBe(after.scenes[0]!.id);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('mesa — chat e dados', () => {
  it('as rolagens são feitas no servidor e ficam no registo com o resultado', () => {
    const s = run(scenario(), RITA, { type: 'dice.roll', expr: '2d6+1' });
    const message = s.chat[0]!;
    expect(message).toMatchObject({ kind: 'roll', to: 'all', from: { id: RITA.id, role: 'player' }, text: '2d6+1 = [3, 3] + 1 = 7' });
    expect(message.roll?.total).toBe(7);
  });

  it('expressões inválidas e mensagens vazias dão erro sem alterar o registo', () => {
    const s = scenario();
    expect(error(s, RITA, { type: 'dice.roll', expr: 'banana' })).toContain('Não percebi');
    expect(error(s, RITA, { type: 'chat.say', text: '   ' })).toContain('vazia');
    expect(s.chat).toEqual([]);
  });

  it('o registo guarda só as últimas 500 mensagens', () => {
    let s = scenario();
    for (let i = 0; i < 520; i++) s = run(s, RITA, { type: 'chat.say', text: `m${i}` });
    expect(s.chat).toHaveLength(500);
    expect(s.chat[0]!.text).toBe('m20');
  });
});

describe('mesa — o que o jogador vê (a barreira do segredo)', () => {
  it('o jogador nunca recebe tokens escondidos, nem outras cenas, nem sussurros alheios', () => {
    let s = scenario();
    s = run(s, GM, { type: 'scene.create', name: 'CENA SECRETA DA MASMORRA' });
    s = run(s, JOAO, { type: 'chat.say', text: 'sussurro do João', to: 'gm' });
    s = run(s, GM, { type: 'dice.roll', expr: '1d20', to: 'gm' });
    s = run(s, RITA, { type: 'chat.say', text: 'olá a todos' });
    s = run(s, RITA, { type: 'chat.say', text: 'só para o mestre', to: 'gm' });

    const view = viewFor(s, RITA);
    expect(view.kind).toBe('player');
    const json = JSON.stringify(view);
    expect(json).not.toContain('SEGREDO');
    expect(json).not.toContain('MASMORRA');
    expect(json).not.toContain('sussurro do João');
    expect(json).toContain('olá a todos');
    expect(json).toContain('só para o mestre'); // o seu próprio sussurro
    if (view.kind === 'player') {
      expect(view.scene?.tokens.map((t) => t.name)).toEqual(['Aria', 'Bruto']);
      expect(view.chat.some((m) => m.from.role === 'gm')).toBe(false); // rolagem secreta do mestre
    }
  });

  it('o mestre vê tudo', () => {
    const s = run(scenario(), JOAO, { type: 'chat.say', text: 'psst', to: 'gm' });
    const view = viewFor(s, GM);
    expect(view.kind === 'gm' && view.table.scenes[0]!.tokens).toHaveLength(3);
    expect(JSON.stringify(view)).toContain('psst');
  });

  it('revelar um token faz com que passe a ser enviado', () => {
    const s = scenario();
    const secret = s.scenes[0]!.tokens[2]!;
    const revealed = run(s, GM, { type: 'token.update', sceneId: s.scenes[0]!.id, tokenId: secret.id, patch: { hidden: false } });
    expect(JSON.stringify(viewFor(revealed, RITA))).toContain('SEGREDO');
  });

  it('sem cena ativa o jogador recebe um mapa vazio', () => {
    expect(viewFor(emptyTable('s'), RITA)).toMatchObject({ kind: 'player', scene: null, activeSceneId: null });
  });
});

describe('mesa — efeitos, imagens e barras dos tokens', () => {
  it('só o mestre liga efeitos; valores desconhecidos são ignorados e o disparo sobe o contador', () => {
    let s = scenario();
    const scene = s.scenes[0]!.id;
    expect(error(s, RITA, { type: 'scene.effects', sceneId: scene, effects: ['rain'] })).toMatch(/mestre/i);
    s = run(s, GM, { type: 'scene.effects', sceneId: scene, effects: ['rain', 'meteoros', 'snow'] });
    expect(s.scenes[0]!.effects).toEqual(['rain', 'snow']);
    s = run(s, GM, { type: 'scene.effects', sceneId: scene, effects: [] });
    expect(s.scenes[0]!.effects).toBeUndefined();
    s = run(s, GM, { type: 'scene.burst', sceneId: scene, kind: 'thunder' });
    s = run(s, GM, { type: 'scene.burst', sceneId: scene, kind: 'explosion' });
    // Sem posição, o efeito aparece no centro do mapa, com tamanho médio.
    expect(s.scenes[0]!.burst).toMatchObject({ n: 2, kind: 'explosion', size: 2 });
    expect(s.scenes[0]!.burst!.x).toBe(s.scenes[0]!.width / 2);
    expect(error(s, GM, { type: 'scene.burst', sceneId: scene, kind: 'x' })).toMatch(/desconhecido/);
    const view = viewFor(s, RITA);
    expect(view.kind === 'player' && view.scene?.burst?.n).toBe(2); // os jogadores recebem o efeito
  });

  it('o token aceita imagem válida e rejeita nomes de ficheiro estranhos', () => {
    let s = scenario();
    const scene = s.scenes[0]!.id;
    const id = s.scenes[0]!.tokens[0]!.id;
    s = run(s, GM, { type: 'token.update', sceneId: scene, tokenId: id, patch: { image: 'a1b2c3d4e5f6a7b8.png' } });
    const asset = s.scenes[0]!.tokens[0]!.image;
    expect(asset === undefined || /^[a-z0-9]+\.(png|jpg|webp|gif)$/i.test(asset)).toBe(true);
    s = run(s, GM, { type: 'token.update', sceneId: scene, tokenId: id, patch: { image: '../../etc/passwd' } });
    expect(s.scenes[0]!.tokens[0]!.image === undefined || !s.scenes[0]!.tokens[0]!.image!.includes('..')).toBe(true);
  });

  it('as barras vêm da ficha ligada ao token e acompanham a vida', () => {
    let s = scenario();
    const scene = s.scenes[0]!.id;
    const id = s.scenes[0]!.tokens[0]!.id;
    s = run(s, GM, { type: 'sheet.assign', characterId: 'pc_1', playerId: RITA.id, character: { name: 'Aria', resources: [{ name: 'Vida', current: 18, max: 20 }, { name: 'Foco', current: 3, max: 5 }] } });
    s = run(s, GM, { type: 'token.update', sceneId: scene, tokenId: id, patch: { characterId: 'pc_1' } });
    expect(s.scenes[0]!.tokens[0]!.bars).toEqual([{ label: 'Vida', current: 18, max: 20 }, { label: 'Foco', current: 3, max: 5 }]);
    s = run(s, RITA, { type: 'sheet.edit', characterId: 'pc_1', patches: [{ path: ['resources', 0, 'current'], value: 7 }] });
    expect(s.scenes[0]!.tokens[0]!.bars![0]).toEqual({ label: 'Vida', current: 7, max: 20 });
  });

  it('cada jogador esconde separadores da sua ficha: os outros só recebem o que está visível', () => {
    let s = scenario();
    const OTHER: Actor = { role: 'player', id: 'inv_other', name: 'Bruno' };
    s = run(s, GM, { type: 'sheet.assign', characterId: 'pc_1', playerId: RITA.id, character: { name: 'Aria', level: 3, resources: [{ name: 'Vida', current: 9, max: 20 }], attributes: [{ ref: 'for', value: 2 }], skills: [{ ref: 'ath', value: 1 }], inventory: [{ id: 'i1', itemRef: 'pao', quantity: 2 }], secretNote: 'x' } });
    const seen = () => viewFor(s, OTHER).kind === 'player' ? (viewFor(s, OTHER) as Extract<ReturnType<typeof viewFor>, { kind: 'player' }>).others[0]!.character : {};
    expect(seen()).toMatchObject({ name: 'Aria', attributes: [{ ref: 'for', value: 2 }], resources: [{ name: 'Vida', current: 9, max: 20 }] });
    s = run(s, RITA, { type: 'sheet.visibility', characterId: 'pc_1', hidden: ['resumo', 'pericias', 'mochila', 'ficha'] });
    const hiddenView = seen() as Record<string, unknown>;
    expect(hiddenView.resources).toBeUndefined();
    expect(hiddenView.skills).toBeUndefined();
    expect(hiddenView.inventory ?? []).toEqual([]);
    expect(hiddenView.secretNote).toBeUndefined();
    expect(hiddenView.attributes).toBeDefined();
    expect(JSON.stringify(viewFor(s, OTHER))).not.toContain('secretNote');
    // o dono e o mestre continuam a ver tudo
    expect((viewFor(s, RITA) as any).sheets[0].character.secretNote).toBe('x');
    expect((viewFor(s, GM) as any).table.sheets[0].character.secretNote).toBe('x');
    // só o dono muda a visibilidade
    expect(applyCommand(s, OTHER, { type: 'sheet.visibility', characterId: 'pc_1', hidden: [] }, deps).ok).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { parseChatInput } from '../../core/table/chat';
import type { ChatMessage, Scene } from '../../core/table/types';
import { clampView, fitView, initials, panBy, readableOn, snapToHalfGrid, tokenRadius, zoomAt } from './geometry';
import { activeScene, initialLive, reduceLiveEvent } from './events';

describe('chat — interpretar o que se escreve', () => {
  it('texto normal é conversa; /r e /roll rolam; /gm sussurra ao mestre', () => {
    expect(parseChatInput('olá a todos', 'player')).toEqual({ ok: true, command: { type: 'chat.say', text: 'olá a todos' } });
    expect(parseChatInput('/r 2d6+3', 'player')).toEqual({ ok: true, command: { type: 'dice.roll', expr: '2d6+3' } });
    expect(parseChatInput('/ROLL   1d20 + 5 ', 'player')).toEqual({ ok: true, command: { type: 'dice.roll', expr: '1d20 + 5' } });
    expect(parseChatInput('/gm vou espreitar', 'player')).toEqual({ ok: true, command: { type: 'chat.say', text: 'vou espreitar', to: 'gm' } });
  });
  it('só o mestre faz rolagens secretas e limpa a conversa; comandos desconhecidos e vazios dão erro claro', () => {
    expect(parseChatInput('/gr 1d20', 'gm')).toEqual({ ok: true, command: { type: 'dice.roll', expr: '1d20', to: 'gm' } });
    expect(parseChatInput('/clear', 'gm')).toEqual({ ok: true, command: { type: 'chat.clear' } });
    for (const input of ['/gr 1d20', '/clear']) expect(parseChatInput(input, 'player')).toMatchObject({ ok: false });
    for (const input of ['', '   ', '/r', '/gm', '/inventado x']) expect(parseChatInput(input, 'gm')).toMatchObject({ ok: false });
    const unknown = parseChatInput('/inventado x', 'player');
    expect(unknown.ok === false && unknown.error).toContain('/r 2d6+3');
  });
});

describe('mapa — geometria', () => {
  const scene = { width: 2000, height: 1000 };
  it('enquadra o mapa todo com margem', () => {
    expect(fitView(scene, 0.1)).toEqual({ x: -200, y: -100, w: 2400, h: 1200 });
  });
  it('o zoom mantém fixo o ponto sob o cursor e respeita os limites', () => {
    const view = fitView(scene, 0);
    const zoomed = zoomAt(view, 2, 1000, 500, scene);
    expect(zoomed.w).toBe(1000);
    expect(zoomed.h).toBe(500);
    // o centro (1000, 500) continua no centro da vista
    expect(zoomed.x + zoomed.w / 2).toBeCloseTo(1000);
    expect(zoomed.y + zoomed.h / 2).toBeCloseTo(500);
    const veryIn = zoomAt(view, 1e6, 10, 10, scene);
    expect(veryIn.w).toBeGreaterThanOrEqual(100);
    expect(zoomAt(view, 1e-6, 10, 10, scene).w).toBeLessThanOrEqual(scene.width * 3);
  });
  it('não deixa a vista fugir do mapa', () => {
    const view = fitView(scene, 0);
    const far = panBy(view, 1e6, -1e6, scene);
    expect(far.x).toBeLessThan(scene.width);
    expect(far.x + far.w).toBeGreaterThan(0);
    expect(far.y + far.h).toBeGreaterThan(0);
    expect(clampView({ x: 0, y: 0, w: 10, h: 10 }, scene)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });
  it('alinha à grelha (cantos e centros) e dimensiona os tokens', () => {
    expect(snapToHalfGrid(100, 70)).toBe(105);
    expect(snapToHalfGrid(52, 70)).toBe(35);
    expect(snapToHalfGrid(0, 70)).toBe(0);
    expect(tokenRadius(1, 70)).toBeCloseTo(31.5);
    expect(tokenRadius(0, 70)).toBeCloseTo(tokenRadius(0.25, 70));
    expect(tokenRadius(2, 70)).toBeCloseTo(63);
  });
  it('iniciais e contraste', () => {
    expect(initials('Aria')).toBe('AR');
    expect(initials('Mestre Orvil')).toBe('MO');
    expect(initials('  ')).toBe('?');
    expect(readableOn('#ffffff')).toBe('#111');
    expect(readableOn('#c0392b')).toBe('#fff');
    expect(readableOn('inválido')).toBe('#fff');
  });
});

const scene = (id: string, name: string, tokens: string[] = []): Scene => ({
  id, name, width: 1000, height: 800, grid: { size: 70, show: true },
  tokens: tokens.map((n, i) => ({ id: `t${i}`, name: n, x: 10, y: 10, size: 1, color: '#c0392b', hidden: false, owners: [] })),
});
const msg = (id: string, text: string): ChatMessage => ({ id, at: '2030-01-01T00:00:00Z', kind: 'say', from: { id: 'gm', name: 'Mestre', role: 'gm' }, to: 'all', text });

describe('eventos em tempo real → estado', () => {
  it('hello do mestre traz tudo; hello do jogador traz só a cena ativa', () => {
    const gm = reduceLiveEvent(initialLive, 'hello', {
      you: { id: 'gm', name: 'Mestre', role: 'gm' }, tableOpen: true, campaignName: 'Cinzas', presence: [],
      view: { kind: 'gm', table: { scenes: [scene('a', 'A'), scene('b', 'B')], activeSceneId: 'a', chat: [msg('1', 'olá')] } },
    });
    expect(gm).toMatchObject({ status: 'open', tableOpen: true, campaignName: 'Cinzas', activeSceneId: 'a' });
    expect(gm.scenes.map((s) => s.name)).toEqual(['A', 'B']);
    const player = reduceLiveEvent(initialLive, 'hello', { you: { id: 'p', name: 'Rita', role: 'player' }, tableOpen: true, campaignName: 'Cinzas', presence: [], view: { kind: 'player', activeSceneId: 'a', scene: scene('a', 'A'), chat: [] } });
    expect(player.scenes).toHaveLength(1);
    expect(activeScene(player)?.name).toBe('A');
  });
  it('mesa fechada: hello sem vista esvazia tudo', () => {
    const open = reduceLiveEvent(initialLive, 'hello', { tableOpen: true, view: { kind: 'player', activeSceneId: 'a', scene: scene('a', 'A'), chat: [msg('1', 'x')] } });
    const closed = reduceLiveEvent(open, 'hello', { tableOpen: false, view: null, presence: [] });
    expect(closed).toMatchObject({ tableOpen: false, scenes: [], chat: [], activeSceneId: null });
  });
  it('scene substitui; chat acrescenta sem duplicar e limita; chat-cleared esvazia; presence atualiza', () => {
    let s = reduceLiveEvent(initialLive, 'scene', { scene: scene('a', 'A', ['Aria']), activeSceneId: 'a' });
    expect(activeScene(s)?.tokens[0]?.name).toBe('Aria');
    s = reduceLiveEvent(s, 'scene', { scenes: [scene('a', 'A'), scene('b', 'B')], activeSceneId: 'b' });
    expect(activeScene(s)?.name).toBe('B');
    s = reduceLiveEvent(s, 'chat', { message: msg('1', 'um') });
    s = reduceLiveEvent(s, 'chat', { message: msg('1', 'um') });
    expect(s.chat).toHaveLength(1);
    for (let i = 2; i < 600; i++) s = reduceLiveEvent(s, 'chat', { message: msg(String(i), `m${i}`) });
    expect(s.chat).toHaveLength(500);
    expect(reduceLiveEvent(s, 'chat-cleared', {}).chat).toEqual([]);
    expect(reduceLiveEvent(s, 'presence', { presence: [{ id: 'p', name: 'Rita', online: true }] }).presence).toEqual([{ id: 'p', name: 'Rita', online: true }]);
  });
  it('"closed" avisa o motivo; eventos desconhecidos ou mal formados nunca rebentam', () => {
    expect(reduceLiveEvent(initialLive, 'closed', { reason: 'O mestre fechou o acesso dos jogadores.' })).toMatchObject({ status: 'closed', error: 'O mestre fechou o acesso dos jogadores.' });
    for (const [event, payload] of [['hello', null], ['scene', undefined], ['chat', {}], ['presence', 'x'], ['nada', 1], ['hello', { view: { kind: 'gm' } }]] as const) {
      expect(() => reduceLiveEvent(initialLive, event, payload)).not.toThrow();
    }
  });
});

describe('religar à mesa', () => {
  it('a espera entre tentativas cresce e nunca passa de 10 s', async () => {
    const { retryDelay } = await import('./store');
    expect([0, 1, 2, 3, 4, 5, 6, 50].map(retryDelay)).toEqual([1000, 2000, 3000, 5000, 8000, 10000, 10000, 10000]);
  });
});

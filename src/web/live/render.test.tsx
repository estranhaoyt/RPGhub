import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessage, Scene } from '../../core/table/types';
import { createCampaign } from '../../core/doc/factories';
import type { JsonObject } from '../../core/lib/path';
import { isPlayerPath } from '../App';
import { useApp } from '../state/app';
import { Shell as EditorScreen } from '../shell/Shell';
import { useUi } from '../shell/ui';
import { GmDock, type DockProps } from '../table/GmDock';
import { TableStage } from '../table/TableStage';
import { DiceTray, trayExpression } from '../table/DiceTray';
import { rulerSquares } from './MapView';
import { ChatDock } from '../table/ChatDock';
import { serialize } from '../../core/format/serialize';
import { MapView } from './MapView';
import { PlayerApp, Table } from './PlayerApp';
import { inviteLinks, useGmLive, useLive } from './store';

// No SSR o React lê o snapshot "inicial" do Zustand (no browser lê o atual): escrevemos nos dois.
const pristineLive = { ...useLive.getInitialState() };
const pristineGm = { ...useGmLive.getInitialState() };
const pristineApp = { ...useApp.getInitialState() };
function setStore<T extends { getInitialState(): object; setState(p: any): void }>(store: T, partial: object) {
  Object.assign(store.getInitialState(), partial);
  store.setState(partial);
}
beforeEach(() => {
  for (const [store, pristine] of [[useLive, pristineLive], [useGmLive, pristineGm], [useApp, pristineApp]] as const) {
    Object.assign(store.getInitialState(), pristine);
    (store as { setState(p: object, replace: boolean): void }).setState(pristine, true);
  }
});

const scene = (over: Partial<Scene> = {}): Scene => ({
  id: 'scn_1', name: 'Taverna', width: 1400, height: 1000, grid: { size: 70, show: true },
  tokens: [
    { id: 't1', name: 'Aria', x: 100, y: 100, size: 1, color: '#2e86c1', hidden: false, owners: ['p_rita'] },
    { id: 't2', name: 'Bruto', x: 300, y: 300, size: 1, color: '#c0392b', hidden: false, owners: ['p_joao'] },
    { id: 't3', name: 'EMBOSCADA', x: 500, y: 500, size: 1, color: '#555555', hidden: true, owners: [] },
  ],
  ...over,
});
const noop = () => undefined;
/** O SSR separa nós de texto adjacentes com comentários; o browser junta-os. Comparamos o texto já junto. */
const render = (node: React.ReactElement) => renderToString(node).replace(/<!-- -->/g, '');

describe('inviteLinks', () => {
  it('põe o endereço público primeiro, depois cada endereço da rede local; o token vai codificado', () => {
    expect(inviteLinks('a/b+c', { port: 5177, lan: ['192.168.1.20', '10.0.0.4'], publicUrl: 'https://tunel.exemplo.com' })).toEqual([
      { label: 'Pela internet', url: 'https://tunel.exemplo.com/join/a%2Fb%2Bc' },
      { label: 'Mesma rede (192.168.1.20)', url: 'http://192.168.1.20:5177/join/a%2Fb%2Bc' },
      { label: 'Mesma rede (10.0.0.4)', url: 'http://10.0.0.4:5177/join/a%2Fb%2Bc' },
    ]);
    expect(inviteLinks('x', { port: 5177, lan: [], publicUrl: null })).toEqual([]);
  });
  it('/join/ e /play são a mesa dos jogadores; o resto é a área do mestre', () => {
    expect(isPlayerPath('/join/abc')).toBe(true);
    expect(isPlayerPath('/play')).toBe(true);
    expect(isPlayerPath('/')).toBe(false);
    expect(isPlayerPath('/playground')).toBe(false);
  });
});

describe('MapView', () => {
  const render = (props: Partial<Parameters<typeof MapView>[0]> = {}) =>
    renderToString(<MapView scene={scene()} canMove={(t) => t.owners.includes('p_rita')} onMove={noop} {...props} />);

  it('jogador: não desenha tokens escondidos; só os seus são marcados como movíveis', () => {
    const html = render();
    expect(html).toContain('Aria, podes mover');
    expect(html).not.toContain('Bruto, podes mover');
    expect(html).toContain('aria-label="Bruto"');
    // (o servidor nem sequer envia os escondidos; mesmo que chegasse um, a vista dos jogadores não o desenha)
    expect(html).not.toContain('EMBOSCADA');
  });
  it('mestre: vê os escondidos, assinalados', () => {
    const html = render({ showHidden: true, canMove: () => true });
    expect(html).toContain('EMBOSCADA (escondido aos jogadores)');
    expect(html).toContain('hidden-token');
  });
  it('mostra a imagem do mapa a partir de /maps/, a grelha quando ligada, e é navegável por teclado', () => {
    const withImage = render({ scene: scene({ image: { asset: 'a1b2c3d4e5f60718a1b2c3d4e5f60718.png', width: 1400, height: 1000 } }) });
    expect(withImage).toContain('href="/maps/a1b2c3d4e5f60718a1b2c3d4e5f60718.png"');
    expect(withImage).toContain('<pattern');
    expect(render({ scene: scene({ grid: { size: 70, show: false } }) })).not.toContain('<pattern');
    expect(withImage).toContain('tabindex="0"');
    expect(withImage).toContain('role="application"');
  });
  it('sem cena mostra um aviso em vez de um mapa vazio; tem controlos de zoom acessíveis', () => {
    expect(render({ scene: null })).toContain('Ainda não há nenhum mapa ativo');
    const html = render();
    for (const label of ['Aproximar', 'Afastar', 'Ver o mapa todo']) expect(html).toContain(`aria-label="${label}"`);
  });
});

describe('ChatDock', () => {
  const messages: ChatMessage[] = [
    { id: '1', at: '2030-01-01T20:15:00Z', kind: 'say', from: { id: 'p_rita', name: 'Rita', role: 'player' }, to: 'all', text: 'Vou abrir a porta' },
    { id: '2', at: '2030-01-01T20:16:00Z', kind: 'roll', from: { id: 'p_rita', name: 'Rita', role: 'player' }, to: 'all', text: '1d20+5 = [14] + 5 = 19', roll: { expr: '1d20+5', terms: [], total: 19 } },
    { id: '3', at: '2030-01-01T20:17:00Z', kind: 'say', from: { id: 'p_joao', name: 'João', role: 'player' }, to: 'gm', text: 'psst, mestre' },
  ];
  it('mostra conversa, resultado dos dados em destaque e identifica os sussurros', () => {
    setStore(useLive, { chat: messages });
    const html = renderToString(<ChatDock role="gm" />);
    expect(html).toContain('Vou abrir a porta');
    expect(html).toContain('aria-label="Resultado 19"');
    expect(html).toContain('1d20+5 = [14] + 5 = 19');
    expect(html).toContain('só o mestre');
    expect(html).toContain('/gr 1d20'); // só o mestre vê a dica da rolagem secreta
  });
  it('o jogador vê a dica /gm e não a de rolagem secreta; sem mensagens mostra um aviso', () => {
    const html = renderToString(<ChatDock role="player" />);
    expect(html).toContain('/gm só para o mestre');
    expect(html).not.toContain('/gr');
    expect(html).toContain('Ainda não há mensagens');
  });
});

describe('dados e régua', () => {
  it('a barra de dados monta a expressão com quantidade e bónus', () => {
    expect(trayExpression(1, 20, 0)).toBe('1d20');
    expect(trayExpression(2, 6, 3)).toBe('2d6+3');
    expect(trayExpression(3, 8, -2)).toBe('3d8-2');
  });
  it('mostra os sete dados com atalhos e o botão de rolagem privada/secreta', () => {
    expect(render(<DiceTray role="player" />)).toContain('Dados livres'); // recolhido por omissão
    setStore(useUi, { diceOpen: true });
    const html = render(<DiceTray role="player" />);
    for (const d of ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']) expect(html).toContain(`>${d}</span>`);
    expect(html).toContain('Privado');
    expect(render(<DiceTray role="gm" />)).toContain('Secreto');
    setStore(useUi, { diceOpen: false });
  });
  it('a régua mede em casas, ao meio-passo', () => {
    expect(rulerSquares({ a: { x: 0, y: 0 }, b: { x: 140, y: 0 } }, 70)).toBe(2);
    expect(rulerSquares({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, 70)).toBe(1.5);
  });
});

describe('mesa dos jogadores', () => {
  const connected = (over: object = {}) =>
    setStore(useLive, {
      status: 'open', you: { id: 'p_rita', name: 'Rita', role: 'player' }, tableOpen: true, campaignName: 'Cinzas de Ébano',
      scenes: [scene({ tokens: scene().tokens.filter((t) => !t.hidden) })], activeSceneId: 'scn_1',
      presence: [{ id: 'p_rita', name: 'Rita', online: true }, { id: 'p_joao', name: 'João', online: false }], chat: [], ...over,
    });

  it('mostra a campanha, quem és, a presença e o mapa com os teus tokens movíveis', () => {
    connected();
    const html = render(<Table playerName="Rita" />);
    expect(html).toContain('Cinzas de Ébano');
    expect(html).toContain('Entraste como Rita');
    expect(html).toContain('Ligado');
    expect(html).toContain('João');
    expect(html).toContain('(desligado)');
    expect(html).toContain('Aria, podes mover');
    expect(html).not.toContain('Bruto, podes mover');
    expect(html).not.toContain('EMBOSCADA');
  });
  it('mesa por abrir: mostra que está à espera do mestre, sem mapa', () => {
    connected({ tableOpen: false, scenes: [], activeSceneId: null });
    const html = render(<Table playerName="Rita" />);
    expect(html).toContain('A aguardar o mestre');
    expect(html).not.toContain('role="application"');
  });
  it('se o mestre fechar o acesso ou a ligação falhar, avisa com o motivo', () => {
    connected({ status: 'closed', error: 'O mestre fechou o acesso dos jogadores.' });
    const html = render(<Table playerName="Rita" />);
    expect(html).toContain('O mestre fechou o acesso dos jogadores.');
    expect(html).toContain('Mesa fechada');
  });
  it('a entrada começa a "entrar" (o convite só é trocado no browser, depois de montar)', () => {
    expect(renderToString(<PlayerApp initialPath="/join/abc" />)).toContain('A entrar na mesa');
  });
});

describe('mesa e painéis do mestre', () => {
  const doc = createCampaign({ name: 'Noite' }) as JsonObject;
  const info = (over: object = {}) => ({
    open: true, campaignId: doc.id, campaignName: 'Noite', sharing: true, saveError: null,
    presence: [{ id: 'p_rita', name: 'Rita', online: true }],
    invites: [{ id: 'p_rita', name: 'Rita', token: 'TOKEN123', code: 'K7M2QX', createdAt: '2030-01-01T00:00:00Z' }],
    network: { port: 5177, lan: ['192.168.1.20'], publicUrl: null },
    ...over,
  });
  const props = (over: Partial<DockProps> = {}): DockProps => ({
    campaignId: String(doc.id), campaignName: 'Noite', doc, scene: scene(), onSelectScene: noop, onCreateScene: noop, selectedToken: null, onSelectToken: noop, ...over,
  });
  const panel = (name: 'scenes' | 'tokens' | 'players' | 'reference', over: Partial<DockProps> = {}) => {
    setStore(useUi, { panel: name });
    return render(<GmDock {...props(over)} />);
  };
  const open = () => {
    setStore(useApp, { current: { kind: 'campaign', filename: 'noite.campaign.json', etag: 'e', doc, savedText: serialize(doc), parseError: null, readOnly: false }, navId: 'live', mode: 'form' });
    setStore(useLive, { scenes: [scene()], activeSceneId: 'scn_1', status: 'open' });
  };
  beforeEach(() => setStore(useUi, { panel: null, previewAsPlayer: false, tool: 'select' }));

  it('jogadores: mostra convites com links, rede e o interruptor «Aceitar jogadores»', () => {
    setStore(useGmLive, { info: info() });
    const html = panel('players');
    expect(html).toContain('Só o mestre');
    expect(html).toContain('A mesa desta campanha está aberta');
    expect(html).toContain('Rita');
    expect(html).toContain('ligado');
    expect(html).toContain('K7M2QX');
    expect(html).toContain('192.168.1.20:5177');
    expect(html).toContain('Sem personagem');
    expect(html).toContain('Jogar pela internet');
    expect(html).toContain('Fechar a mesa');
    expect(html).toContain('checked=""');
  });
  it('cenas: mostra a imagem, a cena que os jogadores veem e a grelha', () => {
    setStore(useGmLive, { info: info() });
    setStore(useLive, { scenes: [scene()], activeSceneId: 'scn_1' });
    const html = panel('scenes');
    expect(html).toContain('Escolher imagem do mapa');
    expect(html).toContain('a mostrar');
    expect(html).toContain('Mostrar grelha');
  });
  it('tokens: lista também os escondidos e deixa revelá-los', () => {
    setStore(useGmLive, { info: info() });
    const html = panel('tokens', { selectedToken: 't3' });
    expect(html).toContain('EMBOSCADA');
    expect(html).toContain('EMBOSCADA: Só o mestre vê');
    expect(html).toContain('Quem o pode mover');
    expect(html).toContain('Nevoeiro de guerra');
  });
  it('mesa fechada ou de outra campanha: oferece abrir; a de outra avisa que fecha a outra', () => {
    setStore(useGmLive, { info: info({ open: false, campaignId: null, sharing: false }) });
    expect(panel('players')).toContain('Abrir a mesa desta campanha');
    setStore(useGmLive, { info: info({ campaignId: 'camp_outra', campaignName: 'Outra Campanha' }) });
    const html = panel('players');
    expect(html).toContain('Outra Campanha');
    expect(html).toContain('fecha a outra');
    setStore(useGmLive, { info: info({ invites: [], presence: [] }) });
    expect(panel('players')).toContain('Cria um convite por jogador');
    setStore(useGmLive, { info: null });
    expect(panel('players')).toContain('A carregar');
  });
  it('consulta rápida: explica o que faz e avisa quando não há sistema', () => {
    const html = panel('reference');
    expect(html).toContain('Pesquisar no sistema e na campanha');
    expect(html).toContain('sem sair da mesa');
    expect(html).toContain('não tem sistema');
  });
  it('a mesa do mestre: trilho violeta, cenas, mapa com os escondidos e conversa; fechada, oferece abrir', () => {
    open();
    setStore(useGmLive, { info: info() });
    const html = render(<TableStage role="gm" />);
    expect(html).toContain('Ferramentas do mestre');
    expect(html).toContain('EMBOSCADA (escondido aos jogadores)');
    expect(html).toContain('Conversa e dados');
    expect(html).toContain('aria-label="Cenas"');
    setStore(useGmLive, { info: info({ open: false, campaignId: null }) });
    expect(render(<TableStage role="gm" />)).toContain('Abrir a mesa');
  });
  it('«ver como jogador» esconde o trilho do mestre e os tokens escondidos', () => {
    open();
    setStore(useGmLive, { info: info() });
    setStore(useUi, { previewAsPlayer: true });
    const html = render(<TableStage role="gm" />);
    expect(html).not.toContain('Ferramentas do mestre');
    expect(html).not.toContain('EMBOSCADA');
    expect(html).toContain('voltar ao mestre');
  });
  it('o casco da campanha abre na mesa e tem os menus «Mundo» e «Segredos»', () => {
    open();
    setStore(useGmLive, { info: info() });
    const html = render(<EditorScreen />);
    expect(html).toContain('Aceitar jogadores');
    expect(html).toContain('Segredos');
    expect(html).toContain('Mundo');
  });
});

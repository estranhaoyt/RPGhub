import { useEffect, useRef, useState } from 'react';
import { isObject } from '../../core/lib/path';
import { playerOwnsToken } from '../../core/table/ownership';
import type { Scene, Token } from '../../core/table/types';
import { gmApi } from '../api/client';
import { activeScene } from '../live/events';
import { MapView } from '../live/MapView';
import { useGmLive, useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';
import { useApp } from '../state/app';
import { CharacterPanel } from './CharacterPanel';
import { ChatDock } from './ChatDock';
import { DiceTray } from './DiceTray';
import { GmDock } from './GmDock';
import { Roster } from './Roster';
import { SheetSync } from './SheetSync';
import { ChanceSync } from './ChancePanel';
import { RollBanner } from './RollBanner';
import { RoundBar } from './Rounds';
import { DocsLayer, DocsPanel } from './Docs';
import { SceneBar } from './SceneBar';
import { TokenMenu } from './TokenMenu';

/** Teclas da mesa (fora de campos de texto): M régua, V selecionar, B movimento livre (mestre), Enter conversa, Esc fecha. */
function useTableKeys(role: 'gm' | 'player') {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
      const ui = useUi.getState();
      if (!ui.tableVisible) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && role === 'gm') {
        event.preventDefault();
        ui.setPanel('reference');
        setTimeout(() => document.getElementById('reference-search')?.focus(), 0);
        return;
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'enter') {
        event.preventDefault();
        ui.focusChat();
      } else if (key === 'm') ui.setTool(ui.tool === 'ruler' ? 'select' : 'ruler');
      else if (key === 'v') ui.setTool('select');
      else if (key === 'f' && role === 'gm') ui.setTool(ui.tool === 'fog' ? 'select' : 'fog');
      else if (key === 'b') {
        // B liga/desliga o movimento por seta; Shift+B (só o mestre) o de arrastar. Com nenhum ligado, nada se move.
        if (event.shiftKey) { if (role === 'gm') ui.setMoveMode(ui.moveMode === 'free' ? 'none' : 'free'); }
        else ui.setMoveMode(ui.moveMode === 'arrow' ? 'none' : 'arrow');
      }
      else if (key === 'escape') {
        ui.setTool('select');
        if (role === 'gm') ui.setPanel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [role]);
}

/**
 * A mesa: o mapa ocupa o ecrã todo e tudo o resto flutua por cima, como no Tabletop Simulator.
 * Camada partilhada (igual para jogadores e mestre): mapa, conversa, dados, jogadores.
 * Camada do mestre (a violeta): cenas, tokens escondidos, convites, consulta. Desaparece em «ver como jogador».
 */
export function TableStage({ role }: { role: 'gm' | 'player' }) {
  const live = useLive();
  const you = live.you;
  // O jogador move (e abre a ficha de) os tokens que são dele: marcados como dono OU do personagem cuja ficha lhe foi atribuída.
  const owns = (token: Token) => !!you && playerOwnsToken(token, you.id, live.sheets);
  const tool = useUi((s) => s.tool);
  const placingRaw = useUi((s) => s.placingFx);
  const setTool = useUi((s) => s.setTool);
  const moveMode = useUi((s) => s.moveMode);
  const setMoveMode = useUi((s) => s.setMoveMode);
  const preview = useUi((s) => s.previewAsPlayer);
  const panel = useUi((s) => s.panel);
  const setPreview = useUi((s) => s.setPreview);
  const setPanel = useUi((s) => s.setPanel);
  useTableKeys(role);

  const gm = role === 'gm' && !preview;
  const doc = useApp((s) => s.current?.doc ?? null);
  const info = useGmLive((s) => s.info);
  const busy = useGmLive((s) => s.busy);
  const run = useGmLive((s) => s.run);
  const [sceneId, setSceneId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ token: Token; x: number; y: number } | null>(null);
  const awaitingNewScene = useRef(false);
  const previousScenes = useRef(0);
  const autoOpened = useRef(false);

  const campaignId = doc && typeof doc.id === 'string' ? doc.id : '';
  const meta = doc && isObject(doc.meta) ? doc.meta : {};
  const campaignName = typeof meta.name === 'string' ? meta.name : '';

  useEffect(() => {
    if (role !== 'gm') return;
    void useGmLive.getState().refresh();
    useLive.getState().connect('gm');
    return () => useLive.getState().disconnect();
  }, [role]);

  // Abrir a campanha leva direto à mesa: se não houver nenhuma mesa aberta, abre a desta.
  useEffect(() => {
    if (role !== 'gm' || !info || autoOpened.current || !campaignId) return;
    autoOpened.current = true;
    if (!info.open) void run(() => gmApi.open(campaignId, campaignName));
  }, [role, info, campaignId, campaignName, run]);

  useEffect(() => {
    if (awaitingNewScene.current && live.scenes.length > previousScenes.current) setSceneId(live.scenes[live.scenes.length - 1]!.id);
    if (live.scenes.length > previousScenes.current) awaitingNewScene.current = false;
    previousScenes.current = live.scenes.length;
  }, [live.scenes]);

  const thisTable = role === 'player' ? live.tableOpen : !!info?.open && info.campaignId === campaignId;
  const scene: Scene | null = role === 'player' || preview ? activeScene(live) : (live.scenes.find((s) => s.id === sceneId) ?? activeScene(live) ?? live.scenes[0] ?? null);
  const createScene = (name: string) => {
    awaitingNewScene.current = true;
    void live.send({ type: 'scene.create', name });
  };
  const connected = live.status === 'open';
  const setFocus = useUi((s) => s.setFocusCharacter);
  const focusCharacter = useUi((s) => s.focusCharacter);
  // Clicar num token com ficha abre a ficha dele (o mestre vê qualquer uma; o jogador só a dos seus tokens).
  const openSheetFor = (id: string | null) => {
    const token = id && scene ? scene.tokens.find((t) => t.id === id) : undefined;
    if (!token?.characterId) return;
    if (!gm && !(role === 'player' && owns(token))) return;
    setFocus(token.characterId);
    setPanel(gm ? 'sheet' : 'character');
  };

  return (
    <div className={`stage ${role}${gm ? ' gm-on' : ''}${gm && panel ? ' panel-open' : ''}${preview ? ' previewing' : ''}`}>
      {role === 'gm' && <SheetSync />}
      {role === 'gm' && <ChanceSync campaignId={campaignId} />}
      <div className="stage-map">
        {thisTable && !scene && role === 'gm' ? (
          <div className="stage-empty" role="status">
            <h2>Mesa vazia</h2>
            <p className="muted">Cria a primeira cena e depois escolhe a imagem do mapa no painel «Cenas e mapas».</p>
            <button type="button" className="btn primary big" onClick={() => createScene('Cena 1')}>
              <Icon name="plus" size={18} /> Criar a primeira cena
            </button>
          </div>
        ) : thisTable ? (
          <MapView
            scene={scene}
            canMove={(token) => (gm ? true : owns(token))}
            showHidden={gm}
            tool={tool}
            {...(gm ? { onFog: (cells: string[], reveal: boolean) => scene && void live.send({ type: 'fog.paint', sceneId: scene.id, cells, reveal }) } : {})}
            moveMode={moveMode}
            turnTokenId={live.round.order.find((e) => e.id === live.round.currentId)?.tokenId ?? null}
            placing={gm && placingRaw?.kind ? placingRaw : null}
            {...(gm && placingRaw?.kind ? { onPlace: (x: number, y: number) => scene && void live.send({ type: 'scene.burst', sceneId: scene.id, kind: placingRaw.kind, x, y, size: placingRaw.size }) } : {})}
            selectedId={selected}
            onSelect={setSelected}
            onOpen={(id) => {
              setSelected(id);
              openSheetFor(id);
            }}
            {...(gm ? { onContext: (token: Token, x: number, y: number) => setMenu({ token, x, y }) } : {})}
            onMove={(tokenId, x, y) => scene && void live.send({ type: 'token.move', sceneId: scene.id, tokenId, x, y })}
            emptyText={role === 'gm' ? 'Ainda não há cenas. Cria uma no separador «+» lá em cima.' : 'O mestre ainda não mostrou nenhum mapa.'}
          />
        ) : (
          <div className="stage-empty" role="status">
            {role === 'gm' ? (
              <>
                <h2>{info?.open ? 'Está aberta a mesa de outra campanha' : 'A mesa está fechada'}</h2>
                <p className="muted">{info?.open ? `«${info.campaignName}» ocupa a mesa. Abrir esta fecha a outra (o estado fica guardado).` : 'Abre a mesa desta campanha para montar cenas e convidar jogadores.'}</p>
                <button type="button" className="btn primary big" disabled={busy || !campaignId || !info} onClick={() => void run(() => gmApi.open(campaignId, campaignName), 'Mesa aberta.')}>
                  <Icon name="play" size={18} /> Abrir a mesa
                </button>
              </>
            ) : (
              <>
                <h2>A aguardar o mestre…</h2>
                <p className="muted">A mesa abre assim que o mestre a abrir.</p>
              </>
            )}
          </div>
        )}
      </div>

      {thisTable && (
        <>
          <div className="hud hud-top-left">
            {gm ? (
              <SceneBar scenes={live.scenes} shownId={scene?.id ?? null} activeId={live.activeSceneId} onPick={setSceneId} onCreate={createScene} />
            ) : (
              scene && (
                <div className="scene-title" aria-label={`Cena ativa: ${scene.name}`}>
                  <span className="scene-title-mark" aria-hidden="true"><Icon name="map" size={17} /></span>
                  <span className="scene-title-copy">
                    <small>CENA ATIVA</small>
                    <strong>{scene.name}</strong>
                  </span>
                </div>
              )
            )}
          </div>
          <div className="hud hud-top-right">
            <Roster />
          </div>
          <div className="hud hud-bottom-left">
            <ChatDock role={role === 'gm' ? 'gm' : 'player'} />
          </div>
          <div className="hud hud-bottom-center">
            <DiceTray role={role} />
          </div>
          <div className="hud hud-bottom-right">
            <div className="tool-group" role="group" aria-label="Ferramentas do mapa">
              {role === 'player' && (
                <button type="button" className={`tool-btn${panel === 'character' ? ' on' : ''}`} aria-pressed={panel === 'character'} title="O meu personagem: vida, testes, mochila e armas" onClick={() => setPanel(panel === 'character' ? null : 'character')}>
                  <Icon name="user" />
                </button>
              )}
              {role === 'player' && live.docs.length > 0 && (
                <button type="button" className={`tool-btn${panel === 'docs' ? ' on' : ''}`} aria-pressed={panel === 'docs'} title="Os meus documentos" aria-label="Documentos" onClick={() => setPanel(panel === 'docs' ? null : 'docs')}>
                  <Icon name="book" />
                </button>
              )}
              <button type="button" className={`tool-btn${moveMode === 'arrow' ? ' on' : ''}`} aria-pressed={moveMode === 'arrow'} title={moveMode === 'arrow' ? 'Movimento por seta ligado (B): puxa do token até ao destino. Clica para desligar.' : 'Movimento por seta (B): liga para poderes mover tokens.'} aria-label="Movimento por seta" onClick={() => setMoveMode(moveMode === 'arrow' ? 'none' : 'arrow')}>
                <Icon name="move" />
              </button>
              {gm && (
                <button type="button" className={`tool-btn${moveMode === 'free' ? ' on' : ''}`} aria-pressed={moveMode === 'free'} title={moveMode === 'free' ? 'Arrastar tokens ligado (Shift+B). Clica para desligar.' : 'Arrastar tokens (Shift+B): só para o mestre.'} aria-label="Arrastar tokens" onClick={() => setMoveMode(moveMode === 'free' ? 'none' : 'free')}>
                  <Icon name="hand" />
                </button>
              )}
              {gm && scene?.fog?.on && (
                <button type="button" className={`tool-btn${tool === 'fog' ? ' on' : ''}`} aria-pressed={tool === 'fog'} title="Pincel de nevoeiro (F): arrasta para descobrir, Shift+arrastar para cobrir" aria-label="Pincel de nevoeiro" onClick={() => setTool(tool === 'fog' ? 'select' : 'fog')}>
                  <Icon name="eyeHalf" />
                </button>
              )}
              <button type="button" className={`tool-btn${tool === 'ruler' ? ' on' : ''}`} aria-pressed={tool === 'ruler'} title="Régua (M): mede distâncias em casas; só tu a vês" onClick={() => setTool(tool === 'ruler' ? 'select' : 'ruler')}>
                <Icon name="ruler" />
              </button>
            </div>
          </div>
          {role === 'player' && panel === 'character' && (
            <aside className="char-dock panel-surface" aria-label="O meu personagem">
              <button type="button" className="icon-btn char-close" aria-label="Fechar" onClick={() => setPanel(null)}>
                <Icon name="x" size={14} />
              </button>
              <CharacterPanel characterId={focusCharacter} />
            </aside>
          )}
          <RoundBar gm={gm} scene={scene} />
          <DocsLayer gm={gm} />
          {role === 'player' && panel === 'docs' && (
            <aside className="char-dock panel-surface" aria-label="Documentos">
              <button type="button" className="icon-btn char-close" aria-label="Fechar" onClick={() => setPanel(null)}><Icon name="x" size={14} /></button>
              <h3>Documentos</h3>
              <DocsPanel gm={false} />
            </aside>
          )}
          <RollBanner />
        </>
      )}

      {role === 'gm' && !preview && doc && thisTable && (
        <GmDock campaignId={campaignId} campaignName={campaignName} doc={doc} scene={scene} onSelectScene={setSceneId} onCreateScene={createScene} selectedToken={selected} onSelectToken={setSelected} />
      )}
      {menu && scene && <TokenMenu token={menu.token} scene={scene} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}

      {role === 'gm' && preview && (
        <button type="button" className="preview-exit" onClick={() => setPreview(false)}>
          <Icon name="eye" size={16} /> A ver como jogador — voltar ao mestre
        </button>
      )}
      {role === 'gm' && !connected && live.status !== 'idle' && (
        <div className="conn-banner warn" role="status">
          {live.status === 'connecting' ? 'A ligar à mesa…' : live.error ?? 'Sem ligação à mesa.'}
        </div>
      )}
      {role === 'gm' && info?.saveError && (
        <div className="conn-banner warn" role="alert" style={{ top: 56 }}>
          {info.saveError}
        </div>
      )}
      {role === 'player' && live.status === 'error' && (
        <div className="conn-banner warn" role="alert">
          {live.error}
        </div>
      )}
      {role === 'player' && live.status === 'connecting' && live.campaignName && (
        <div className="conn-banner warn" role="status">
          A reconectar à mesa… volta sozinho assim que o mestre estiver de volta.
        </div>
      )}
      {role === 'player' && live.status === 'closed' && (
        <div className="conn-banner warn" role="status">
          {live.error ?? 'O mestre fechou a mesa.'} Ficas à espera: voltas sozinho quando ela reabrir.
        </div>
      )}
      {tool === 'fog' && <div className="tool-hint">Nevoeiro: arrasta para descobrir · Shift+arrastar para cobrir · Esc ou F para sair</div>}
      {tool === 'ruler' && <div className="tool-hint">Régua: arrasta no mapa para medir · Esc ou M para sair</div>}
    </div>
  );
}

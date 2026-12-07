import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addCharacterToCampaign, parseCharacterFile } from '../../core/characterfile';
import { findSystem } from '../state/packages';
import { itemsOf, navFor } from '../../core/sections/registry';
import { audienceOf } from '../../core/sections/audience';
import { searchDocument, type SearchHit } from '../../core/doc/search';
import { isObject, type JsonObject } from '../../core/lib/path';
import type { FileKind } from '../../core/model/common';
import { GM_OWNER } from '../../core/table/types';
import type { Scene, Token } from '../../core/table/types';
import { gmApi, type InviteInfo } from '../api/client';
import { useGmLive, useLive } from '../live/store';
import { readImage } from '../live/image';
import { Icon, type IconName } from '../shell/Icon';
import { useUi, type Panel } from '../shell/ui';
import { useApp } from '../state/app';
import { CommitInput, copyText } from './util';
import { CharacterPanel } from './CharacterPanel';
import { EYE_LABEL, EYE_NEXT, EYE_PATCH, eyeOf, TokenConfig } from './TokenConfig';
import { EffectsPanel } from './EffectsPanel';
import { RoundPanel } from './Rounds';
import { DocsPanel } from './Docs';
import { LayersSection } from './Layers';
import { CampaignPanel } from './CampaignPanel';
import { ChancePanel } from './ChancePanel';

const PANELS: Array<{ id: Panel; label: string; icon: IconName }> = [
  { id: 'rounds', label: 'Rondas e ordem de jogo', icon: 'clock' },
  { id: 'docs', label: 'Documentos', icon: 'book' },
  { id: 'scenes', label: 'Cenas e mapas', icon: 'layers' },
  { id: 'tokens', label: 'Tokens', icon: 'token' },
  { id: 'players', label: 'Jogadores e convites', icon: 'users' },
  { id: 'effects', label: 'Efeitos do mapa', icon: 'zap' },
  { id: 'chance', label: 'Tabelas de acaso', icon: 'dice' },
  { id: 'campaign', label: 'Campanha e fichas', icon: 'user' },
  { id: 'reference', label: 'Consulta rápida', icon: 'book' },
];

export interface DockProps {
  campaignId: string;
  campaignName: string;
  doc: JsonObject;
  scene: Scene | null;
  onSelectScene(id: string): void;
  onCreateScene(name: string): void;
  selectedToken: string | null;
  onSelectToken(id: string | null): void;
}

/** Trilho de ícones do mestre (à direita) e o painel que abre. Nunca existe na vista dos jogadores. */
export function GmDock(props: DockProps) {
  const panel = useUi((s) => s.panel);
  const togglePanel = useUi((s) => s.togglePanel);
  const setPanel = useUi((s) => s.setPanel);
  const hubTab = useUi((s) => s.hubTab);
  const setHubTab = useUi((s) => s.setHubTab);
  const shown: Panel | null = panel === 'sheet' ? 'campaign' : panel;
  const current = PANELS.find((p) => p.id === shown);
  return (
    <>
      <nav className="gm-rail" aria-label="Ferramentas do mestre">
        <span className="gm-rail-tag" title="Só o mestre vê isto">
          <Icon name="lock" size={14} />
        </span>
        {PANELS.map((p) => (
          <button key={p.id} type="button" className={`rail-btn${shown === p.id ? ' on' : ''}`} aria-pressed={shown === p.id} aria-label={p.label} onClick={() => togglePanel(p.id === 'campaign' && panel === 'sheet' ? 'sheet' : p.id)}>
            <Icon name={p.icon} size={20} />
            <span className="rail-tip">{p.label}</span>
          </button>
        ))}
      </nav>
      {current && (
        <aside className={`gm-panel${current.id === 'campaign' && panel !== 'sheet' && hubTab !== 'fichas' ? ' wide' : current.id === 'campaign' ? ' sheets' : ''}`} aria-label={current.label}>
          <header>
            <h2>{current.label}</h2>
            <span className="audience-tag gm">
              <Icon name="lock" size={12} /> Só o mestre
            </span>
            <button type="button" className="icon-btn" aria-label="Fechar painel" onClick={() => setPanel(null)}>
              <Icon name="x" size={16} />
            </button>
          </header>
          <div className="gm-panel-body">
            {current.id === 'docs' && <DocsPanel gm />}
            {current.id === 'rounds' && <RoundPanel scene={props.scene} />}
            {current.id === 'scenes' && <ScenesPanel {...props} />}
            {current.id === 'tokens' && <TokensPanel {...props} />}
            {current.id === 'players' && <PlayersPanel {...props} />}
            {current.id === 'effects' && <EffectsPanel scene={props.scene} />}
            {current.id === 'chance' && <ChancePanel campaignId={props.campaignId} />}
            {current.id === 'campaign' && (
              <>
                <div className="sheet-picker hub-tabs" role="tablist" aria-label="Campanha">
                  {([['fichas', 'Fichas dos jogadores'], ['conteudo', 'Conteúdo da campanha']] as const).map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={(panel === 'sheet' ? 'fichas' : hubTab) === id} className={(panel === 'sheet' ? 'fichas' : hubTab) === id ? 'on' : ''} onClick={() => { setHubTab(id); setPanel('campaign'); }}>{label}</button>
                  ))}
                </div>
                {(panel === 'sheet' ? 'fichas' : hubTab) === 'fichas' ? <SheetPanel /> : <CampaignPanel doc={props.doc} />}
              </>
            )}
            {current.id === 'reference' && <ReferencePanel {...props} />}
          </div>
        </aside>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dock-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cenas e mapas
// ---------------------------------------------------------------------------
function ScenesPanel({ scene, onSelectScene, onCreateScene, doc }: DockProps) {
  const live = useLive();
  const send = live.send;
  const [newScene, setNewScene] = useState('');
  const create = () => {
    if (!newScene.trim()) return;
    onCreateScene(newScene);
    setNewScene('');
  };
  const chooseMap = async (file: File | undefined) => {
    if (!file || !scene) return;
    try {
      const image = await readImage(file);
      const { asset } = await gmApi.uploadMap(image.base64);
      await send({ type: 'scene.update', sceneId: scene.id, patch: { image: { asset, width: image.width, height: image.height } } });
    } catch (e) {
      useApp.getState().toast('error', (e as Error).message);
    }
  };
  void doc;
  return (
    <>
      <Section title="Cenas">
        <ul className="scene-list">
          {live.scenes.map((s) => (
            <li key={s.id} className={s.id === scene?.id ? 'on' : ''}>
              <button type="button" className="scene-pick" onClick={() => onSelectScene(s.id)}>
                {s.name}
              </button>
              {s.id === live.activeSceneId ? (
                <span className="chip live" title="Os jogadores veem esta cena">
                  <Icon name="eye" size={12} /> a mostrar
                </span>
              ) : (
                <button type="button" className="btn small" onClick={() => void send({ type: 'scene.activate', sceneId: s.id })}>
                  Mostrar
                </button>
              )}
            </li>
          ))}
          {live.scenes.length === 0 && <li className="muted small">Ainda não há cenas.</li>}
        </ul>
        <div className="inline-form">
          <input aria-label="Nome da nova cena" placeholder="Nova cena (ex.: Taverna)" value={newScene} onChange={(e) => setNewScene(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
          <button type="button" className="btn primary" disabled={!newScene.trim()} onClick={create}>
            Criar
          </button>
        </div>
      </Section>
      {scene && (
        <Section title={`Cena: ${scene.name}`}>
          <CommitInput label="Nome" value={scene.name} onCommit={(name) => void send({ type: 'scene.update', sceneId: scene.id, patch: { name } })} />
          <LayersSection scene={scene} />
          <div className="row-actions">
            <label className="btn file-btn">
              <Icon name="map" size={16} /> {scene.image ? 'Trocar imagem' : 'Escolher imagem do mapa'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { void chooseMap(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {scene.image && (
              <button type="button" className="btn" onClick={() => void send({ type: 'scene.update', sceneId: scene.id, patch: { image: null } })}>
                Remover imagem
              </button>
            )}
          </div>
          <div className="row-actions">
            <CommitInput label="Tamanho da casa (px)" type="number" min={10} max={500} value={String(scene.grid.size)} onCommit={(size) => void send({ type: 'scene.update', sceneId: scene.id, patch: { grid: { size: Number(size) } } })} />
            <label className="check">
              <input type="checkbox" checked={scene.grid.show} onChange={(e) => void send({ type: 'scene.update', sceneId: scene.id, patch: { grid: { show: e.target.checked } } })} />
              <span>Mostrar grelha</span>
            </label>
          </div>
          <button type="button" className="btn danger" onClick={() => window.confirm(`Eliminar a cena «${scene.name}» e os seus tokens?`) && void send({ type: 'scene.delete', sceneId: scene.id })}>
            <Icon name="trash" size={16} /> Eliminar esta cena
          </button>
        </Section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------
function TokensPanel({ scene, doc, selectedToken, onSelectToken }: DockProps) {
  const live = useLive();
  const send = live.send;
  const setPanel = useUi((st) => st.setPanel);
  const setFocus = useUi((st) => st.setFocusCharacter);
  const setNav = useUi((st) => st.setCampaignNav);
  const setHubTab = useUi((st) => st.setHubTab);
  const setFocusNpc = useUi((st) => st.setFocusNpc);

  const people = useMemo(() => {
    const list = (key: string) => (Array.isArray(doc[key]) ? (doc[key] as unknown[]).filter(isObject) : []);
    const pick = (o: JsonObject) => ({ id: typeof o.id === 'string' ? o.id : '', name: typeof o.name === 'string' ? o.name.trim() : '', image: typeof o.image === 'string' ? o.image : null });
    return { pcs: list('characters').map(pick).filter((o) => o.id && o.name), npcs: list('npcs').map(pick).filter((o) => o.id && o.name) };
  }, [doc]);

  // Todos os jogadores e NPCs da campanha têm token na cena (escondido, olho fechado) sem o mestre fazer nada.
  const missingKey = useMemo(() => {
    if (!scene) return '';
    const names = new Set(scene.tokens.map((t) => t.name.toLowerCase()));
    const has = (t: Token, kind: 'characterId' | 'npcId', id: string) => t[kind] === id;
    const miss = [
      ...people.pcs.filter((p) => !scene.tokens.some((t) => has(t, 'characterId', p.id)) && !names.has(p.name.toLowerCase())).map((p) => `c:${p.id}`),
      ...people.npcs.filter((p) => !scene.tokens.some((t) => has(t, 'npcId', p.id)) && !names.has(p.name.toLowerCase())).map((p) => `n:${p.id}`),
    ];
    return miss.length ? `${scene.id}|${miss.join(',')}` : '';
  }, [scene, people]);
  const sentKey = useRef('');
  useEffect(() => {
    if (!scene || !missingKey || sentKey.current === missingKey) return;
    sentKey.current = missingKey;
    const items = [
      ...people.pcs.filter((p) => missingKey.includes(`c:${p.id}`)).map((p) => ({ characterId: p.id, name: p.name, image: p.image })),
      ...people.npcs.filter((p) => missingKey.includes(`n:${p.id}`)).map((p) => ({ npcId: p.id, name: p.name, image: p.image, color: '#c0392b' })),
    ];
    void send({ type: 'token.ensure', sceneId: scene.id, items });
  }, [missingKey, scene, people, send]);

  if (!scene) return <p className="muted">Cria uma cena primeiro (painel «Cenas e mapas»).</p>;

  // Clicar abre a página do personagem (é lá que se configura a imagem e a cor do token).
  const open = (t: Token) => {
    if (t.characterId && live.sheets.some((sh) => sh.characterId === t.characterId)) {
      setFocus(t.characterId);
      setPanel('sheet');
      return;
    }
    const isNpc = !!t.npcId || people.npcs.some((n) => n.name.toLowerCase() === t.name.toLowerCase());
    const entry = t.characterId ? people.pcs.find((p) => p.id === t.characterId) : people.npcs.find((n) => n.id === t.npcId || n.name.toLowerCase() === t.name.toLowerCase());
    setFocusNpc(entry ? { id: entry.id, tokenId: t.id } : null);
    setNav(isNpc ? 'npcs' : 'characters');
    setHubTab('conteudo');
    setPanel('campaign');
  };
  const eyeBtn = (t: Token) => {
    const eye = eyeOf(t);
    return (
      <button
        type="button"
        className={`icon-btn eye-${eye}`}
        aria-label={`${t.name}: ${EYE_LABEL[eye]}. Clica para mudar.`}
        title={`${EYE_LABEL[eye]} — clica para mudar`}
        onClick={() => void send({ type: 'token.update', sceneId: scene.id, tokenId: t.id, patch: EYE_PATCH[EYE_NEXT[eye]] })}
      >
        <Icon name={eye === 'open' ? 'eye' : eye === 'half' ? 'eyeHalf' : 'eyeOff'} size={16} />
      </button>
    );
  };
  const isPlayer = (t: Token) => !t.npcId && !!t.characterId || people.pcs.some((p) => p.name.toLowerCase() === t.name.toLowerCase());
  const isNpc = (t: Token) => !isPlayer(t) && (!!t.npcId || people.npcs.some((p) => p.name.toLowerCase() === t.name.toLowerCase()));
  const groups: Array<[string, Token[]]> = [
    ['Jogadores', scene.tokens.filter(isPlayer)],
    ['NPCs', scene.tokens.filter(isNpc)],
    ['Outros tokens', scene.tokens.filter((t) => !isPlayer(t) && !isNpc(t))],
  ];
  return (
    <>
      <Section title="Tokens desta cena">
        <p className="help">
          <Icon name="eyeOff" size={12} /> escondido e invisível · <Icon name="eyeHalf" size={12} /> só tu vês · <Icon name="eye" size={12} /> todos vêem. Clica no nome para abrir a página do personagem.
        </p>
        {groups.map(([title, list]) => list.length > 0 && (
          <div key={title}>
            <h4 className="token-group">{title}</h4>
            <ul className="token-list">
              {list.map((t) => (
                <li key={t.id}>
                  <button type="button" className="token-pick" onClick={() => (isPlayer(t) || isNpc(t) ? open(t) : onSelectToken(t.id))}>
                    <span className="swatch" style={{ background: t.color, ...(t.image ? { backgroundImage: `url(/maps/${t.image})`, backgroundSize: 'cover' } : {}) }} aria-hidden="true" />
                    {t.name}
                  </button>
                  {eyeBtn(t)}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {scene.tokens.length === 0 && <p className="muted small">Os jogadores e NPCs da campanha aparecem aqui sozinhos.</p>}
        <div className="row-actions">
          <button type="button" className="btn" onClick={() => void send({ type: 'token.add', sceneId: scene.id, token: { name: 'Token', x: scene.width / 2, y: scene.height / 2 } })}>
            <Icon name="plus" size={16} /> Token solto
          </button>
          <button type="button" className="btn" disabled={scene.tokens.length === 0} onClick={() => void send({ type: 'token.resetMovement', sceneId: scene.id })}>
            <Icon name="zap" size={16} /> Novo turno: repor movimento
          </button>
        </div>
        <p className="help">O jogador de cada personagem fica ligado ao token e à ficha quando lhe atribuis o personagem. O movimento define-se na ficha do personagem.</p>
      </Section>
      <FogSection scene={scene} />
      {scene.tokens.filter((t) => t.id === selectedToken && !isPlayer(t) && !isNpc(t)).map((t) => (
        <LooseToken key={t.id} token={t} scene={scene} />
      ))}
    </>
  );
}

/** Nevoeiro de guerra: liga/desliga, visão dos jogadores e cobrir/descobrir tudo. O pincel está no mapa (barra de ferramentas). */
function FogSection({ scene }: { scene: Scene }) {
  const send = useLive((s) => s.send);
  const fog = scene.fog;
  return (
    <Section title="Nevoeiro de guerra">
      <label className="check">
        <input type="checkbox" checked={!!fog?.on} onChange={(e) => void send({ type: 'fog.set', sceneId: scene.id, on: e.target.checked })} />
        <span>Ligar o nevoeiro nesta cena</span>
      </label>
      {fog?.on && (
        <>
          <CommitInput label="Visão dos jogadores (casas à volta do token; 0 = só descobres tu)" type="number" min={0} max={20} value={String(fog.vision)} onCommit={(v) => void send({ type: 'fog.set', sceneId: scene.id, on: true, vision: Number(v) })} />
          <div className="row-actions">
            <button type="button" className="btn" onClick={() => void send({ type: 'fog.all', sceneId: scene.id, reveal: false })}>Cobrir tudo</button>
            <button type="button" className="btn" onClick={() => void send({ type: 'fog.all', sceneId: scene.id, reveal: true })}>Descobrir tudo</button>
          </div>
          <p className="help">Na barra de ferramentas do mapa usa o pincel de nevoeiro: arrasta para descobrir, Shift+arrastar para voltar a cobrir. Os jogadores só vêem o que está descoberto; tu vês tudo, com o nevoeiro translúcido.</p>
        </>
      )}
      {!fog?.on && <p className="help">Os jogadores só veem as zonas que descobrires ou por onde os tokens passarem.</p>}
    </Section>
  );
}

/** Token que não pertence a ninguém da campanha: não tem página de personagem, por isso configura-se aqui. */
function LooseToken({ token, scene }: { token: Token; scene: Scene }) {
  const send = useLive((s) => s.send);
  const info = useGmLive((s) => s.info);
  const update = (patch: Record<string, unknown>) => void send({ type: 'token.update', sceneId: scene.id, tokenId: token.id, patch } as never);
  return (
    <Section title={token.name}>
      <CommitInput label="Nome" value={token.name} onCommit={(name) => update({ name })} />
      <TokenConfig tokenId={token.id} scene={scene} />
      <fieldset className="owners">
        <legend>Quem o pode mover</legend>
        {(info?.invites ?? []).map((invite) => (
          <label className="check" key={invite.id}>
            <input type="checkbox" checked={token.owners.includes(invite.id)} onChange={(e) => update({ owners: e.target.checked ? [...token.owners, invite.id] : token.owners.filter((o) => o !== invite.id) })} />
            <span>{invite.name}</span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="btn danger" onClick={() => void send({ type: 'token.remove', sceneId: scene.id, tokenId: token.id })}>
        <Icon name="trash" size={16} /> Remover token
      </button>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Jogadores, acesso e rede
// ---------------------------------------------------------------------------
function PlayersPanel({ campaignId, campaignName, doc }: DockProps) {
  const info = useGmLive((s) => s.info);
  const busy = useGmLive((s) => s.busy);
  const run = useGmLive((s) => s.run);
  const [inviteName, setInviteName] = useState('');
  const [publicUrl, setPublicUrl] = useState('');
  const thisTable = !!info?.open && info.campaignId === campaignId;
  const otherTable = !!info?.open && info.campaignId !== campaignId;
  const addInvite = () => inviteName.trim() && void run(async () => void (await gmApi.addInvite(inviteName)), 'Convite criado.').then(() => setInviteName(''));
  const savedPublic = info?.network.publicUrl ?? '';
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  if (lastSaved !== savedPublic) {
    setLastSaved(savedPublic);
    setPublicUrl(savedPublic);
  }

  return (
    <>
      <Section title="Estado da mesa">
        {!info ? (
          <p className="muted">A carregar…</p>
        ) : (
          <>
            <p>{thisTable ? <strong>A mesa desta campanha está aberta.</strong> : otherTable ? <>Está aberta a mesa de outra campanha: <strong>{info.campaignName}</strong>. Abrir esta fecha a outra (o estado fica guardado).</> : 'Nenhuma mesa aberta.'}</p>
            <div className="row-actions">
              {!thisTable ? (
                <button type="button" className="btn primary" disabled={busy || !campaignId} onClick={() => void run(() => gmApi.open(campaignId, campaignName), 'Mesa aberta.')}>
                  Abrir a mesa desta campanha
                </button>
              ) : (
                <button type="button" className="btn" disabled={busy} onClick={() => void run(() => gmApi.close(), 'Mesa fechada. O estado ficou guardado.')}>
                  Fechar a mesa
                </button>
              )}
            </div>
            <label className="switch">
              <input type="checkbox" checked={info.sharing} disabled={busy} onChange={(e) => void run(() => gmApi.sharing(e.target.checked), e.target.checked ? 'Jogadores já podem entrar.' : 'Acesso dos jogadores fechado.')} />
              <span className="switch-track" aria-hidden="true" />
              <span>Aceitar jogadores</span>
            </label>
            <p className="help">Volta a ficar desligado de cada vez que o programa arranca.</p>
          </>
        )}
      </Section>

      <Section title="Convites">
        <ul className="invites">
          {(info?.invites ?? []).map((invite: InviteInfo) => {
            const online = info?.presence.find((p) => p.id === invite.id)?.online;
            return (
              <li key={invite.id}>
                <div className="invite-head">
                  <span className={`dot ${online ? 'ok' : 'off'}`} aria-hidden="true" />
                  <strong>{invite.name}</strong>
                  <span className="muted small">{online ? 'ligado' : 'desligado'}</span>
                  <button type="button" className="btn danger small" onClick={() => window.confirm(`Revogar o convite de ${invite.name}? O link deixa de funcionar e a ligação aberta é cortada. O personagem não é apagado.`) && void run(async () => void (await gmApi.revokeInvite(invite.id)), 'Convite revogado.')}>
                    Revogar
                  </button>
                </div>
                <AssignSheets invite={invite} doc={doc} />
                {invite.code && (
                  <div className="invite-code">
                    <span className="muted small">Código para o jogador escrever</span>
                    <strong className="code-big" aria-label={`Código de ${invite.name}`}>{invite.code}</strong>
                    <button type="button" className="btn small" onClick={() => void copyText(invite.code!)}>
                      <Icon name="copy" size={14} /> Copiar
                    </button>
                  </div>
                )}
                {info && info.network.lan.length > 0 && (
                  <p className="help">Na mesma rede a mesa aparece sozinha na lista do jogador. Se não aparecer, o endereço é <code>{info.network.lan[0]}:{info.network.port}</code>.</p>
                )}
                {info?.network.publicUrl && <p className="help">Pela internet o endereço é <code>{info.network.publicUrl}</code>.</p>}
              </li>
            );
          })}
          {info && info.invites.length === 0 && <li className="muted">Ainda não há jogadores. Cria um convite por jogador.</li>}
        </ul>
        <div className="inline-form">
          <input aria-label="Nome do jogador" placeholder="Nome do jogador" value={inviteName} onChange={(e) => setInviteName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addInvite()} />
          <button type="button" className="btn primary" disabled={!inviteName.trim() || busy} onClick={addInvite}>
            Criar convite
          </button>
        </div>
        <p className="help">O jogador abre o programa, escolhe «Sou jogador», clica na tua mesa e escreve o código dele. Cada código é pessoal: se vazar, revoga o convite e cria outro.</p>
      </Section>

      <Section title="Jogar pela internet">
        <p className="help">
          Os códigos «Mesma rede» só funcionam no mesmo Wi-Fi. Para jogadores à distância é preciso um túnel (Cloudflare Tunnel, Tailscale) ou um redirecionamento de porta no router. Cola aqui o endereço público e os códigos passam a usá-lo.
        </p>
        <div className="inline-form">
          <input aria-label="Endereço público" placeholder="https://o-teu-tunel.exemplo.com" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} />
          <button type="button" className="btn" disabled={busy} onClick={() => void run(() => gmApi.publicUrl(publicUrl.trim() || null), 'Endereço guardado.')}>
            Guardar
          </button>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Consulta rápida (sistema e campanha, só leitura)
// ---------------------------------------------------------------------------
const TEXT_KEYS = ['summary', 'description', 'text', 'notes', 'outcome'] as const;

function itemOfHit(kind: FileKind, doc: JsonObject, hit: SearchHit): JsonObject | null {
  const nav = navFor(kind, doc).find((n) => n.id === hit.navId);
  if (!nav || nav.type !== 'collection') return null;
  const item = itemsOf(doc, nav.section)[hit.index];
  return isObject(item) ? item : null;
}

const show = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value));

/** Mostra uma entrada com o que interessa durante o jogo: texto, etiquetas e dados do sistema. */
export function EntryCard({ item }: { item: JsonObject }) {
  const texts = TEXT_KEYS.flatMap((k) => (typeof item[k] === 'string' && item[k] ? [item[k] as string] : []));
  const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : [];
  const data = isObject(item.data) ? Object.entries(item.data) : [];
  return (
    <div className="entry-card">
      {texts.map((t, i) => (
        <p key={i}>{t}</p>
      ))}
      {tags.length > 0 && (
        <p className="tags-line">
          {tags.map((t) => (
            <span key={t} className="chip">
              {t}
            </span>
          ))}
        </p>
      )}
      {data.length > 0 && (
        <dl className="data-grid">
          {data.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{show(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {texts.length === 0 && tags.length === 0 && data.length === 0 && <p className="muted small">Sem mais detalhes.</p>}
    </div>
  );
}

function ReferencePanel({ doc }: DockProps) {
  const system = useApp((s) => s.system);
  const goTo = useApp((s) => s.goTo);
  const [query, setQuery] = useState('');
  const campaignNav = useMemo(() => navFor('campaign', doc), [doc]);
  const hits = useMemo(() => {
    const out: Array<{ source: 'sistema' | 'campanha'; hit: SearchHit; item: JsonObject | null; gmOnly: boolean }> = [];
    if (system) for (const hit of searchDocument('system', system as unknown as JsonObject, query, 25)) {
      const nav = navFor('system', system).find((n) => n.id === hit.navId);
      out.push({ source: 'sistema', hit, item: itemOfHit('system', system as unknown as JsonObject, hit), gmOnly: !!nav && audienceOf('system', nav, system) === 'gm' });
    }
    for (const hit of searchDocument('campaign', doc, query, 25)) {
      const nav = campaignNav.find((n) => n.id === hit.navId);
      out.push({ source: 'campanha', hit, item: itemOfHit('campaign', doc, hit), gmOnly: !!nav && audienceOf('campaign', nav, doc) === 'gm' });
    }
    return out;
  }, [query, system, doc, campaignNav]);

  return (
    <>
      <div className="search-box">
        <Icon name="search" size={16} />
        <input id="reference-search" autoFocus type="search" aria-label="Pesquisar no sistema e na campanha" placeholder="Regra, item, NPC, local…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {!system && <p className="help">Esta campanha não tem sistema associado: a pesquisa cobre só a campanha.</p>}
      {!query.trim() && <p className="muted small">Escreve para pesquisar sem sair da mesa. Aparecem as regras e entradas do sistema e os itens da campanha.</p>}
      {query.trim() && hits.length === 0 && <p className="muted">Sem resultados para «{query}».</p>}
      <ul className="hits">
        {hits.map(({ source, hit, item, gmOnly }) => (
          <li key={`${source}-${hit.navId}-${hit.index}`}>
            <details>
              <summary>
                <span className="hit-title">{hit.title}</span>
                <span className="hit-meta">
                  {hit.navLabel}
                  {gmOnly && <Icon name="lock" size={12} />}
                </span>
              </summary>
              {item && <EntryCard item={item} />}
              {source === 'campanha' && (
                <button type="button" className="link-btn" onClick={() => goTo(hit.navId, hit.index)}>
                  Abrir na ficha completa
                </button>
              )}
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}


// ---------------------------------------------------------------------------
// Fichas dos jogadores: atribuir um personagem existente, abrir a ficha
// ---------------------------------------------------------------------------
function AssignSheets({ invite, doc }: { invite: InviteInfo; doc: JsonObject }) {
  const sheets = useLive((s) => s.sheets);
  const send = useLive((s) => s.send);
  const invites = useGmLive((s) => s.info?.invites) ?? [];
  const updateDoc = useApp((s) => s.updateDoc);
  const [pick, setPick] = useState('');
  const [importError, setImportError] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const characters = (Array.isArray(doc.characters) ? doc.characters : []) as JsonObject[];
  const mine = sheets.filter((sh) => sh.playerId === invite.id);
  const ownerOf = (characterId: string) => sheets.find((sh) => sh.characterId === characterId);
  const nameOfPlayer = (playerId: string) => invites.find((i) => i.id === playerId)?.name;
  // Todos os personagens que ainda não são deste jogador. Os que já têm outro dono aparecem na mesma (passam para ele),
  // senão um personagem de um jogador que saiu ficava preso e parecia ter desaparecido.
  const candidates = characters.filter((c) => typeof c.id === 'string' && !mine.some((sh) => sh.characterId === c.id));
  const describe = (c: JsonObject) => {
    const owner = ownerOf(String(c.id));
    if (!owner) return String(c.name ?? c.id);
    if (owner.playerId === GM_OWNER) return `${String(c.name ?? c.id)} — ficha do mestre`;
    const who = nameOfPlayer(owner.playerId);
    return `${String(c.name ?? c.id)} — ${who ? `de ${who}` : 'sem jogador (saiu da mesa)'}`;
  };

  const assign = () => {
    const character = characters.find((c) => c.id === pick);
    if (!character) return;
    const owner = ownerOf(pick);
    if (owner && owner.playerId !== invite.id) {
      const who = nameOfPlayer(owner.playerId);
      if (!window.confirm(`«${String(character.name ?? pick)}» ${who ? `pertence a ${who}` : 'pertence a um jogador que já não está na mesa'}. Passar para ${invite.name}? Os valores ficam guardados num ponto de restauro.`)) return;
    }
    updateDoc((d) => ({ ...d, characters: ((d.characters as JsonObject[]) ?? []).map((c) => (c.id === pick ? { ...c, player: invite.name } : c)) }));
    void send({ type: 'sheet.assign', characterId: pick, playerId: invite.id, character });
    setPick('');
  };
  /** Ficha exportada (.character.json) → entra na campanha (se for do mesmo sistema) e fica já deste jogador. */
  const importSheet = async (file: File) => {
    setImportError([]);
    try {
      const parsed = parseCharacterFile(JSON.parse(await file.text()));
      if ('error' in parsed) return setImportError([`Isto não é uma ficha válida: ${parsed.error}`]);
      const systemId = (doc.systemRef as JsonObject | undefined)?.id;
      const sys = typeof systemId === 'string' ? await findSystem(systemId) : null;
      if (!sys) return setImportError(['O sistema desta campanha não está disponível para validar a ficha.']);
      const result = addCharacterToCampaign(doc, parsed.file, sys.doc);
      if ('problems' in result) return setImportError(result.problems);
      const character: JsonObject = { ...result.character, player: invite.name };
      updateDoc((d) => ({ ...d, characters: [...((d.characters as JsonObject[]) ?? []), character] }));
      void send({ type: 'sheet.assign', characterId: String(character.id), playerId: invite.id, character });
    } catch (e) { setImportError([`Não foi possível importar: ${(e as Error).message}`]); }
  };
  const unassign = (characterId: string) => {
    updateDoc((d) => ({ ...d, characters: ((d.characters as JsonObject[]) ?? []).map((c) => (c.id === characterId ? { ...c, player: '' } : c)) }));
    void send({ type: 'sheet.unassign', characterId });
  };

  return (
    <div className="assign">
      {mine.map((sh) => (
        <div className="assign-row" key={sh.characterId}>
          <div className="assign-top">
            <span className="assign-name">{String(sh.character.name ?? sh.characterId)}</span>
          </div>
          <div className="assign-actions">
            <button type="button" className="btn small primary" onClick={() => { useUi.getState().setFocusCharacter(sh.characterId); useUi.getState().setPanel('sheet'); }}>Abrir ficha completa</button>
            <button type="button" className="btn small" onClick={() => unassign(sh.characterId)}>Tirar</button>
          </div>
        </div>
      ))}
      {mine.length === 0 && <p className="muted small">Sem personagem. Atribui um existente ou importa uma ficha.</p>}
      <div className="inline-form">
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>Importar ficha (.json)</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importSheet(f); }} />
      </div>
      {importError.length > 0 && <div className="note error" role="alert">{importError.map((m, i) => <p key={i}>{m}</p>)}</div>}
      {candidates.length > 0 && (
        <div className="inline-form">
          <select aria-label={`Atribuir personagem a ${invite.name}`} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Atribuir personagem…</option>
            {candidates.map((c) => <option key={String(c.id)} value={String(c.id)}>{describe(c)}</option>)}
          </select>
          <button type="button" className="btn" disabled={!pick} onClick={assign}>Atribuir</button>
        </div>
      )}
    </div>
  );
}

function SheetPanel() {
  const focus = useUi((s) => s.focusCharacter);
  return <CharacterPanel mode="gm" characterId={focus} />;
}

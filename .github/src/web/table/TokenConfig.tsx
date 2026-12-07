import { gmApi } from '../api/client';
import { readImage } from '../live/image';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useApp } from '../state/app';
import type { Scene, Token } from '../../core/table/types';
import { CommitInput } from './util';
import { TokenSheet } from './TokenSheet';

/** Estado do olho de um token: aberto (todos vêem), meio (só o mestre) ou fechado (ninguém, nem o mestre no mapa). */
export type Eye = 'open' | 'half' | 'closed';
export const eyeOf = (t: Token): Eye => (!t.hidden ? 'open' : t.off ? 'closed' : 'half');
export const EYE_PATCH: Record<Eye, { hidden: boolean; off: boolean }> = { open: { hidden: false, off: false }, half: { hidden: true, off: false }, closed: { hidden: true, off: true } };
export const EYE_NEXT: Record<Eye, Eye> = { closed: 'half', half: 'open', open: 'closed' };
export const EYE_LABEL: Record<Eye, string> = { open: 'Visível para todos', half: 'Só o mestre vê', closed: 'Escondido e invisível' };

/** Procura o token (em qualquer cena) de um personagem ou NPC. */
export function useTokenOf(link: { characterId?: string | null; npcId?: string | null; tokenId?: string | null }): { token: Token; sceneId: string; gridSize: number } | null {
  const scenes = useLive((s) => s.scenes);
  for (const scene of scenes) {
    const token = scene.tokens.find((t) => (link.tokenId && t.id === link.tokenId) || (link.characterId && t.characterId === link.characterId) || (link.npcId && t.npcId === link.npcId));
    if (token) return { token, sceneId: scene.id, gridSize: scene.grid.size };
  }
  return null;
}

/** Configuração do token de um personagem: é na página do personagem que se escolhe imagem, cor e forma. Só o mestre. */
export function TokenConfig({ characterId, npcId, tokenId, scene }: { characterId?: string | null; npcId?: string | null; tokenId?: string | null; scene?: Scene }) {
  const send = useLive((s) => s.send);
  const lookedUp = useTokenOf({ characterId, npcId, tokenId });
  const direct = scene && tokenId ? scene.tokens.find((t) => t.id === tokenId) : undefined;
  const found = direct && scene ? { token: direct, sceneId: scene.id, gridSize: scene.grid.size } : lookedUp;
  if (!found) return <p className="muted small">Este personagem ainda não tem token (cria-se sozinho quando há uma cena).</p>;
  const { token, sceneId } = found;
  const update = (patch: Record<string, unknown>) => void send({ type: 'token.update', sceneId, tokenId: token.id, patch } as never);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await readImage(file);
      const { asset } = await gmApi.uploadMap(image.base64);
      update({ image: asset });
    } catch (e) {
      useApp.getState().toast('error', (e as Error).message);
    }
  };
  const eye = eyeOf(token);
  return (
    <div className="token-config">
      <div className="row-actions">
        <button type="button" className="btn" title={`${EYE_LABEL[eye]}. Clica para mudar.`} onClick={() => update(EYE_PATCH[EYE_NEXT[eye]])}>
          <Icon name={eye === 'open' ? 'eye' : eye === 'half' ? 'eyeHalf' : 'eyeOff'} size={16} /> {EYE_LABEL[eye]}
        </button>
      </div>
      <div className="row-actions">
        <CommitInput label="Cor do token" type="color" value={token.color} onCommit={(color) => update({ color })} />
        <CommitInput label="Tamanho (casas)" type="number" step="0.5" min={0.25} max={10} value={String(token.size)} onCommit={(size) => update({ size: Number(size) })} />
      </div>
      <div className="row-actions">
        <label className="btn file-btn">
          <Icon name="map" size={16} /> {token.image ? 'Trocar imagem do token' : 'Imagem do token'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {token.image && <button type="button" className="btn" onClick={() => update({ image: null })}>Só cor</button>}
      </div>
      {token.image && (
        <label className="field">Forma do token
          <select value={token.shape ?? 'circle'} onChange={(e) => update({ shape: e.target.value === 'figure' ? 'figure' : 'circle' })}>
            <option value="circle">Círculo (imagem recortada)</option>
            <option value="figure">Corpo inteiro (PNG com fundo transparente)</option>
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={token.showBars !== false} onChange={(e) => update({ showBars: e.target.checked })} />
        <span>Mostrar barras por baixo do token</span>
      </label>
      {(token.characterId || token.npcId) && <TokenSheet token={token} />}
    </div>
  );
}

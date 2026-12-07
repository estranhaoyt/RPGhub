import { useEffect } from 'react';
import type { Scene, Token } from '../../core/table/types';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';

/** Menu de clique direito num token (só o mestre). */
export function TokenMenu({ token, scene, x, y, onClose }: { token: Token; scene: Scene; x: number; y: number; onClose(): void }) {
  const send = useLive((s) => s.send);
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, [onClose]);

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const left = Math.min(x, window.innerWidth - 230);
  const top = Math.min(y, window.innerHeight - 230);
  return (
    <div className="ctx-menu" style={{ left, top }} role="menu" aria-label={`Ações para ${token.name}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="ctx-title">{token.name}</div>
      <button type="button" role="menuitem" onClick={run(() => void send({ type: 'token.update', sceneId: scene.id, tokenId: token.id, patch: { hidden: !token.hidden } }))}>
        <Icon name={token.hidden ? 'eye' : 'eyeOff'} size={16} /> {token.hidden ? 'Revelar aos jogadores' : 'Esconder dos jogadores'}
      </button>
      <button type="button" role="menuitem" onClick={run(() => void send({ type: 'token.add', sceneId: scene.id, token: { name: token.name, color: token.color, size: token.size, hidden: token.hidden, x: token.x + scene.grid.size, y: token.y + scene.grid.size } }))}>
        <Icon name="copy" size={16} /> Duplicar
      </button>
      <button type="button" role="menuitem" onClick={run(() => void send({ type: 'token.update', sceneId: scene.id, tokenId: token.id, patch: { size: Math.min(10, token.size + 0.5) } }))}>
        <Icon name="plus" size={16} /> Maior
      </button>
      <button type="button" role="menuitem" disabled={token.size <= 0.5} onClick={run(() => void send({ type: 'token.update', sceneId: scene.id, tokenId: token.id, patch: { size: Math.max(0.25, token.size - 0.5) } }))}>
        <Icon name="minus" size={16} /> Menor
      </button>
      <button type="button" role="menuitem" onClick={run(() => void send({ type: 'token.resetMovement', sceneId: scene.id, tokenId: token.id }))}>
        <Icon name="zap" size={16} /> Repor movimento
      </button>
      <button type="button" role="menuitem" className="danger" onClick={run(() => void send({ type: 'token.remove', sceneId: scene.id, tokenId: token.id }))}>
        <Icon name="trash" size={16} /> Remover
      </button>
    </div>
  );
}

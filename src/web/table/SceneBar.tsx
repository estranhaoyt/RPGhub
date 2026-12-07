import { useState } from 'react';
import type { Scene } from '../../core/table/types';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';

/** Separadores de cenas por cima do mapa. O mestre muda de cena e escolhe a que os jogadores veem. */
export function SceneBar({ scenes, shownId, activeId, onPick, onCreate }: { scenes: Scene[]; shownId: string | null; activeId: string | null; onPick(id: string): void; onCreate(name: string): void }) {
  const send = useLive((s) => s.send);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const submit = () => {
    if (name.trim()) onCreate(name);
    setName('');
    setAdding(false);
  };
  return (
    <div className="scene-bar" role="tablist" aria-label="Cenas">
      {scenes.map((scene) => (
        <div key={scene.id} className={`scene-tab${scene.id === shownId ? ' on' : ''}`}>
          <button type="button" role="tab" aria-selected={scene.id === shownId} onClick={() => onPick(scene.id)}>
            <span className="scene-tab-label">{scene.name}</span>
          </button>
          <button
            type="button"
            className={`scene-eye${scene.id === activeId ? ' live' : ''}`}
            aria-label={scene.id === activeId ? `${scene.name}: os jogadores veem esta cena` : `Mostrar «${scene.name}» aos jogadores`}
            title={scene.id === activeId ? 'Os jogadores veem esta cena' : 'Mostrar aos jogadores'}
            onClick={() => scene.id !== activeId && void send({ type: 'scene.activate', sceneId: scene.id })}
          >
            <Icon name={scene.id === activeId ? 'eye' : 'eyeOff'} size={14} />
          </button>
        </div>
      ))}
      {adding ? (
        <input autoFocus className="scene-new" aria-label="Nome da nova cena" placeholder="Nome da cena" value={name} onChange={(e) => setName(e.target.value)} onBlur={submit} onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') { setName(''); setAdding(false); } }} />
      ) : (
        <button type="button" className="scene-add" aria-label="Nova cena" title="Nova cena" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} />
        </button>
      )}
    </div>
  );
}

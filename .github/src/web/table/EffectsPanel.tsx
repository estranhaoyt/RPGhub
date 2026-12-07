import { AMBIENT_EFFECTS, BURST_EFFECTS, type Scene } from '../../core/table/types';
import { useLive } from '../live/store';
import { useEffect } from 'react';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';

const AMBIENT_LABEL: Record<(typeof AMBIENT_EFFECTS)[number], string> = { rain: 'Chuva', storm: 'Tempestade', snow: 'Neve', sand: 'Tempestade de areia', fog: 'Nevoeiro', embers: 'Brasas e cinzas' };
const BURST_INFO: Record<(typeof BURST_EFFECTS)[number], { label: string; hint: string; colors: [string, string] }> = {
  thunder: { label: 'Trovão', hint: 'Relâmpago do céu', colors: ['#ffffff', '#6c8cff'] },
  explosion: { label: 'Explosão', hint: 'Bola de fogo e onda de choque', colors: ['#fff3c4', '#ff5a1f'] },
  fight: { label: 'Luta', hint: 'Golpes e impacto', colors: ['#ffffff', '#ff9a2e'] },
  magic: { label: 'Magia', hint: 'Círculo arcano', colors: ['#e9ddff', '#7a5cff'] },
  fire: { label: 'Fogo', hint: 'Chamas que sobem', colors: ['#ffd35a', '#ff4d1f'] },
  frost: { label: 'Gelo', hint: 'Cristais e geada', colors: ['#f2fbff', '#4fb6ff'] },
  heal: { label: 'Cura', hint: 'Luz e cruzes verdes', colors: ['#d6ffe5', '#2fd070'] },
  poison: { label: 'Veneno', hint: 'Nuvem tóxica', colors: ['#d6ff8a', '#3f8a1a'] },
};
const SIZES: Array<[string, number]> = [['Pequeno', 1], ['Médio', 2], ['Grande', 4], ['Enorme', 6]];

/** Efeitos do mapa: os contínuos ficam ligados até os desligares; os pontuais disparam uma vez para todos. */
export function EffectsPanel({ scene }: { scene: Scene | null }) {
  const send = useLive((s) => s.send);
  const placing = useUi((s) => s.placingFx);
  const setPlacingFx = useUi((s) => s.setPlacingFx);
  const size = SIZES.find(([, v]) => v === placing?.size)?.[1] ?? 2;
  // Esc cancela, e ao fechar o painel o mapa deixa de esperar um clique.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setPlacingFx(null);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setPlacingFx(null);
    };
  }, [setPlacingFx]);
  if (!scene) return <p className="muted">Escolhe ou cria uma cena para lhe pôr efeitos.</p>;
  const active = scene.effects ?? [];
  const toggle = (id: string) => {
    const next = active.includes(id) ? active.filter((e) => e !== id) : [...active, id];
    void send({ type: 'scene.effects', sceneId: scene.id, effects: next });
  };
  return (
    <>
      <section className="dock-section">
        <h3>Ambiente (fica ligado)</h3>
        <div className="fx-buttons">
          {AMBIENT_EFFECTS.map((id) => (
            <button key={id} type="button" className={`btn${active.includes(id) ? ' primary' : ''}`} aria-pressed={active.includes(id)} onClick={() => toggle(id)}>
              {AMBIENT_LABEL[id]}
            </button>
          ))}
        </div>
        {active.length > 0 && (
          <button type="button" className="btn small" onClick={() => void send({ type: 'scene.effects', sceneId: scene.id, effects: [] })}>
            Desligar tudo
          </button>
        )}
      </section>
      <section className="dock-section">
        <h3>Disparar efeito</h3>
        <p className="help">Escolhe o efeito e o tamanho e clica no mapa no sítio onde queres que apareça. Podes continuar a clicar para o repetir; carrega em Esc ou no efeito outra vez para parar.</p>
        <div className="fx-cards" role="group" aria-label="Efeito a disparar">
          {BURST_EFFECTS.map((id) => {
            const info = BURST_INFO[id];
            const on = placing?.kind === id;
            return (
              <button key={id} type="button" className={`fx-card${on ? ' on' : ''}`} aria-pressed={on} title={info.hint} onClick={() => setPlacingFx(on ? null : { kind: id, size })}>
                <span className="fx-dot" style={{ background: `radial-gradient(circle at 35% 30%, ${info.colors[0]}, ${info.colors[1]} 70%)` }} aria-hidden="true" />
                <span className="fx-name">{info.label}</span>
              </button>
            );
          })}
        </div>
        <div className="fx-size" role="group" aria-label="Tamanho do efeito">
          <span className="fx-size-label">Tamanho</span>
          {SIZES.map(([label, value]) => (
            <button key={value} type="button" className={`seg${size === value ? ' on' : ''}`} aria-pressed={size === value} onClick={() => setPlacingFx({ kind: placing?.kind ?? '', size: value })}>
              {label}
            </button>
          ))}
        </div>
        {placing?.kind ? (
          <p className="fx-status" role="status">
            <Icon name="zap" size={14} /> {BURST_INFO[placing.kind as keyof typeof BURST_INFO]?.label}: clica no mapa. <button type="button" className="link-btn" onClick={() => void send({ type: 'scene.burst', sceneId: scene.id, kind: placing.kind, size })}>Disparar no centro</button>
          </p>
        ) : (
          <p className="muted small">Todos os jogadores veem o efeito, mas só na cena que estão a ver. Não tapa o mapa nem impede de mover tokens.</p>
        )}
      </section>
    </>
  );
}

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Scene } from '../../core/table/types';

/** Número «aleatório» estável: os efeitos não saltam quando o React volta a desenhar. */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const drops = (count: number, salt: number, min: number, span: number) =>
  Array.from({ length: count }, (_, i) => ({ x: rnd(i, salt) * 100, delay: -rnd(i, salt + 1) * 4, dur: min + rnd(i, salt + 2) * span, size: 0.6 + rnd(i, salt + 3) }));

const style = (vars: Record<string, string | number>) => vars as CSSProperties;

function Particles({ kind }: { kind: 'rain' | 'snow' | 'sand' | 'embers' | 'ash' }) {
  const items = useMemo(() => (kind === 'rain' ? drops(90, 1, 0.55, 0.35) : kind === 'snow' ? drops(70, 2, 6, 6) : kind === 'sand' ? drops(60, 3, 1.1, 1.2) : kind === 'ash' ? drops(45, 6, 9, 8) : drops(55, 4, 4, 5)), [kind]);
  return (
    <div className={`fx fx-${kind}`} aria-hidden="true">
      {items.map((d, i) => (
        <span key={i} style={style({ '--x': `${d.x}%`, '--delay': `${d.delay}s`, '--dur': `${d.dur}s`, '--s': d.size })} />
      ))}
    </div>
  );
}

/** O efeito pontual em si é desenhado no mapa (BurstFx); aqui fica só um clarão suave no ecrã para os mais violentos. */
function Flash({ kind }: { kind: string }) {
  if (kind !== 'thunder' && kind !== 'explosion') return null;
  return (
    <div className={`fx-burst fx-burst-${kind}`} aria-hidden="true">
      <div className="fx-flash" />
    </div>
  );
}

/** Efeitos de ambiente e pontuais por cima do mapa. Só enfeitam: nunca apanham cliques. */
export function EffectsLayer({ scene }: { scene: Scene | null }) {
  const effects = scene?.effects ?? [];
  const burst = scene?.burst;
  const seen = useRef<{ scene: string | undefined; n: number }>({ scene: undefined, n: burst?.n ?? 0 });
  const [playing, setPlaying] = useState<{ n: number; kind: string } | null>(null);

  useEffect(() => {
    // Ao abrir ou trocar de cena não se repete o último efeito: só os novos disparos.
    if (seen.current.scene !== scene?.id) {
      seen.current = { scene: scene?.id, n: burst?.n ?? 0 };
      setPlaying(null);
      return;
    }
    if (burst && burst.n !== seen.current.n) {
      seen.current.n = burst.n;
      setPlaying(burst);
      const timer = window.setTimeout(() => setPlaying(null), 1900);
      return () => window.clearTimeout(timer);
    }
  }, [scene?.id, burst?.n, burst?.kind]); // eslint-disable-line

  if (!scene || (effects.length === 0 && !playing)) return null;
  const has = (e: string) => effects.includes(e);
  return (
    <div className="fx-layer" aria-hidden="true">
      {has('fog') && <div className="fx fx-fog"><i /><i /><i /></div>}
      {has('storm') && <div className="fx fx-storm-dark" />}
      {(has('rain') || has('storm')) && <Particles kind="rain" />}
      {has('storm') && <div className="fx fx-lightning" />}
      {has('snow') && <Particles kind="snow" />}
      {has('sand') && (
        <>
          <div className="fx fx-sand-haze" />
          <Particles kind="sand" />
        </>
      )}
      {has('embers') && (
        <>
          <div className="fx fx-embers-glow" />
          <Particles kind="ash" />
          <Particles kind="embers" />
        </>
      )}
      {playing && <Flash key={playing.n} kind={playing.kind} />}
    </div>
  );
}

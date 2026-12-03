import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Scene } from '../../core/table/types';

/** Número «aleatório» estável (os efeitos têm sempre o mesmo desenho para o mesmo disparo). */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const v = (vars: Record<string, string | number>) => vars as CSSProperties;

/** Quanto tempo cada efeito fica no mapa (ms). */
export const BURST_DURATION: Record<string, number> = { thunder: 1900, explosion: 2600, fight: 1100, magic: 3000, fire: 3200, frost: 3000, heal: 2600, poison: 3200 };

type Burst = NonNullable<Scene['burst']>;

function Ring({ r, color, delay = 0, width = 0.07, dur = 1.1 }: { r: number; color: string; delay?: number; width?: number; dur?: number }) {
  return <circle className="bx-ring" r={r} fill="none" stroke={color} strokeWidth={r * width} style={v({ '--delay': `${delay}s`, '--dur': `${dur}s` })} />;
}

function Sparks({ n, r, color, salt, len = 0.16, dur = 0.9, spread = 1 }: { n: number; r: number; color: string; salt: number; len?: number; dur?: number; spread?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + rnd(i, salt) * 0.5;
        const d = r * (0.7 + rnd(i, salt + 1) * 0.8) * spread;
        return (
          <line key={i} className="bx-spark" x1={0} y1={0} x2={Math.cos(a) * r * len} y2={Math.sin(a) * r * len} stroke={color} strokeWidth={Math.max(1.5, r * 0.035)} strokeLinecap="round"
            style={v({ '--dx': Math.cos(a) * d, '--dy': Math.sin(a) * d, '--dur': `${dur * (0.8 + rnd(i, salt + 2) * 0.4)}s`, '--delay': `${rnd(i, salt + 3) * 0.12}s` })} />
        );
      })}
    </>
  );
}

function Rising({ n, r, color, salt, size = 0.06, dur = 2, glyph }: { n: number; r: number; color: string; salt: number; size?: number; dur?: number; glyph?: 'plus' }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const x = (rnd(i, salt) - 0.5) * r * 1.6;
        const y0 = (rnd(i, salt + 1) - 0.2) * r * 0.5;
        const s = r * size * (0.6 + rnd(i, salt + 2) * 0.9);
        const style = v({ '--rise': -r * (0.9 + rnd(i, salt + 3) * 0.9), '--dur': `${dur * (0.7 + rnd(i, salt + 4) * 0.6)}s`, '--delay': `${rnd(i, salt + 5) * 0.7}s` });
        return glyph === 'plus' ? (
          <g key={i} transform={`translate(${x} ${y0})`}>
            <path className="bx-rise" d={`M ${-s} 0 H ${s} M 0 ${-s} V ${s}`} stroke={color} strokeWidth={s * 0.55} strokeLinecap="round" fill="none" style={style} />
          </g>
        ) : (
          <circle key={i} className="bx-rise" cx={x} cy={y0} r={s} fill={color} style={style} />
        );
      })}
    </>
  );
}

/** Relâmpago em zigue-zague, do alto do ecrã até ao ponto de impacto (origem em 0,0). */
function boltPath(r: number, salt: number, topOffset: number, segments = 8): string {
  const top = -r * 5;
  let d = `M ${topOffset} ${top}`;
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    d += ` L ${topOffset * (1 - t) + (rnd(i, salt) - 0.5) * r * 0.55} ${top * (1 - t)}`;
  }
  return `${d} L 0 0`;
}

function Fx({ kind, r }: { kind: string; r: number }) {
  switch (kind) {
    case 'explosion':
      return (
        <>
          <circle className="bx-scorch" r={r * 0.85} fill="url(#bx-scorch)" />
          <circle className="bx-pop" r={r * 1.25} fill="url(#bx-fire)" style={v({ '--dur': '1.1s' })} />
          <circle className="bx-pop" r={r * 0.5} fill="url(#bx-core)" style={v({ '--dur': '0.75s' })} />
          <Ring r={r} color="#ffb347" width={0.09} dur={1.0} />
          <Ring r={r * 1.15} color="#ff6a1f" delay={0.15} width={0.05} dur={1.3} />
          <Sparks n={16} r={r} color="#ffe08a" salt={3} />
          {Array.from({ length: 6 }, (_, i) => (
            <circle key={i} className="bx-smoke" cx={(rnd(i, 9) - 0.5) * r * 1.1} cy={(rnd(i, 10) - 0.5) * r * 0.7} r={r * (0.22 + rnd(i, 11) * 0.2)} fill="#3a3330" style={v({ '--rise': -r * (0.5 + rnd(i, 12) * 0.6), '--delay': `${0.25 + i * 0.08}s` })} />
          ))}
        </>
      );
    case 'thunder':
      return (
        <>
          <circle className="bx-pop" r={r * 1.2} fill="url(#bx-bolt)" style={v({ '--dur': '0.9s', '--delay': '0.12s' })} />
          <path className="bx-bolt wide" strokeWidth={r * 0.22} d={boltPath(r, 5, r * 0.5)} />
          <path className="bx-bolt" strokeWidth={r * 0.07} d={boltPath(r, 5, r * 0.5)} />
          <path className="bx-bolt thin" strokeWidth={r * 0.035} d={boltPath(r, 8, -r * 0.9, 6)} />
          <Ring r={r * 0.8} color="#cfe0ff" delay={0.12} dur={0.8} />
          <Sparks n={10} r={r} color="#e8f1ff" salt={7} len={0.1} dur={0.7} />
        </>
      );
    case 'fight':
      return (
        <>
          <polygon className="bx-star" points={Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; const rr = i % 2 ? r * 0.38 : r * 0.9; return `${Math.cos(a) * rr},${Math.sin(a) * rr}`; }).join(' ')} />
          <path className="bx-slash" d={`M ${-r * 0.8} ${-r * 0.7} L ${r * 0.8} ${r * 0.7}`} pathLength={100} />
          <path className="bx-slash s2" d={`M ${r * 0.8} ${-r * 0.7} L ${-r * 0.8} ${r * 0.7}`} pathLength={100} />
          <path className="bx-slash s3" d={`M 0 ${-r} L 0 ${r}`} pathLength={100} />
          <Sparks n={9} r={r} color="#ffd9a0" salt={2} len={0.12} dur={0.6} />
        </>
      );
    case 'magic':
      return (
        <>
          <circle className="bx-pop" r={r * 1.1} fill="url(#bx-arcane)" style={v({ '--dur': '3s', '--grow': 1 })} />
          <g className="bx-circle">
            <circle r={r} fill="none" stroke="#c9a8ff" strokeWidth={r * 0.035} />
            <circle r={r * 0.82} fill="none" stroke="#9fb4ff" strokeWidth={r * 0.02} strokeDasharray={`${r * 0.08} ${r * 0.08}`} />
            <polygon points={Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; return `${Math.cos(a) * r * 0.82},${Math.sin(a) * r * 0.82}`; }).join(' ')} fill="none" stroke="#e1d0ff" strokeWidth={r * 0.025} />
            <polygon points={Array.from({ length: 3 }, (_, i) => { const a = (i / 3) * Math.PI * 2 + Math.PI / 2; return `${Math.cos(a) * r * 0.82},${Math.sin(a) * r * 0.82}`; }).join(' ')} fill="none" stroke="#e1d0ff" strokeWidth={r * 0.025} />
          </g>
          <g className="bx-circle rev">
            <circle r={r * 0.5} fill="none" stroke="#b79cff" strokeWidth={r * 0.03} strokeDasharray={`${r * 0.2} ${r * 0.1}`} />
            {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return <circle key={i} cx={Math.cos(a) * r * 0.5} cy={Math.sin(a) * r * 0.5} r={r * 0.04} fill="#fff" />; })}
          </g>
          <Ring r={r} color="#b79cff" dur={1.4} />
          <Rising n={16} r={r} color="#e9ddff" salt={4} size={0.04} dur={2.2} />
        </>
      );
    case 'fire':
      return (
        <>
          <circle className="bx-scorch" r={r * 0.9} fill="url(#bx-fire)" style={v({ '--dur': '3.2s' })} />
          {Array.from({ length: 9 }, (_, i) => {
            const x = (rnd(i, 21) - 0.5) * r * 1.3;
            const h = r * (0.7 + rnd(i, 22) * 0.9);
            const w = r * (0.2 + rnd(i, 23) * 0.18);
            return (
              <path key={i} className="bx-flame" d={`M ${x - w} 0 C ${x - w} ${-h * 0.4}, ${x - w * 0.2} ${-h * 0.55}, ${x} ${-h} C ${x + w * 0.2} ${-h * 0.55}, ${x + w} ${-h * 0.4}, ${x + w} 0 C ${x + w} ${w * 0.9}, ${x - w} ${w * 0.9}, ${x - w} 0 Z`} fill={i % 3 === 0 ? '#ffd35a' : i % 3 === 1 ? '#ff8a2a' : '#ff4d1f'} style={v({ '--delay': `${rnd(i, 24) * 0.35}s`, '--flick': `${0.35 + rnd(i, 25) * 0.3}s` })} />
            );
          })}
          <Rising n={18} r={r} color="#ffb454" salt={6} size={0.03} dur={1.8} />
        </>
      );
    case 'frost':
      return (
        <>
          <circle className="bx-pop" r={r * 1.1} fill="url(#bx-ice)" style={v({ '--dur': '3s', '--grow': 1 })} />
          <Ring r={r} color="#bfeaff" dur={1.2} width={0.06} />
          {Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2 + rnd(i, 31) * 0.3;
            const len = r * (0.55 + rnd(i, 32) * 0.5);
            const w = r * 0.07;
            const nx = -Math.sin(a) * w;
            const ny = Math.cos(a) * w;
            return <polygon key={i} className="bx-crystal" points={`${nx},${ny} ${Math.cos(a) * len},${Math.sin(a) * len} ${-nx},${-ny}`} style={v({ '--delay': `${rnd(i, 33) * 0.25}s` })} />;
          })}
          <Rising n={14} r={r} color="#e6f7ff" salt={8} size={0.035} dur={2.4} />
        </>
      );
    case 'heal':
      return (
        <>
          <circle className="bx-pop" r={r} fill="url(#bx-heal)" style={v({ '--dur': '2.4s', '--grow': 1 })} />
          <Ring r={r * 0.7} color="#7dffa8" dur={1.2} width={0.06} />
          <Ring r={r} color="#d6ffe5" delay={0.3} dur={1.4} width={0.04} />
          <Rising n={12} r={r} color="#9dffc0" salt={11} size={0.09} dur={2.2} glyph="plus" />
          <Rising n={10} r={r} color="#fff6c2" salt={12} size={0.03} dur={2} />
        </>
      );
    case 'poison':
      return (
        <>
          {Array.from({ length: 7 }, (_, i) => (
            <circle key={i} className="bx-cloud" cx={(rnd(i, 41) - 0.5) * r * 1.2} cy={(rnd(i, 42) - 0.5) * r * 0.9} r={r * (0.35 + rnd(i, 43) * 0.3)} fill="url(#bx-poison)" style={v({ '--delay': `${i * 0.1}s`, '--rise': -r * 0.25 })} />
          ))}
          <Rising n={16} r={r} color="#c8ff7a" salt={13} size={0.05} dur={2.4} />
          <Ring r={r * 0.9} color="#8fe04a" delay={0.1} dur={1.5} width={0.04} />
        </>
      );
    default:
      return null;
  }
}

const GRADIENTS = (
  <defs>
    <radialGradient id="bx-fire"><stop offset="0" stopColor="#fff3c4" stopOpacity="0.95" /><stop offset="0.35" stopColor="#ffb347" stopOpacity="0.85" /><stop offset="0.7" stopColor="#ff5a1f" stopOpacity="0.45" /><stop offset="1" stopColor="#ff5a1f" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-core"><stop offset="0" stopColor="#fff" /><stop offset="0.5" stopColor="#ffe08a" /><stop offset="1" stopColor="#ff9a2e" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-scorch"><stop offset="0" stopColor="#120a06" stopOpacity="0.75" /><stop offset="0.7" stopColor="#120a06" stopOpacity="0.35" /><stop offset="1" stopColor="#120a06" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-bolt"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="0.4" stopColor="#9fc2ff" stopOpacity="0.55" /><stop offset="1" stopColor="#6c8cff" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-arcane"><stop offset="0" stopColor="#b79cff" stopOpacity="0.45" /><stop offset="0.7" stopColor="#7a5cff" stopOpacity="0.2" /><stop offset="1" stopColor="#7a5cff" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-ice"><stop offset="0" stopColor="#f2fbff" stopOpacity="0.65" /><stop offset="0.7" stopColor="#8fd8ff" stopOpacity="0.28" /><stop offset="1" stopColor="#8fd8ff" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-heal"><stop offset="0" stopColor="#d6ffe5" stopOpacity="0.7" /><stop offset="0.7" stopColor="#4fe08a" stopOpacity="0.28" /><stop offset="1" stopColor="#4fe08a" stopOpacity="0" /></radialGradient>
    <radialGradient id="bx-poison"><stop offset="0" stopColor="#b8ff5a" stopOpacity="0.6" /><stop offset="0.7" stopColor="#5fb82a" stopOpacity="0.32" /><stop offset="1" stopColor="#3f8a1a" stopOpacity="0" /></radialGradient>
  </defs>
);

/**
 * Efeito pontual desenhado NO mapa (no sítio escolhido pelo mestre), por isso acompanha o zoom e o arrastar.
 * Só enfeita: nunca apanha cliques. O disparo repete-se quando `scene.burst.n` muda; ao abrir a cena não repete o último.
 */
export function BurstFx({ scene, grid }: { scene: Scene; grid: number }) {
  const burst = scene.burst;
  const seen = useRef<{ scene: string; n: number }>({ scene: scene.id, n: burst?.n ?? 0 });
  const [playing, setPlaying] = useState<Burst | null>(null);

  useEffect(() => {
    if (seen.current.scene !== scene.id) {
      seen.current = { scene: scene.id, n: burst?.n ?? 0 };
      setPlaying(null);
      return;
    }
    if (burst && burst.n !== seen.current.n) {
      seen.current.n = burst.n;
      setPlaying(burst);
      const timer = window.setTimeout(() => setPlaying(null), BURST_DURATION[burst.kind] ?? 2500);
      return () => window.clearTimeout(timer);
    }
  }, [scene.id, burst?.n]); // eslint-disable-line

  if (!playing) return null;
  const r = Math.max(1, playing.size) * grid;
  return (
    <g className={`bx bx-${playing.kind}`} key={playing.n} transform={`translate(${playing.x} ${playing.y})`} pointerEvents="none" aria-hidden="true">
      {GRADIENTS}
      <Fx kind={playing.kind} r={r} />
    </g>
  );
}

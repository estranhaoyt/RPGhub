import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Scene, Token } from '../../core/table/types';
import { Icon } from '../shell/Icon';
import { BurstFx } from './BurstFx';
import { EffectsLayer } from './EffectsLayer';
import { clampView, fitView, initials, panBy, readableOn, snapToHalfGrid, tokenRadius, zoomAt, type View } from './geometry';

interface Props {
  scene: Scene | null;
  /** Quem pode mover o quê é decidido aqui só para a interface; o servidor volta a verificar tudo. */
  canMove(token: Token): boolean;
  onMove(tokenId: string, x: number, y: number, final: boolean): void;
  selectedId?: string | null;
  onSelect?(id: string | null): void;
  /** Duplo clique num token (abre a página do personagem). */
  onOpen?(id: string): void;
  /** Clique direito num token (menu de contexto do mestre). */
  onContext?(token: Token, clientX: number, clientY: number): void;
  /** O mestre vê os tokens escondidos (esbatidos); os jogadores nunca os recebem. */
  showHidden?: boolean;
  snap?: boolean;
  /** Ferramenta ativa: «ruler» mede distâncias (só no ecrã de quem mede, não é partilhado). */
  tool?: 'select' | 'ruler' | 'fog';
  /** Pincel do nevoeiro (só o mestre): descobre ou cobre células. */
  onFog?(cells: string[], reveal: boolean): void;
  /** «arrow»: carregar no token e puxar uma seta até ao destino (solta para mover). «free»: arrastar o token (só o mestre). */
  moveMode?: 'none' | 'arrow' | 'free';
  /** Token de quem joga agora (modo ronda): fica com um anel dourado. */
  turnTokenId?: string | null;
  /** Mensagem quando não há cena. */
  emptyText?: string;
  /** O mestre escolheu um efeito e vai clicar no mapa para o pôr: o clique não move nem seleciona nada. */
  placing?: { kind: string; size: number } | null;
  onPlace?(x: number, y: number): void;
}

const MOVE_INTERVAL_MS = 100; // no máximo 10 movimentos por segundo enviados ao servidor

interface Ruler {
  a: { x: number; y: number };
  b: { x: number; y: number };
}

/** Distância em casas, ao meio-passo mais próximo. */
/** Cor da barra pelo nome do recurso (vida, stamina, foco/mana…). */
export function barKind(label: string, index: number): 'life' | 'stamina' | 'focus' | 'other' {
  const l = label.toLowerCase();
  if (/vida|hp|sa[uú]de|vitalidade/.test(l)) return 'life';
  if (/stamina|vigor|energia|f[oô]lego|resist/.test(l)) return 'stamina';
  if (/foco|mana|magia|ki|concentra|esp[ií]rito/.test(l)) return 'focus';
  return (['life', 'stamina', 'focus'] as const)[index % 3] ?? 'other';
}

export const rulerSquares = (r: Ruler, grid: number): number => Math.round((Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) / grid) * 2) / 2;

const DRAG_START_PX = 6;

export function MapView({ scene, canMove, onMove, selectedId = null, onSelect, onOpen, onContext, showHidden = false, snap = true, tool = 'select', moveMode = 'none', turnTokenId = null, emptyText = 'Ainda não há nenhum mapa ativo.', placing = null, onPlace, onFog }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const gridId = useId();
  const [view, setView] = useState<View>(() => fitView(scene ?? { width: 1000, height: 700 }));
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [aiming, setAiming] = useState<{ id: string; x: number; y: number } | null>(null);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; last: number; arrow: boolean; cx: number; cy: number; started: boolean } | null>(null);
  const pan = useRef<{ cx: number; cy: number } | null>(null);
  const measuring = useRef(false);
  const brush = useRef<{ reveal: boolean; cells: Set<string> } | null>(null);
  const [brushCells, setBrushCells] = useState<{ reveal: boolean; cells: string[] } | null>(null);
  const bounds = scene ?? { width: 1000, height: 700 };

  useEffect(() => {
    setView(fitView(scene ?? { width: 1000, height: 700 }));
  }, [scene?.id, scene?.width, scene?.height]); // eslint-disable-line

  useEffect(() => {
    if (tool !== 'ruler') setRuler(null);
  }, [tool]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setRuler(null);
      if (drag.current?.arrow) drag.current = null; // cancela a seta sem mover
      setAiming(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toMap = useCallback((clientX: number, clientY: number) => {
    const el = svg.current;
    const matrix = el?.getScreenCTM();
    if (!el || !matrix) return { x: 0, y: 0 };
    const point = el.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const mapped = point.matrixTransform(matrix.inverse());
    return { x: mapped.x, y: mapped.y };
  }, []);

  // A roda do rato aproxima/afasta (precisa de um ouvinte "não passivo" para impedir o scroll da página).
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = toMap(event.clientX, event.clientY);
      setView((v) => zoomAt(v, event.deltaY < 0 ? 1.15 : 1 / 1.15, at.x, at.y, bounds));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [toMap, bounds.width, bounds.height, scene === null]); // eslint-disable-line

  const visible = useMemo(() => (scene ? scene.tokens.filter((t) => (showHidden ? !t.off : !t.hidden)) : []), [scene, showHidden]);

  const fogRects = useMemo(() => {
    const fog = scene?.fog;
    if (!scene || !fog?.on) return [] as Array<{ x: number; y: number; w: number; h: number }>;
    const done = new Set(fog.cells);
    const cols = Math.ceil(scene.width / fog.size);
    const rows = Math.ceil(scene.height / fog.size);
    const out: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (let r = 0; r < rows; r++) {
      let start = -1;
      for (let c = 0; c <= cols; c++) {
        const covered = c < cols && !done.has(`${c},${r}`);
        if (covered && start < 0) start = c;
        if (!covered && start >= 0) {
          out.push({ x: start * fog.size, y: r * fog.size, w: Math.min((c - start) * fog.size, scene.width - start * fog.size), h: Math.min(fog.size, scene.height - r * fog.size) });
          start = -1;
        }
      }
    }
    return out;
  }, [scene?.fog, scene?.width, scene?.height]); // eslint-disable-line

  if (!scene) {
    return (
      <div className="map-empty" role="status">
        <p>{emptyText}</p>
      </div>
    );
  }
  const grid = scene.grid.size;

  /** Os jogadores só chegam até ao círculo de movimento (o servidor volta a verificar). O mestre não tem limite. */
  const limited = (id: string, x: number, y: number) => {
    const token = scene.tokens.find((t) => t.id === id);
    if (showHidden || !token || token.reach === undefined) return { x, y };
    const o = token.origin ?? { x: token.x, y: token.y };
    const d = Math.hypot(x - o.x, y - o.y);
    return d <= token.reach || d === 0 ? { x, y } : { x: o.x + ((x - o.x) * token.reach) / d, y: o.y + ((y - o.y) * token.reach) / d };
  };

  const finish = (id: string, rawX: number, rawY: number, final: boolean) => {
    const bounded = limited(id, rawX, rawY);
    let px = snap && final ? snapToHalfGrid(bounded.x, grid) : bounded.x;
    let py = snap && final ? snapToHalfGrid(bounded.y, grid) : bounded.y;
    if (snap && final) {
      const again = limited(id, px, py); // alinhar à grelha não pode tirar o token do círculo
      if (again.x !== px || again.y !== py) {
        px = bounded.x;
        py = bounded.y;
      }
    }
    onMove(id, Math.min(scene.width, Math.max(0, px)), Math.min(scene.height, Math.max(0, py)), final);
    return { x: px, y: py };
  };

  const startDrag = (event: React.PointerEvent, token: Token) => {
    if (event.button !== 0) return; // o botão direito abre o menu de contexto
    event.stopPropagation();
    if (tool === 'ruler') {
      // Com a régua ativa o token é só um ponto do mapa: mede a partir dele, nunca o move nem o seleciona.
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      const at = toMap(event.clientX, event.clientY);
      measuring.current = true;
      setRuler({ a: at, b: at });
      return;
    }
    onSelect?.(token.id);
    // Sem modo de movimento ligado (B = seta, Shift+B = arrastar, só mestre) nada se move.
    if (!canMove(token) || moveMode === 'none' || (moveMode === 'free' && !showHidden)) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const at = toMap(event.clientX, event.clientY);
    // Os jogadores só movem puxando a seta; o mestre pode escolher arrastar o token livremente.
    // Arrastar o token move-o logo (sem atalho); só se move depois de o rato andar uns pixéis, por isso um clique só seleciona.
    const arrow = moveMode === 'arrow';
    drag.current = { id: token.id, dx: token.x - at.x, dy: token.y - at.y, last: 0, arrow, cx: event.clientX, cy: event.clientY, started: false };
    if (arrow) setAiming({ id: token.id, x: token.x, y: token.y });
  };

  const paintAt = (clientX: number, clientY: number) => {
    const fog = scene.fog;
    if (!brush.current || !fog) return;
    const at = toMap(clientX, clientY);
    const cx = Math.floor(at.x / fog.size);
    const cy = Math.floor(at.y / fog.size);
    let added = false;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x * fog.size >= scene.width || y * fog.size >= scene.height) continue;
        const k = `${x},${y}`;
        if (!brush.current.cells.has(k)) {
          brush.current.cells.add(k);
          added = true;
        }
      }
    }
    if (added) setBrushCells({ reveal: brush.current.reveal, cells: [...brush.current.cells] });
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (brush.current) return paintAt(event.clientX, event.clientY);
    if (placing) setAim(toMap(event.clientX, event.clientY));
    if (drag.current?.arrow) {
      const at = toMap(event.clientX, event.clientY);
      const target = limited(drag.current.id, Math.min(scene.width, Math.max(0, at.x)), Math.min(scene.height, Math.max(0, at.y)));
      setAiming({ id: drag.current.id, ...target });
    } else if (drag.current) {
      if (!drag.current.started) {
        if (Math.hypot(event.clientX - drag.current.cx, event.clientY - drag.current.cy) < DRAG_START_PX) return;
        drag.current.started = true;
      }
      const at = toMap(event.clientX, event.clientY);
      const { x, y } = limited(drag.current.id, at.x + drag.current.dx, at.y + drag.current.dy);
      setDragging({ id: drag.current.id, x, y });
      const now = Date.now();
      if (now - drag.current.last >= MOVE_INTERVAL_MS) {
        drag.current.last = now;
        finish(drag.current.id, x, y, false);
      }
    } else if (measuring.current) {
      const at = toMap(event.clientX, event.clientY);
      setRuler((r) => (r ? { a: r.a, b: at } : r));
    } else if (pan.current && svg.current) {
      const rect = svg.current.getBoundingClientRect();
      const scale = Math.max(view.w / rect.width, view.h / rect.height); // com "meet" a escala é igual nos dois eixos
      const dx = (pan.current.cx - event.clientX) * scale;
      const dy = (pan.current.cy - event.clientY) * scale;
      pan.current = { cx: event.clientX, cy: event.clientY };
      setView((v) => panBy(v, dx, dy, bounds));
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if (brush.current) {
      const { reveal, cells } = brush.current;
      brush.current = null;
      setBrushCells(null);
      if (cells.size && event.type !== 'pointercancel') onFog?.([...cells], reveal);
    }
    if (drag.current?.arrow) {
      const { id } = drag.current;
      drag.current = null;
      const token = scene.tokens.find((t) => t.id === id);
      const at = toMap(event.clientX, event.clientY);
      const target = limited(id, Math.min(scene.width, Math.max(0, at.x)), Math.min(scene.height, Math.max(0, at.y)));
      setAiming(null);
      // Um toque curto só seleciona: é preciso puxar a seta pelo menos um quarto de casa.
      if (token && event.type !== 'pointercancel' && Math.hypot(target.x - token.x, target.y - token.y) >= grid * 0.25) {
        const settled = finish(id, target.x, target.y, true);
        setDragging({ id, ...settled });
        setTimeout(() => setDragging(null), 0);
      }
    } else if (drag.current) {
      if (!drag.current.started || event.type === 'pointercancel') {
        drag.current = null; // foi só um clique: seleciona, não move
        setDragging(null);
        measuring.current = false;
        pan.current = null;
        return;
      }
      const at = toMap(event.clientX, event.clientY);
      const settled = finish(drag.current.id, at.x + drag.current.dx, at.y + drag.current.dy, true);
      setDragging({ id: drag.current.id, ...settled });
      drag.current = null;
      setTimeout(() => setDragging(null), 0); // o servidor confirma a posição final logo a seguir
    }
    measuring.current = false;
    pan.current = null;
  };

  const onKey = (event: React.KeyboardEvent, token: Token) => {
    const step = event.shiftKey ? grid * 3 : grid;
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = delta[event.key];
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect?.(token.id);
    }
    if (!move || !canMove(token) || tool === 'ruler' || moveMode === 'none') return;
    event.preventDefault();
    finish(token.id, token.x + move[0], token.y + move[1], true);
  };

  const zoomBy = (factor: number) => setView((v) => zoomAt(v, factor, v.x + v.w / 2, v.y + v.h / 2, bounds));
  const squares = ruler ? rulerSquares(ruler, grid) : 0;
  const unit = Math.max(8, grid * 0.12);

  return (
    <div className={`map-wrap${tool === 'ruler' ? ' ruling' : ''}${tool === 'fog' ? ' fogging' : ''}${placing ? ' placing' : ''}`}>
      <svg
        ref={svg}
        className="map"
        role="application"
        aria-label={`Mapa: ${scene.name}. Usa Tab para escolher um token e as setas para o mover.`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setAim(null)}
        onPointerDownCapture={(event) => {
          if (!placing || event.button !== 0) return;
          event.stopPropagation();
          event.preventDefault();
          const at = toMap(event.clientX, event.clientY);
          onPlace?.(Math.min(scene.width, Math.max(0, at.x)), Math.min(scene.height, Math.max(0, at.y)));
        }}
      >
        <rect
          x={0}
          y={0}
          width={scene.width}
          height={scene.height}
          className="map-board"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            onSelect?.(null);
            (event.currentTarget as Element).setPointerCapture(event.pointerId);
            if (tool === 'fog' && scene.fog?.on) {
              brush.current = { reveal: !event.shiftKey, cells: new Set() };
              paintAt(event.clientX, event.clientY);
            } else if (tool === 'ruler') {
              const at = toMap(event.clientX, event.clientY);
              measuring.current = true;
              setRuler({ a: at, b: at });
            } else pan.current = { cx: event.clientX, cy: event.clientY };
          }}
        />
        {scene.image && <image href={`/maps/${scene.image.asset}`} x={0} y={0} width={scene.width} height={scene.height} preserveAspectRatio="none" pointerEvents="none" />}
        {(scene.layers ?? []).filter((l) => l.visible || showHidden).map((l) => (
          <image key={l.id} href={`/maps/${l.asset}`} x={l.x} y={l.y} width={l.width} height={l.height} preserveAspectRatio="none" opacity={l.visible ? l.opacity : Math.min(0.25, l.opacity)} pointerEvents="none" />
        ))}
        {scene.grid.show && (
          <>
            <defs>
              <pattern id={gridId} width={grid} height={grid} patternUnits="userSpaceOnUse">
                <path d={`M ${grid} 0 H 0 V ${grid}`} fill="none" className="map-grid" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              </pattern>
            </defs>
            <rect x={0} y={0} width={scene.width} height={scene.height} fill={`url(#${gridId})`} pointerEvents="none" />
          </>
        )}
        {fogRects.length > 0 && (
          <g className={`fog${showHidden ? ' fog-gm' : ''}`} pointerEvents="none">
            {fogRects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}
          </g>
        )}
        {brushCells && scene.fog && (
          <g className={`fog-brush${brushCells.reveal ? '' : ' cover'}`} pointerEvents="none">
            {brushCells.cells.map((k) => {
              const [cx, cy] = k.split(',').map(Number) as [number, number];
              return <rect key={k} x={cx * scene.fog!.size} y={cy * scene.fog!.size} width={scene.fog!.size} height={scene.fog!.size} />;
            })}
          </g>
        )}
        {visible.map((token) => {
          if (token.reach === undefined || token.reach <= 0) return null;
          const active = dragging?.id === token.id || aiming?.id === token.id || selectedId === token.id || (!showHidden && canMove(token));
          if (!active) return null;
          const o = token.origin ?? { x: token.x, y: token.y };
          const live = dragging?.id === token.id ? dragging : aiming?.id === token.id ? aiming : token;
          const used = Math.round((Math.hypot(live.x - o.x, live.y - o.y) / grid) * 2) / 2;
          const total = Math.round((token.reach / grid) * 2) / 2;
          return (
            <g key={`reach-${token.id}`} className="reach" pointerEvents="none">
              <circle className="reach-ring" cx={o.x} cy={o.y} r={token.reach} />
              <circle className="reach-origin" cx={o.x} cy={o.y} r={Math.max(3, grid * 0.07)} />
              {(dragging?.id === token.id || aiming?.id === token.id || selectedId === token.id) && (
                <text className="reach-label" x={live.x} y={live.y - token.size * grid * 0.5 - grid * 0.55} fontSize={grid * 0.3} textAnchor="middle">
                  {used} / {total} {total === 1 ? 'casa' : 'casas'}
                </text>
              )}
            </g>
          );
        })}
        {aiming && (() => {
          const from = scene.tokens.find((t) => t.id === aiming.id);
          if (!from) return null;
          const len = Math.hypot(aiming.x - from.x, aiming.y - from.y);
          if (len < grid * 0.12) return null;
          const ux = (aiming.x - from.x) / len;
          const uy = (aiming.y - from.y) / len;
          const head = Math.min(grid * 0.42, len * 0.6);
          const bx = aiming.x - ux * head;
          const by = aiming.y - uy * head;
          const w = head * 0.5;
          const casas = Math.round((len / grid) * 2) / 2;
          const r0 = tokenRadius(from.size, grid);
          return (
            <g className="aim-arrow" pointerEvents="none">
              <circle className="aim-ghost" cx={aiming.x} cy={aiming.y} r={r0} fill={from.color} />
              <line x1={from.x + ux * r0} y1={from.y + uy * r0} x2={bx} y2={by} strokeWidth={Math.max(3, grid * 0.09)} />
              <polygon points={`${aiming.x},${aiming.y} ${bx - uy * w},${by + ux * w} ${bx + uy * w},${by - ux * w}`} />
              <text x={(from.x + aiming.x) / 2 - uy * grid * 0.45} y={(from.y + aiming.y) / 2 + ux * grid * 0.45} fontSize={grid * 0.34} textAnchor="middle">
                {casas} {casas === 1 ? 'casa' : 'casas'}
              </text>
            </g>
          );
        })()}
        {visible.map((token) => {
          const live = dragging?.id === token.id ? dragging : token;
          const r = tokenRadius(token.size, grid);
          const movable = canMove(token);
          const lifted = dragging?.id === token.id;
          return (
            <g
              key={token.id}
              transform={`translate(${live.x} ${live.y})`}
              className={`token${movable ? ' movable' : ''}${selectedId === token.id ? ' selected' : ''}${turnTokenId === token.id ? ' turn' : ''}${token.hidden ? ' hidden-token' : ''}${lifted ? ' lifted' : ''}`}
              tabIndex={0}
              role="img"
              aria-label={`${token.name}${token.hidden ? ' (escondido aos jogadores)' : ''}${movable ? ', podes mover' : ''}`}
              onPointerDown={(event) => startDrag(event, token)}
              onDoubleClick={() => tool === 'select' && onOpen?.(token.id)}
              onKeyDown={(event) => onKey(event, token)}
              onContextMenu={(event) => {
                if (!onContext) return;
                event.preventDefault();
                onSelect?.(token.id);
                onContext(token, event.clientX, event.clientY);
              }}
            >
              <ellipse className="token-shadow" cx={0} cy={r * 0.18} rx={r * (lifted ? 1.12 : 1)} ry={r * (lifted ? 0.5 : 0.35)} />
              <g className="token-lift">
                {token.shape === 'figure' && token.image ? (
                  <>
                    <ellipse className="figure-base" cx={0} cy={r * 0.5} rx={r * 0.95} ry={r * 0.34} fill={token.color} />
                    <image href={`/maps/${token.image}`} x={-r * 1.35} y={-r * 2.4} width={r * 2.7} height={r * 3} preserveAspectRatio="xMidYMax meet" pointerEvents="none" />
                    <rect x={-r * 0.9} y={-r * 2.2} width={r * 1.8} height={r * 2.7} fill="transparent" />
                  </>
                ) : (
                  <circle r={r + 5} className="token-ring" />
                )}
                {token.shape === 'figure' && token.image ? null : <circle r={r} fill={token.color} className="token-body" />}
                {token.shape === 'figure' && token.image ? null : token.image ? (
                  <>
                    <clipPath id={`${gridId}-c-${token.id}`}>
                      <circle r={r * 0.92} />
                    </clipPath>
                    <image href={`/maps/${token.image}`} x={-r} y={-r} width={r * 2} height={r * 2} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${gridId}-c-${token.id})`} pointerEvents="none" />
                  </>
                ) : (
                  <>
                    <circle r={r * 0.78} className="token-inner" />
                    <text className="token-initials" fill={readableOn(token.color)} fontSize={r * 0.8} textAnchor="middle" dominantBaseline="central">
                      {initials(token.name)}
                    </text>
                  </>
                )}
              </g>
              <text className="token-name" y={r + grid * 0.3} fontSize={grid * 0.27} textAnchor="middle">
                {/* Nomes compridos ficam cortados para não se sobreporem aos dos tokens vizinhos. */}
                {token.name.length > Math.max(9, Math.round(token.size * 10)) ? `${token.name.slice(0, Math.max(9, Math.round(token.size * 10)) - 1).trimEnd()}…` : token.name}
                <title>{token.name}</title>
              </text>
              {token.bars && token.showBars !== false &&
                token.bars.map((bar, i) => {
                  const w = Math.max(grid * 0.9, r * 2.1);
                  const h = Math.max(5, grid * 0.1);
                  const y = r + grid * 0.46 + i * (h + 3);
                  const pct = Math.max(0, Math.min(1, bar.current / bar.max));
                  return (
                    <g key={bar.label} className={`token-bar bar-${barKind(bar.label, i)}`} pointerEvents="none">
                      <title>{`${bar.label}: ${bar.current}/${bar.max}`}</title>
                      <rect x={-w / 2} y={y} width={w} height={h} rx={h / 2} className="bar-bg" />
                      <rect x={-w / 2} y={y} width={w * pct} height={h} rx={h / 2} className={`bar-fill${pct <= 0.25 ? ' low' : ''}`} />
                    </g>
                  );
                })}
              {token.hidden && (
                <text className="token-flag" y={-r - grid * 0.12} fontSize={grid * 0.22} textAnchor="middle">
                  escondido
                </text>
              )}
            </g>
          );
        })}
        {ruler && squares > 0 && (
          <g className="ruler" pointerEvents="none">
            <line x1={ruler.a.x} y1={ruler.a.y} x2={ruler.b.x} y2={ruler.b.y} strokeWidth={unit * 0.6} />
            <circle cx={ruler.a.x} cy={ruler.a.y} r={unit} />
            <circle cx={ruler.b.x} cy={ruler.b.y} r={unit} />
            <text x={(ruler.a.x + ruler.b.x) / 2} y={(ruler.a.y + ruler.b.y) / 2 - unit * 1.8} fontSize={grid * 0.34} textAnchor="middle">
              {squares} {squares === 1 ? 'casa' : 'casas'}
            </text>
          </g>
        )}
        <BurstFx scene={scene} grid={grid} />
        {placing && aim && (
          <g className="fx-aim" pointerEvents="none" transform={`translate(${aim.x} ${aim.y})`}>
            <circle r={placing.size * grid} />
            <path d={`M ${-grid * 0.25} 0 H ${grid * 0.25} M 0 ${-grid * 0.25} V ${grid * 0.25}`} />
          </g>
        )}
      </svg>
      <EffectsLayer scene={scene} />
      <div className="map-tools" role="group" aria-label="Zoom do mapa">
        <button type="button" className="tool-btn" aria-label="Aproximar" title="Aproximar (roda do rato)" onClick={() => zoomBy(1.3)}>
          <Icon name="plus" />
        </button>
        <button type="button" className="tool-btn" aria-label="Afastar" title="Afastar" onClick={() => zoomBy(1 / 1.3)}>
          <Icon name="minus" />
        </button>
        <button type="button" className="tool-btn" aria-label="Ver o mapa todo" title="Ver o mapa todo" onClick={() => setView(clampView(fitView(scene), scene))}>
          <Icon name="fit" />
        </button>
      </div>
    </div>
  );
}

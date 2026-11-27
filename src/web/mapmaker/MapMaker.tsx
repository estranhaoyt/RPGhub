// Criador de mapas (2D e 3D sobre os mesmos dados). Vive no menu principal, fora de campanhas e sistemas.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OBJECTS, SIZE_PRESETS, TERRAINS, objectDef, terrainByCode } from '../../core/mapmaker/catalog';
import { emptyHistory, pushHistory, redo, undo, type History } from '../../core/mapmaker/history';
import {
  adjustHeight, addObject, createMap, findObjectAt, floodFill, moveObject, paintRoad, paintTerrain, parseMapProjectText, removeObject, removeObjectsNear,
  resizeMap, scatterObjects, serializeMapProject, smoothHeight, summarizeMap, updateObject, duplicateMap, type MapProject, type MapSummary, type Pt,
} from '../../core/mapmaker/model';
import { mapApi } from '../api/client';
import { Icon } from '../shell/Icon';
import { useApp } from '../state/app';
import { View3D, type StrokePhase } from './View3D';
import { drawGrid, drawObjects, drawTerrain, renderMapCanvas } from './render2d';

type Tool = 'brush' | 'fill' | 'raise' | 'lower' | 'smooth' | 'road' | 'object' | 'scatter' | 'select' | 'erase';

const TOOLS: Array<{ id: Tool; name: string; key: string; hint: string }> = [
  { id: 'brush', name: 'Pincel de terreno', key: 'P', hint: 'Pinta relva, areia, pedra, água…' },
  { id: 'road', name: 'Estrada', key: 'E', hint: 'Arrasta para traçar uma estrada com a largura escolhida.' },
  { id: 'fill', name: 'Balde', key: 'G', hint: 'Enche a zona contínua do mesmo terreno.' },
  { id: 'raise', name: 'Subir terreno', key: 'U', hint: 'Cria colinas (visível no 3D e no sombreado 2D).' },
  { id: 'lower', name: 'Baixar terreno', key: 'J', hint: 'Cria vales e leitos de rio.' },
  { id: 'smooth', name: 'Suavizar', key: 'S', hint: 'Alisa o relevo.' },
  { id: 'object', name: 'Colocar objeto', key: 'O', hint: 'Árvores, pedras, tendas…' },
  { id: 'scatter', name: 'Espalhar objetos', key: 'F', hint: 'Cria florestas e campos de pedras de uma vez.' },
  { id: 'select', name: 'Selecionar / mover', key: 'V', hint: 'Clica num objeto para o mover; R roda, Delete apaga.' },
  { id: 'erase', name: 'Apagar objetos', key: 'X', hint: 'Apaga objetos dentro do pincel.' },
];

const ICON: Record<Tool, string> = { brush: '🖌', road: '🛣', fill: '🪣', raise: '⛰', lower: '🕳', smooth: '〰', object: '🌲', scatter: '🌳', select: '✥', erase: '🧽' };

const toast = (tone: 'success' | 'error' | 'info', text: string) => useApp.getState().toast(tone, text);

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const fileName = (name: string) => name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'mapa';

// --------------------------------------------------------------------------------------------
// Biblioteca

function Thumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    void mapApi.get(id).then((p) => {
      if (!alive || !p || !ref.current) return;
      const c = renderMapCanvas(p, Math.max(2, Math.floor(160 / Math.max(p.width, p.height))));
      ref.current.width = c.width;
      ref.current.height = c.height;
      ref.current.getContext('2d')?.drawImage(c, 0, 0);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);
  return <canvas ref={ref} className="mm-thumb" aria-hidden />;
}

function NewMapDialog({ onCreate, onClose }: { onCreate: (p: MapProject) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<string>('medium');
  const [w, setW] = useState(50);
  const [h, setH] = useState(35);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [terrain, setTerrain] = useState(0);
  const choose = (id: string) => {
    setPreset(id);
    const s = SIZE_PRESETS.find((x) => x.id === id);
    if (s) { setW(s.width); setH(s.height); }
  };
  return (
    <div className="mm-modal" role="dialog" aria-modal="true" aria-label="Novo mapa">
      <form className="mm-dialog" onSubmit={(e) => { e.preventDefault(); onCreate(createMap({ name, width: w, height: h, mode, terrain })); }}>
        <h2>Novo mapa</h2>
        <label>Nome<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Floresta de Ébano" /></label>
        <div className="mm-row">
          {SIZE_PRESETS.map((s) => (
            <button type="button" key={s.id} className={preset === s.id ? 'on' : ''} onClick={() => choose(s.id)}>{s.name}<small>{s.width}×{s.height}</small></button>
          ))}
          <button type="button" className={preset === 'custom' ? 'on' : ''} onClick={() => setPreset('custom')}>Personalizado</button>
        </div>
        {preset === 'custom' && (
          <div className="mm-row">
            <label>Largura (casas)<input type="number" min={8} max={200} value={w} onChange={(e) => setW(Number(e.target.value))} /></label>
            <label>Altura (casas)<input type="number" min={8} max={200} value={h} onChange={(e) => setH(Number(e.target.value))} /></label>
          </div>
        )}
        <label>Terreno inicial
          <select value={terrain} onChange={(e) => setTerrain(Number(e.target.value))}>{TERRAINS.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</select>
        </label>
        <div className="mm-row">
          <button type="button" className={mode === '2d' ? 'on' : ''} onClick={() => setMode('2d')}>Vista 2D</button>
          <button type="button" className={mode === '3d' ? 'on' : ''} onClick={() => setMode('3d')}>Vista 3D</button>
        </div>
        <p className="mm-note">Os dados são os mesmos: podes alternar entre 2D e 3D a qualquer momento.</p>
        <div className="mm-actions">
          <button type="button" className="button-outline" onClick={onClose}>Cancelar</button>
          <button type="submit" className="button-solid">Criar</button>
        </div>
      </form>
    </div>
  );
}

function Library({ onOpen, onNew, onExit }: { onOpen: (p: MapProject) => void; onNew: () => void; onExit: () => void }) {
  const [maps, setMaps] = useState<MapSummary[] | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    mapApi.list().then((r) => setMaps(r.maps)).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const open = async (id: string) => {
    try {
      const p = await mapApi.get(id);
      if (p) onOpen(p);
    } catch (e) { toast('error', (e as Error).message); }
  };
  const importJson = async (file: File) => {
    const p = parseMapProjectText(await file.text());
    if (!p) return toast('error', 'Esse ficheiro não é um mapa válido.');
    onOpen(duplicateMap(p, p.name));
  };

  return (
    <div className="mm-page">
      <header className="mm-head">
        <button type="button" className="button-outline" onClick={onExit}><Icon name="arrowLeft" size={15} /> Menu principal</button>
        <div><p className="section-kicker">CRIADOR DE MAPAS</p><h1>Mapas</h1></div>
        <div className="mm-head-actions">
          <button type="button" className="button-outline" onClick={() => input.current?.click()}><Icon name="folder" size={15} /> Importar .json</button>
          <button type="button" className="button-solid" onClick={onNew}><Icon name="plus" size={16} /> Novo mapa</button>
          <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f); }} />
        </div>
      </header>
      {error && <p className="mm-error">{error}</p>}
      {maps && maps.length === 0 && <div className="mm-empty"><strong>Ainda não tens mapas.</strong><span>Cria o primeiro: relva, árvores, rios, estradas… em 2D ou em 3D.</span></div>}
      <ul className="mm-grid">
        {(maps ?? []).map((m) => (
          <li key={m.id} className="mm-card">
            <button type="button" className="mm-card-open" onClick={() => void open(m.id)}>
              <Thumb id={m.id} />
              <strong>{m.name}</strong>
              <span>{m.width}×{m.height} casas · {m.mode.toUpperCase()}</span>
            </button>
            <div className="mm-card-actions">
              <button type="button" className="button-outline" onClick={async () => { const p = await mapApi.get(m.id); if (p) { await mapApi.put(duplicateMap(p, `${p.name} (cópia)`)); load(); } }}>Duplicar</button>
              <button type="button" className="button-outline" onClick={() => { if (window.confirm(`Eliminar o mapa «${m.name}»?`)) void mapApi.remove(m.id).then(load); }}>Eliminar</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --------------------------------------------------------------------------------------------
// Editor

function Editor({ initial, onExit }: { initial: MapProject; onExit: () => void }) {
  const [project, setProject] = useState(initial);
  const [history, setHistory] = useState<History<MapProject>>(emptyHistory);
  const [saved, setSaved] = useState<string>(() => (initial.createdAt === initial.updatedAt && initial.objects.length === 0 ? '' : serializeMapProject(initial)));
  const [view, setView] = useState<'2d' | '3d'>(initial.mode);
  const [tool, setTool] = useState<Tool>('brush');
  const [terrain, setTerrain] = useState(0);
  const [radius, setRadius] = useState(1);
  const [round, setRound] = useState(true);
  const [roadWidth, setRoadWidth] = useState(2);
  const [objType, setObjType] = useState('tree');
  const [density, setDensity] = useState(0.25);
  const [selected, setSelected] = useState<string | null>(null);
  const [grid, setGrid] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<Pt | null>(null);

  useEffect(() => { if (tool === 'road') setTerrain((t) => (terrainByCode(t).road ? t : 9)); }, [tool]);
  const ref = useRef(project);
  ref.current = project;
  const dirty = useMemo(() => serializeMapProject(project) !== saved, [project, saved]);
  const stroke = useRef<{ base: MapProject; pts: Pt[]; last: Pt; moved: boolean } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bg = useRef<{ key: unknown; canvas: HTMLCanvasElement; ppc: number } | null>(null);
  const dragging = useRef(false);

  const ppc = Math.max(6, Math.min(16, Math.floor(1800 / Math.max(project.width, project.height))));

  // --- guardar -------------------------------------------------------------------------------
  const save = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    try {
      const next = { ...ref.current, mode: view };
      const back = await mapApi.put(next);
      if (back) setSaved(serializeMapProject(back));
      toast('success', 'Mapa guardado.');
      return true;
    } catch (e) {
      toast('error', (e as Error).message);
      return false;
    } finally { setBusy(false); }
  }, [view]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // --- desfazer/refazer ----------------------------------------------------------------------
  const commit = (next: MapProject) => { if (next !== ref.current) setProject(next); };
  const doUndo = () => { const r = undo(history, ref.current); if (r) { setHistory(r.history); setProject(r.value); setSelected(null); } };
  const doRedo = () => { const r = redo(history, ref.current); if (r) { setHistory(r.history); setProject(r.value); } };
  const record = (before: MapProject) => setHistory((h) => pushHistory(h, before));

  // --- ferramentas (partilhadas pelo 2D e pelo 3D) -------------------------------------------
  const strokeAt = useCallback((pt: Pt, phase: StrokePhase) => {
    const cur = ref.current;
    const cx = Math.min(cur.width - 1, Math.max(0, Math.floor(pt.x)));
    const cy = Math.min(cur.height - 1, Math.max(0, Math.floor(pt.y)));
    const shape = round ? 'round' : 'square';
    if (phase === 'down') {
      stroke.current = { base: cur, pts: [pt], last: pt, moved: false };
      setSelected((s) => (tool === 'select' ? null : s));
      if (tool === 'brush') commit(paintTerrain(cur, cx, cy, terrain, radius, shape));
      else if (tool === 'fill') commit(floodFill(cur, cx, cy, terrain));
      else if (tool === 'raise') commit(adjustHeight(cur, cx, cy, 0.5, radius, shape));
      else if (tool === 'lower') commit(adjustHeight(cur, cx, cy, -0.5, radius, shape));
      else if (tool === 'smooth') commit(smoothHeight(cur, cx, cy, radius, shape));
      else if (tool === 'object') commit(addObject(cur, { type: objType, x: Math.round(pt.x * 4) / 4, y: Math.round(pt.y * 4) / 4, rot: Math.floor(Math.random() * 360), scale: 0.85 + Math.random() * 0.3 }));
      else if (tool === 'scatter') commit(scatterObjects(cur, pt.x, pt.y, radius + 0.5, objType, density));
      else if (tool === 'erase') commit(removeObjectsNear(cur, pt.x, pt.y, radius + 0.5));
      else if (tool === 'select') {
        const hit = findObjectAt(cur, pt.x, pt.y);
        if (hit) setSelected(hit.id);
        else stroke.current = null;
      } else if (tool === 'road') commit(paintRoad(cur, [pt], terrain, roadWidth));
      return;
    }
    const s = stroke.current;
    if (!s) return;
    if (phase === 'up') {
      if (ref.current !== s.base) record(s.base);
      stroke.current = null;
      dragging.current = false;
      bg.current = null;
      setProject((p) => ({ ...p }));
      return;
    }
    dragging.current = true;
    const dist = Math.hypot(pt.x - s.last.x, pt.y - s.last.y);
    if (tool === 'road') {
      if (dist < 0.4) return;
      s.pts.push(pt);
      s.last = pt;
      commit(paintRoad(s.base, s.pts, terrain, roadWidth));
    } else if (tool === 'brush') {
      let p = ref.current;
      const steps = Math.max(1, Math.ceil(dist / 0.5));
      for (let k = 1; k <= steps; k++) {
        const x = s.last.x + ((pt.x - s.last.x) * k) / steps;
        const y = s.last.y + ((pt.y - s.last.y) * k) / steps;
        p = paintTerrain(p, Math.min(p.width - 1, Math.max(0, Math.floor(x))), Math.min(p.height - 1, Math.max(0, Math.floor(y))), terrain, radius, shape);
      }
      s.last = pt;
      commit(p);
    } else if (tool === 'raise' || tool === 'lower' || tool === 'smooth') {
      if (dist < 0.5) return;
      s.last = pt;
      commit(tool === 'smooth' ? smoothHeight(ref.current, cx, cy, radius, shape) : adjustHeight(ref.current, cx, cy, tool === 'raise' ? 0.35 : -0.35, radius, shape));
    } else if (tool === 'scatter') {
      if (dist < Math.max(1, radius)) return;
      s.last = pt;
      commit(scatterObjects(ref.current, pt.x, pt.y, radius + 0.5, objType, density));
    } else if (tool === 'erase') {
      s.last = pt;
      commit(removeObjectsNear(ref.current, pt.x, pt.y, radius + 0.5));
    } else if (tool === 'select') {
      setSelected((id) => {
        if (id) commit(moveObject(ref.current, id, pt.x, pt.y));
        return id;
      });
    }
  }, [tool, terrain, radius, round, roadWidth, objType, density]);

  // --- desenho 2D ----------------------------------------------------------------------------
  useEffect(() => {
    if (view !== '2d') return;
    const c = canvas.current;
    if (!c) return;
    const id = requestAnimationFrame(() => {
      const w = project.width * ppc;
      const h = project.height * ppc;
      if (c.width !== w) c.width = w;
      if (c.height !== h) c.height = h;
      const ctx = c.getContext('2d')!;
      const key = [project.ground, project.elevation, project.width, project.height];
      const stale = !bg.current || bg.current.key === undefined || (bg.current.key as unknown[]).some((v, i) => v !== key[i]);
      if (stale) {
        const lo = dragging.current ? Math.max(3, Math.floor(ppc / 3)) : ppc;
        const off = document.createElement('canvas');
        off.width = project.width * lo;
        off.height = project.height * lo;
        drawTerrain(off.getContext('2d')!, project, lo);
        bg.current = { key, canvas: off, ppc: lo };
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bg.current!.canvas, 0, 0, w, h);
      drawObjects(ctx, project, ppc, selected);
      if (grid) drawGrid(ctx, project, ppc);
      if (hover && (tool === 'brush' || tool === 'raise' || tool === 'lower' || tool === 'smooth' || tool === 'scatter' || tool === 'erase' || tool === 'road')) {
        const r = tool === 'road' ? roadWidth / 2 : radius + 0.5;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        if (round || tool === 'road') ctx.arc(hover.x * ppc, hover.y * ppc, Math.max(r * ppc, ppc * 0.5), 0, 7);
        else ctx.rect((Math.floor(hover.x) - radius) * ppc, (Math.floor(hover.y) - radius) * ppc, (radius * 2 + 1) * ppc, (radius * 2 + 1) * ppc);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [project, view, selected, grid, hover, ppc, tool, radius, round, roadWidth]);

  const toPt = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * project.width, y: ((e.clientY - r.top) / r.height) * project.height };
  };

  // --- teclado -------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); void save(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'delete' || k === 'backspace') {
        if (selected) { record(ref.current); commit(removeObject(ref.current, selected)); setSelected(null); }
        return;
      }
      if (k === 'r' && selected) {
        const o = ref.current.objects.find((x) => x.id === selected);
        if (o) { record(ref.current); commit(updateObject(ref.current, selected, { rot: (o.rot + (e.shiftKey ? -15 : 15) + 360) % 360 })); }
        return;
      }
      const hit = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (hit) setTool(hit.id);
      if (k === '[') setRadius((r) => Math.max(0, r - 1));
      if (k === ']') setRadius((r) => Math.min(12, r + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const leave = async () => {
    if (dirty && !window.confirm('Tens alterações por guardar. Sair e perdê-las?')) return;
    onExit();
  };

  const sel = selected ? project.objects.find((o) => o.id === selected) : undefined;
  const needsTerrain = tool === 'brush' || tool === 'fill' || tool === 'road';
  const needsObject = tool === 'object' || tool === 'scatter';
  const needsRadius = !['fill', 'object', 'select', 'road'].includes(tool);
  const roads = TERRAINS.filter((t) => t.road);

  return (
    <div className="mm-editor">
      <header className="mm-bar">
        <button type="button" className="button-outline" onClick={() => void leave()}><Icon name="arrowLeft" size={15} /> Mapas</button>
        <input className="mm-name" aria-label="Nome do mapa" value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} />
        <div className="mm-seg" role="group" aria-label="Vista">
          <button type="button" className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}>2D</button>
          <button type="button" className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>3D</button>
        </div>
        <button type="button" className="button-outline" disabled={history.past.length === 0} onClick={doUndo} title="Desfazer (Ctrl+Z)">Desfazer</button>
        <button type="button" className="button-outline" disabled={history.future.length === 0} onClick={doRedo} title="Refazer (Ctrl+Y)">Refazer</button>
        <label className="mm-check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Grelha</label>
        {view === '2d' && (
          <label className="mm-zoom">Zoom <input type="range" min={0.25} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
        )}
        <span className="mm-spacer" />
        <button type="button" className="button-outline" onClick={() => {
          const c = renderMapCanvas(project, Math.max(4, Math.min(project.cell, Math.floor(4096 / Math.max(project.width, project.height)))), grid);
          c.toBlob((b) => b && download(`${fileName(project.name)}.png`, b), 'image/png');
        }}>Exportar PNG</button>
        <button type="button" className="button-outline" onClick={() => download(`${fileName(project.name)}.mapa.json`, new Blob([serializeMapProject(project)], { type: 'application/json' }))}>Exportar .json</button>
        <button type="button" className="button-solid" disabled={busy || !dirty} onClick={() => void save()}>{dirty ? 'Guardar' : 'Guardado'}</button>
      </header>

      <div className="mm-body">
        <aside className="mm-tools" aria-label="Ferramentas">
          <div className="mm-toolgrid">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" className={tool === t.id ? 'on' : ''} title={`${t.name} (${t.key}) — ${t.hint}`} aria-label={t.name} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
                <span aria-hidden>{ICON[t.id]}</span><small>{t.name}</small>
              </button>
            ))}
          </div>
          <p className="mm-hint">{TOOLS.find((t) => t.id === tool)?.hint}</p>
          {needsRadius && (
            <label>Tamanho do pincel: {radius * 2 + 1}
              <input type="range" min={0} max={12} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
            </label>
          )}
          {needsRadius && tool !== 'scatter' && tool !== 'erase' && (
            <label className="mm-check"><input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} /> Pincel redondo</label>
          )}
          {tool === 'road' && (
            <label>Largura: {roadWidth}<input type="range" min={1} max={8} value={roadWidth} onChange={(e) => setRoadWidth(Number(e.target.value))} /></label>
          )}
          {tool === 'scatter' && (
            <label>Densidade<input type="range" min={0.05} max={1} step={0.05} value={density} onChange={(e) => setDensity(Number(e.target.value))} /></label>
          )}
          {needsTerrain && (
            <div className="mm-palette" role="listbox" aria-label="Terreno">
              {(tool === 'road' ? roads : TERRAINS).map((t) => (
                <button key={t.code} type="button" role="option" aria-selected={terrain === t.code} className={terrain === t.code ? 'on' : ''} onClick={() => setTerrain(t.code)}>
                  <i style={{ background: t.color }} />{t.name}
                </button>
              ))}
            </div>
          )}
          {needsObject && (
            <div className="mm-palette" role="listbox" aria-label="Objeto">
              {OBJECTS.map((o) => (
                <button key={o.id} type="button" role="option" aria-selected={objType === o.id} className={objType === o.id ? 'on' : ''} onClick={() => setObjType(o.id)}>{o.name}</button>
              ))}
            </div>
          )}
          {tool === 'select' && sel && (
            <div className="mm-sel">
              <strong>{objectDef(sel.type)?.name ?? sel.type}</strong>
              <label>Rotação: {Math.round(sel.rot)}°<input type="range" min={0} max={359} value={sel.rot} onChange={(e) => commit(updateObject(project, sel.id, { rot: Number(e.target.value) }))} onPointerDown={() => record(project)} /></label>
              <label>Escala: {sel.scale.toFixed(2)}<input type="range" min={0.3} max={3} step={0.05} value={sel.scale} onChange={(e) => commit(updateObject(project, sel.id, { scale: Number(e.target.value) }))} onPointerDown={() => record(project)} /></label>
              <button type="button" className="button-outline" onClick={() => { record(project); commit(removeObject(project, sel.id)); setSelected(null); }}>Apagar objeto</button>
            </div>
          )}
          <details className="mm-size">
            <summary>Tamanho do mapa ({project.width}×{project.height})</summary>
            <ResizeForm project={project} onApply={(w, h) => { record(project); commit(resizeMap(project, w, h)); bg.current = null; }} />
          </details>
        </aside>

        <main className="mm-stage" ref={wrap}>
          {view === '2d' && (
            <div className="mm-scroll">
              <canvas
                ref={canvas}
                className="mm-canvas"
                data-testid="mm-canvas"
                style={{ width: project.width * 20 * zoom, height: project.height * 20 * zoom }}
                onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); strokeAt(toPt(e), 'down'); }}
                onPointerMove={(e) => { const pt = toPt(e); setHover(pt); if (e.buttons & 1) strokeAt(pt, 'move'); }}
                onPointerUp={(e) => strokeAt(toPt(e), 'up')}
                onPointerLeave={() => setHover(null)}
              />
            </div>
          )}
          {view === '3d' && <View3D project={project} onStroke={strokeAt} active />}
          {view === '3d' && <p className="mm-3dhint">Botão esquerdo: ferramenta · Botão direito: rodar · Roda: zoom</p>}
        </main>
      </div>
    </div>
  );
}

function ResizeForm({ project, onApply }: { project: MapProject; onApply: (w: number, h: number) => void }) {
  const [w, setW] = useState(project.width);
  const [h, setH] = useState(project.height);
  return (
    <div className="mm-row">
      <label>Largura<input type="number" min={8} max={200} value={w} onChange={(e) => setW(Number(e.target.value))} /></label>
      <label>Altura<input type="number" min={8} max={200} value={h} onChange={(e) => setH(Number(e.target.value))} /></label>
      <button type="button" className="button-outline" onClick={() => onApply(w, h)}>Aplicar</button>
    </div>
  );
}

// --------------------------------------------------------------------------------------------

export function MapMaker({ onExit }: { onExit: () => void }) {
  const [open, setOpen] = useState<MapProject | null>(null);
  const [creating, setCreating] = useState(false);
  if (open) return <Editor key={open.id} initial={open} onExit={() => setOpen(null)} />;
  return (
    <>
      <Library onOpen={setOpen} onNew={() => setCreating(true)} onExit={onExit} />
      {creating && <NewMapDialog onClose={() => setCreating(false)} onCreate={(p) => { setCreating(false); setOpen(p); }} />}
    </>
  );
}

export { summarizeMap, terrainByCode };

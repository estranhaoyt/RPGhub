import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { gmApi } from '../api/client';
import { readImage } from '../live/image';
import { useLive } from '../live/store';
import { Icon } from '../shell/Icon';
import { useUi } from '../shell/ui';
import { useApp } from '../state/app';

const MAX_PAGES = 40;
const toast = (kind: 'error' | 'success' | 'info', text: string) => useApp.getState().toast(kind, text);

/** Lê um PDF no browser e devolve cada página como PNG (base64). pdf.js só é carregado quando se importa um PDF. */
async function pdfPages(file: File, onProgress: (text: string) => void): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: string[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, MAX_PAGES); i++) {
    onProgress(`A converter a página ${i} de ${Math.min(pdf.numPages, MAX_PAGES)}…`);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
    const url = canvas.toDataURL('image/png');
    out.push(url.slice(url.indexOf(',') + 1));
  }
  return out;
}

/** Visor com zoom (roda do rato, botões, duplo clique) e arrastar para mover. */
export function DocViewer({ title, pages, onClose, onStop, stopLabel, badge }: { title: string; pages: string[]; onClose(): void; onStop?: () => void; stopLabel?: string; badge?: string }) {
  const [page, setPage] = useState(0);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const drag = useRef<{ cx: number; cy: number; sx: number; sy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Lupa: premir (ou premir e segurar) numa zona mostra um círculo com essa zona ampliada.
  const [lensMode, setLensMode] = useState(false);
  const [lensZoom, setLensZoom] = useState(3);
  const [lens, setLens] = useState<{ x: number; y: number; u: number; v: number } | null>(null);
  const lensRef = useRef(false);
  const LENS = 240;
  useEffect(() => setView({ s: 1, x: 0, y: 0 }), [page]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'l' || e.key === 'L') setLensMode((m) => !m);
      if (e.key === 'ArrowRight') setPage((p) => Math.min(pages.length - 1, p + 1));
      if (e.key === 'ArrowLeft') setPage((p) => Math.max(0, p - 1));
      if (e.key === '+' || e.key === '=') zoom(1.25);
      if (e.key === '-') zoom(0.8);
    };
    window.addEventListener('keydown', key, true); // em captura: o Esc fecha o documento antes de qualquer outro painel
    return () => window.removeEventListener('keydown', key, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const zoom = (f: number, at?: { x: number; y: number }) =>
    setView((v) => {
      const s = Math.max(0.5, Math.min(10, v.s * f));
      const k = s / v.s;
      const px = at?.x ?? 0;
      const py = at?.y ?? 0;
      return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  const centre = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (lensRef.current) return setLensZoom((z) => Math.max(1.5, Math.min(8, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))); // com a lupa ativa, a roda muda a ampliação dela
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, centre(e));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const showLens = (e: { clientX: number; clientY: number }) => {
    const stage = box.current!.getBoundingClientRect();
    const r = img.current!.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    lensRef.current = true;
    setLens({ x: e.clientX - stage.left, y: e.clientY - stage.top, u, v });
  };
  const endLens = () => {
    lensRef.current = false;
    setLens(null);
  };
  const down = (e: RPointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (lensMode) {
      showLens(e);
      return;
    }
    drag.current = { cx: e.clientX, cy: e.clientY, sx: e.clientX, sy: e.clientY };
    // Premir e segurar sem mexer abre a lupa; arrastar continua a mover o documento.
    const start = { clientX: e.clientX, clientY: e.clientY };
    if (hold.current) clearTimeout(hold.current);
    hold.current = setTimeout(() => {
      if (!drag.current) return;
      drag.current = null;
      showLens(start);
    }, 380);
  };
  const move = (e: RPointerEvent) => {
    if (lensRef.current) return showLens(e);
    if (!drag.current) return;
    if (Math.hypot(e.clientX - drag.current.sx, e.clientY - drag.current.sy) > 6 && hold.current) {
      clearTimeout(hold.current);
      hold.current = null;
    }
    const dx = e.clientX - drag.current.cx;
    const dy = e.clientY - drag.current.cy;
    drag.current = { ...drag.current, cx: e.clientX, cy: e.clientY };
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const up = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
    drag.current = null;
    endLens();
  };
  useEffect(() => () => { if (hold.current) clearTimeout(hold.current); }, []);
  const rect = lens && img.current ? img.current.getBoundingClientRect() : null;
  const fit = () => setView({ s: 1, x: 0, y: 0 });
  const [thumbs, setThumbs] = useState(true);
  const [help, setHelp] = useState(false);
  const [hintOn, setHintOn] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setHintOn(false), 6000); // a dica some sozinha
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="doc-viewer" role="dialog" aria-label={title}>
      <header className="dv-top">
        <div className="dv-title">
          <strong title={title}>{title}</strong>
          {badge && <span className="dv-badge">{badge}</span>}
        </div>
        {onStop && <button type="button" className="dv-pill" onClick={onStop}>{stopLabel ?? 'Parar de mostrar'}</button>}
        <button type="button" className={`dv-icon${help ? ' on' : ''}`} aria-label="Atalhos" aria-pressed={help} title="Atalhos" onClick={() => setHelp((h) => !h)}>?</button>
        <button type="button" className="dv-close" aria-label="Fechar (Esc)" title="Fechar (Esc)" onClick={onClose}>
          <Icon name="x" size={16} /> <kbd>Esc</kbd>
        </button>
      </header>

      <div className="dv-body">
        {pages.length > 1 && thumbs && (
          <nav className="dv-thumbs" aria-label="Páginas">
            {pages.map((src, i) => (
              <button key={src + i} type="button" className={i === page ? 'on' : ''} aria-label={`Página ${i + 1}`} aria-current={i === page} onClick={() => setPage(i)} ref={(el) => { if (el && i === page) el.scrollIntoView({ block: 'nearest' }); }}>
                <img src={`/maps/${src}`} alt="" loading="lazy" draggable={false} />
                <span>{i + 1}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="doc-stage" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => (view.s > 1.01 ? fit() : zoom(2.5, centre(e)))} data-lens={lensMode || undefined}>
          <img ref={img} src={`/maps/${pages[page]}`} alt={`${title}, página ${page + 1}`} draggable={false} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }} />
          {lens && rect && (
            <div
              className="doc-lens"
              aria-hidden="true"
              style={{
                width: LENS,
                height: LENS,
                left: lens.x - LENS / 2,
                top: lens.y - LENS / 2,
                backgroundImage: `url(/maps/${pages[page]})`,
                backgroundSize: `${rect.width * lensZoom}px ${rect.height * lensZoom}px`,
                backgroundPosition: `${LENS / 2 - lens.u * rect.width * lensZoom}px ${LENS / 2 - lens.v * rect.height * lensZoom}px`,
              }}
            >
              <span>{lensZoom.toFixed(1)}×</span>
            </div>
          )}
          {pages.length > 1 && page > 0 && <button type="button" className="dv-side left" aria-label="Página anterior" onClick={(e) => { e.stopPropagation(); setPage(page - 1); }} onPointerDown={(e) => e.stopPropagation()}>‹</button>}
          {pages.length > 1 && page < pages.length - 1 && <button type="button" className="dv-side right" aria-label="Página seguinte" onClick={(e) => { e.stopPropagation(); setPage(page + 1); }} onPointerDown={(e) => e.stopPropagation()}>›</button>}
          {hintOn && !help && <span className="doc-hint">{lensMode ? 'Lupa: preme numa zona' : 'Arrasta para mover · prime e segura para a lupa'}</span>}
          {help && (
            <div className="dv-help" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
              <strong>Atalhos</strong>
              <dl>
                <dt>Arrastar</dt><dd>mover</dd>
                <dt>Roda · + / −</dt><dd>zoom</dd>
                <dt>Duplo clique</dt><dd>zoom 2,5× / ajustar</dd>
                <dt>Premir e segurar · L</dt><dd>lupa circular</dd>
                <dt>Roda com a lupa</dt><dd>ampliação da lupa</dd>
                <dt>← →</dt><dd>página</dd>
                <dt>Esc</dt><dd>fechar</dd>
              </dl>
            </div>
          )}
        </div>
      </div>

      <footer className="dv-dock" onPointerDown={(e) => e.stopPropagation()}>
        {pages.length > 1 && (
          <>
            <button type="button" className="dv-icon" aria-label="Página anterior" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
            <span className="dv-count" aria-live="polite">{page + 1} / {pages.length}</span>
            <button type="button" className="dv-icon" aria-label="Página seguinte" disabled={page === pages.length - 1} onClick={() => setPage(page + 1)}>›</button>
            <button type="button" className={`dv-icon${thumbs ? ' on' : ''}`} aria-label="Miniaturas" aria-pressed={thumbs} title="Miniaturas" onClick={() => setThumbs((t) => !t)}>▤</button>
            <i className="dv-sep" />
          </>
        )}
        <button type="button" className="dv-icon" aria-label="Menos zoom" onClick={() => zoom(0.8)}>−</button>
        <button type="button" className="dv-zoomval" aria-label="Ajustar ao ecrã" title="Ajustar ao ecrã" onClick={fit}>{Math.round(view.s * 100)}%</button>
        <button type="button" className="dv-icon" aria-label="Mais zoom" onClick={() => zoom(1.25)}>+</button>
        <i className="dv-sep" />
        <button type="button" className={`dv-pill${lensMode ? ' on' : ''}`} aria-pressed={lensMode} aria-label="Lupa" title="Lupa (L): preme numa zona para a ampliar num círculo. Também funciona premindo e segurando." onClick={() => setLensMode((m) => !m)}>
          <span aria-hidden="true">🔍</span> Lupa
        </button>
        {lensMode && (
          <label className="dv-range" title="Ampliação da lupa">
            <input type="range" min={1.5} max={8} step={0.5} value={lensZoom} aria-label="Ampliação da lupa" onChange={(e) => setLensZoom(Number(e.target.value))} />
            <span>{lensZoom.toFixed(1)}×</span>
          </label>
        )}
      </footer>
    </div>
  );
}

/** Mostra o documento em destaque (para todos) ou o que o utilizador abriu. */
export function DocsLayer({ gm }: { gm: boolean }) {
  const docs = useLive((s) => s.docs);
  const spotlight = useLive((s) => s.spotlight);
  const you = useLive((s) => s.you);
  const send = useLive((s) => s.send);
  const viewDoc = useUi((s) => s.viewDoc);
  const setViewDoc = useUi((s) => s.setViewDoc);
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => setDismissed(null), [spotlight]);
  const id = viewDoc ?? (spotlight && spotlight !== dismissed ? spotlight : null);
  const doc = id ? docs.find((d) => d.id === id) : undefined;
  if (!doc) return null;
  const presenting = spotlight === doc.id && (gm || doc.holder === you?.id);
  return (
    <DocViewer
      title={doc.title}
      pages={doc.pages}
      onClose={() => (viewDoc ? setViewDoc(null) : setDismissed(doc.id))}
      {...(presenting ? { onStop: () => void send({ type: 'doc.hide' }) } : {})}
      {...(spotlight === doc.id ? { badge: presenting ? 'A mostrar a todos' : 'Mostrado a todos' } : {})}
    />
  );
}

/** Lista de documentos: o mestre importa e dá; o jogador vê os seus e pode mostrá-los a todos. */
export function DocsPanel({ gm }: { gm: boolean }) {
  const docs = useLive((s) => s.docs);
  const spotlight = useLive((s) => s.spotlight);
  const presence = useLive((s) => s.presence);
  const send = useLive((s) => s.send);
  const setViewDoc = useUi((s) => s.setViewDoc);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState('');

  const upload = async (files: FileList | null) => {
    const list = [...(files ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'pt', { numeric: true }));
    if (list.length === 0) return;
    try {
      const assets: string[] = [];
      for (const [i, file] of list.entries()) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          for (const base64 of await pdfPages(file, setBusy)) assets.push((await gmApi.uploadMap(base64)).asset);
        } else {
          setBusy(`A enviar ${i + 1} de ${list.length}…`);
          assets.push((await gmApi.uploadMap((await readImage(file)).base64)).asset);
        }
      }
      const name = title.trim() || list[0]!.name.replace(/\.[^.]+$/, '');
      if (await send({ type: 'doc.add', title: name, pages: assets.slice(0, 60) })) {
        setTitle('');
        toast('success', `Documento «${name}» importado (${assets.length} ${assets.length === 1 ? 'página' : 'páginas'}).`);
      }
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="docs-panel">
      {gm && (
        <>
          <p className="help">Importa imagens (cada uma é uma página) ou um PDF. Podes dá-lo a um jogador, que o pode mostrar a todos, ou mostrá-lo tu.</p>
          <div className="inline-form">
            <input aria-label="Título do documento" placeholder="Título (opcional)" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
            <label className="btn primary file-btn">
              Importar
              <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf" hidden disabled={!!busy} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
          {busy && <p className="help" role="status">{busy}</p>}
        </>
      )}
      {docs.length === 0 && <p className="muted small">{gm ? 'Ainda não importaste documentos.' : 'Não tens documentos.'}</p>}
      <ul className="doc-list">
        {docs.map((d) => {
          const showing = spotlight === d.id;
          return (
            <li key={d.id}>
              <button type="button" className="doc-thumb" onClick={() => setViewDoc(d.id)} aria-label={`Abrir ${d.title}`}>
                <img src={`/maps/${d.pages[0]}`} alt="" />
              </button>
              <div className="doc-meta">
                <strong>{d.title}</strong>
                <small>{d.pages.length} {d.pages.length === 1 ? 'página' : 'páginas'}{gm && d.holder ? ` · com ${presence.find((p) => p.id === d.holder)?.name ?? 'um jogador'}` : ''}</small>
                <div className="row-actions">
                  <button type="button" className="btn small" onClick={() => setViewDoc(d.id)}>Ver</button>
                  {showing ? (
                    <button type="button" className="btn small" onClick={() => void send({ type: 'doc.hide' })}>Parar de mostrar</button>
                  ) : (
                    <button type="button" className="btn small primary" onClick={() => void send({ type: 'doc.show', docId: d.id })}>Mostrar a todos</button>
                  )}
                  {gm && (
                    <>
                      <select aria-label={`Dar ${d.title} a`} value={d.holder ?? ''} onChange={(e) => void send({ type: 'doc.give', docId: d.id, playerId: e.target.value || null })}>
                        <option value="">Só eu</option>
                        {presence.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <button type="button" className="btn small danger" onClick={() => window.confirm(`Apagar «${d.title}»?`) && void send({ type: 'doc.remove', docId: d.id })}>Apagar</button>
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

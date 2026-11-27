import { useState } from 'react';
import { readPsd, type Layer } from 'ag-psd';
import type { Scene, SceneLayer } from '../../core/table/types';
import { gmApi } from '../api/client';
import { readImage } from '../live/image';
import { useLive } from '../live/store';
import { useApp } from '../state/app';
import { Icon } from '../shell/Icon';

const MAX_PSD_LAYERS = 120;
const newId = () => `lay_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const toast = (kind: 'error' | 'success' | 'info', text: string) => useApp.getState().toast(kind, text);

/** Percorre o PSD (incluindo grupos) e devolve só as camadas com pixéis, de baixo para cima. */
function flattenPsd(layers: Layer[] | undefined, parentHidden = false, prefix = ''): Array<{ layer: Layer; hidden: boolean; name: string }> {
  const out: Array<{ layer: Layer; hidden: boolean; name: string }> = [];
  for (const layer of layers ?? []) {
    const hidden = parentHidden || layer.hidden === true;
    const name = `${prefix}${layer.name ?? 'Camada'}`;
    if (layer.children) out.push(...flattenPsd(layer.children, hidden, `${name} / `));
    else if (layer.canvas && layer.canvas.width > 0 && layer.canvas.height > 0) out.push({ layer, hidden, name });
  }
  return out;
}

const canvasBase64 = (canvas: HTMLCanvasElement): string => {
  const url = canvas.toDataURL('image/png');
  return url.slice(url.indexOf(',') + 1);
};

/** Camadas do mapa: mostrar/esconder, opacidade, ordem; importar de um PSD. Só no painel do mestre. */
export function LayersSection({ scene }: { scene: Scene }) {
  const send = useLive((s) => s.send);
  const [busy, setBusy] = useState('');
  const layers = scene.layers ?? [];
  const save = (next: SceneLayer[]) => void send({ type: 'scene.layers', sceneId: scene.id, layers: next });
  const patch = (id: string, p: Partial<SceneLayer>) => save(layers.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const move = (index: number, d: number) => {
    const j = index + d;
    if (j < 0 || j >= layers.length) return;
    const next = [...layers];
    [next[index], next[j]] = [next[j]!, next[index]!];
    save(next);
  };

  const importPsd = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBusy('A ler o PSD…');
      const psd = readPsd(await file.arrayBuffer(), { skipThumbnail: true, skipCompositeImageData: true });
      const flat = flattenPsd(psd.children).slice(0, MAX_PSD_LAYERS);
      if (flat.length === 0) throw new Error('Este PSD não tem camadas com imagem.');
      const made: SceneLayer[] = [];
      let skipped = 0;
      for (const [i, { layer, hidden, name }] of flat.entries()) {
        setBusy(`A enviar camada ${i + 1} de ${flat.length}…`);
        try {
          const { asset } = await gmApi.uploadMap(canvasBase64(layer.canvas!));
          made.push({ id: newId(), name, asset, x: layer.left ?? 0, y: layer.top ?? 0, width: layer.canvas!.width, height: layer.canvas!.height, visible: !hidden, opacity: typeof layer.opacity === 'number' ? Math.max(0, Math.min(1, layer.opacity)) : 1 });
        } catch {
          skipped += 1;
        }
      }
      // O tamanho da mesa vem do tamanho do documento do PSD.
      await send({ type: 'scene.update', sceneId: scene.id, patch: { width: psd.width, height: psd.height } });
      save(made);
      toast(skipped ? 'info' : 'success', `PSD importado: ${made.length} camadas${skipped ? `, ${skipped} não puderam ser enviadas` : ''}. A mesa passou a ${psd.width}×${psd.height}.`);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBusy('A enviar…');
      const image = await readImage(file);
      const { asset } = await gmApi.uploadMap(image.base64);
      save([...layers, { id: newId(), name: file.name.replace(/\.[^.]+$/, ''), asset, x: 0, y: 0, width: image.width, height: image.height, visible: true, opacity: 1 }]);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="layers">
      <h3 className="subhead">Camadas do mapa</h3>
      <p className="help">As camadas escondidas não chegam aos jogadores. Para ti aparecem esbatidas.</p>
      <div className="row-actions">
        <label className="btn file-btn">
          <Icon name="map" size={16} /> Importar PSD
          <input type="file" accept=".psd,image/vnd.adobe.photoshop" hidden disabled={!!busy} onChange={(e) => { void importPsd(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <label className="btn file-btn">
          <Icon name="plus" size={16} /> Camada de imagem
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={!!busy} onChange={(e) => { void addImage(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {busy && <p className="help" role="status">{busy}</p>}
      {layers.length === 0 && !busy && <p className="muted small">Sem camadas. Importa um PSD (o tamanho da mesa ajusta-se ao do ficheiro) ou acrescenta imagens.</p>}
      <ul className="layer-list">
        {[...layers].reverse().map((l, k) => {
          const index = layers.length - 1 - k;
          return (
            <li key={l.id} className={l.visible ? '' : 'off'}>
              <button type="button" className="icon-btn" aria-pressed={l.visible} aria-label={l.visible ? `Esconder ${l.name}` : `Mostrar ${l.name}`} onClick={() => patch(l.id, { visible: !l.visible })}>
                <Icon name={l.visible ? 'eye' : 'eyeOff'} size={15} />
              </button>
              <input className="layer-name" aria-label="Nome da camada" defaultValue={l.name} maxLength={80} onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && patch(l.id, { name: e.target.value.trim() })} />
              <input type="range" min={0} max={1} step={0.05} value={l.opacity} aria-label={`Opacidade de ${l.name}`} title="Opacidade" onChange={(e) => patch(l.id, { opacity: Number(e.target.value) })} />
              <button type="button" className="icon-btn" aria-label={`Subir ${l.name}`} disabled={index === layers.length - 1} onClick={() => move(index, 1)}>↑</button>
              <button type="button" className="icon-btn" aria-label={`Descer ${l.name}`} disabled={index === 0} onClick={() => move(index, -1)}>↓</button>
              <button type="button" className="icon-btn" aria-label={`Apagar ${l.name}`} onClick={() => save(layers.filter((x) => x.id !== l.id))}><Icon name="x" size={14} /></button>
            </li>
          );
        })}
      </ul>
      {layers.length > 0 && (
        <div className="row-actions">
          <button type="button" className="btn small" onClick={() => save(layers.map((l) => ({ ...l, visible: true })))}>Mostrar todas</button>
          <button type="button" className="btn small" onClick={() => save(layers.map((l) => ({ ...l, visible: false })))}>Esconder todas</button>
        </div>
      )}
    </div>
  );
}

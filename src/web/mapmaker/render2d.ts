// Render 2D do mapa (canvas). Usado no editor, nas miniaturas e no export PNG.
import { objectDef } from '../../core/mapmaker/catalog';
import { buildColorField, hashString, sampleTerrainColor } from '../../core/mapmaker/colors';
import type { MapObject, MapProject } from '../../core/mapmaker/model';

/** Pinta o terreno (por texels) em `ctx` com `ppc` píxeis por célula. */
export function drawTerrain(ctx: CanvasRenderingContext2D, p: MapProject, ppc: number): void {
  const w = Math.max(1, Math.round(p.width * ppc));
  const h = Math.max(1, Math.round(p.height * ppc));
  const f = buildColorField(p);
  const img = ctx.createImageData(w, h);
  const out = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      sampleTerrainColor(f, ((x + 0.5) / w) * p.width, ((y + 0.5) / h) * p.height, out);
      const i = (y * w + x) * 4;
      img.data[i] = out[0]!;
      img.data[i + 1] = out[1]!;
      img.data[i + 2] = out[2]!;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function drawObject(ctx: CanvasRenderingContext2D, o: MapObject, ppc: number, selected = false): void {
  const def = objectDef(o.type);
  if (!def) return;
  const r = (def.size * o.scale * ppc) / 2;
  const v = hashString(o.id);
  ctx.save();
  ctx.translate(o.x * ppc, o.y * ppc);
  ctx.rotate((o.rot * Math.PI) / 180);
  const shadow = () => {
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath();
    ctx.ellipse(r * 0.18, r * 0.22, r * 0.95, r * 0.8, 0, 0, 7);
    ctx.fill();
  };
  const disc = (rad: number, fill: string, stroke = 'rgba(0,0,0,.35)') => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1, ppc * 0.04);
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, 7);
    ctx.fill();
    ctx.stroke();
  };
  switch (o.type) {
    case 'tree':
      shadow();
      disc(r, `hsl(${100 + v * 25} 45% ${26 + v * 8}%)`);
      disc(r * 0.62, `hsl(${100 + v * 25} 50% ${34 + v * 8}%)`, 'transparent');
      break;
    case 'pine': {
      shadow();
      for (let k = 0; k < 3; k++) disc(r * (1 - k * 0.28), `hsl(${140 + v * 15} 40% ${20 + k * 6}%)`);
      break;
    }
    case 'bush':
      shadow();
      disc(r, `hsl(${95 + v * 30} 42% 32%)`);
      break;
    case 'flowers':
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = ['#e8658a', '#f2d24b', '#fff', '#a78bfa', '#f59e42'][(k + Math.floor(v * 5)) % 5]!;
        ctx.beginPath();
        ctx.arc(Math.cos(k * 1.26) * r * 0.6, Math.sin(k * 1.26) * r * 0.6, r * 0.28, 0, 7);
        ctx.fill();
      }
      break;
    case 'mushrooms':
      disc(r * 0.8, '#c0392b');
      ctx.fillStyle = '#fff';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(Math.cos(k * 2.1) * r * 0.35, Math.sin(k * 2.1) * r * 0.35, r * 0.14, 0, 7);
        ctx.fill();
      }
      break;
    case 'log':
      shadow();
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(-r, -r * 0.28, r * 2, r * 0.56);
      ctx.fillStyle = '#c69a66';
      ctx.beginPath();
      ctx.ellipse(r, 0, r * 0.12, r * 0.28, 0, 0, 7);
      ctx.fill();
      break;
    case 'rock':
    case 'boulder':
      shadow();
      disc(r, `hsl(220 6% ${48 + v * 14}%)`);
      disc(r * 0.55, `hsl(220 6% ${60 + v * 12}%)`, 'transparent');
      break;
    case 'barrel':
      disc(r, '#8a5a2b');
      disc(r * 0.7, '#a97a4c', 'rgba(0,0,0,.25)');
      break;
    case 'crate':
      ctx.fillStyle = '#a97a4c';
      ctx.strokeStyle = '#5b3d1f';
      ctx.lineWidth = Math.max(1, ppc * 0.05);
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.beginPath();
      ctx.moveTo(-r, -r);
      ctx.lineTo(r, r);
      ctx.moveTo(r, -r);
      ctx.lineTo(-r, r);
      ctx.stroke();
      break;
    case 'tent':
      shadow();
      ctx.fillStyle = '#d9c9a3';
      ctx.strokeStyle = '#6b5a3a';
      ctx.lineWidth = Math.max(1, ppc * 0.05);
      ctx.fillRect(-r, -r * 0.8, r * 2, r * 1.6);
      ctx.strokeRect(-r, -r * 0.8, r * 2, r * 1.6);
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.stroke();
      break;
    case 'campfire':
      disc(r * 0.9, '#555');
      disc(r * 0.55, '#f59e42', 'transparent');
      disc(r * 0.3, '#ffe27a', 'transparent');
      break;
    case 'bridge':
      ctx.fillStyle = '#9a6b3b';
      ctx.fillRect(-r, -r * 0.4, r * 2, r * 0.8);
      ctx.strokeStyle = '#4e3418';
      ctx.lineWidth = Math.max(1, ppc * 0.04);
      for (let k = -r; k < r; k += Math.max(3, r * 0.22)) {
        ctx.beginPath();
        ctx.moveTo(k, -r * 0.4);
        ctx.lineTo(k, r * 0.4);
        ctx.stroke();
      }
      break;
    default:
      disc(r, '#999');
  }
  if (selected) {
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = Math.max(2, ppc * 0.08);
    ctx.setLineDash([ppc * 0.2, ppc * 0.15]);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(r, ppc * 0.4) + ppc * 0.15, 0, 7);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawObjects(ctx: CanvasRenderingContext2D, p: MapProject, ppc: number, selectedId?: string | null): void {
  // Ordena por y para que o que está "à frente" fique por cima.
  const list = [...p.objects].sort((a, b) => (a.type === 'bridge' ? -1 : 0) - (b.type === 'bridge' ? -1 : 0) || a.y - b.y);
  for (const o of list) drawObject(ctx, o, ppc, o.id === selectedId);
}

export function drawGrid(ctx: CanvasRenderingContext2D, p: MapProject, ppc: number): void {
  ctx.strokeStyle = 'rgba(255,255,255,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= p.width; x++) {
    ctx.moveTo(x * ppc + 0.5, 0);
    ctx.lineTo(x * ppc + 0.5, p.height * ppc);
  }
  for (let y = 0; y <= p.height; y++) {
    ctx.moveTo(0, y * ppc + 0.5);
    ctx.lineTo(p.width * ppc, y * ppc + 0.5);
  }
  ctx.stroke();
}

export function renderMapCanvas(p: MapProject, ppc: number, grid = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(p.width * ppc);
  c.height = Math.round(p.height * ppc);
  const ctx = c.getContext('2d')!;
  drawTerrain(ctx, p, ppc);
  drawObjects(ctx, p, ppc);
  if (grid) drawGrid(ctx, p, ppc);
  return c;
}

/** PNG (base64, sem prefixo) do mapa, limitado a ~4096 px no lado maior. */
export function renderMapToPngBase64(p: MapProject, grid = false): string {
  const ppc = Math.max(4, Math.min(p.cell, Math.floor(4096 / Math.max(p.width, p.height))));
  return renderMapCanvas(p, ppc, grid).toDataURL('image/png').split(',')[1] ?? '';
}

// Geometria do mapa: funções puras (testadas), usadas pelo componente SVG.

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Bounds {
  width: number;
  height: number;
}

/** Enquadra o mapa inteiro, com uma pequena margem. */
export function fitView(scene: Bounds, margin = 0.02): View {
  const mx = scene.width * margin;
  const my = scene.height * margin;
  return { x: -mx, y: -my, w: scene.width + 2 * mx, h: scene.height + 2 * my };
}

/** Aproxima (factor > 1) ou afasta (< 1) mantendo fixo o ponto (px, py), em coordenadas do mapa. */
export function zoomAt(view: View, factor: number, px: number, py: number, scene: Bounds): View {
  const minW = Math.max(100, scene.width / 40);
  const maxW = scene.width * 3;
  const w = Math.min(maxW, Math.max(minW, view.w / factor));
  const ratio = w / view.w;
  const h = view.h * ratio;
  return clampView({ x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio, w, h }, scene);
}

/** Não deixa a vista fugir para longe do mapa: pelo menos um quarto dele fica sempre visível. */
export function clampView(view: View, scene: Bounds): View {
  const keepX = view.w * 0.25;
  const keepY = view.h * 0.25;
  return {
    ...view,
    x: Math.min(scene.width - keepX, Math.max(-view.w + keepX, view.x)),
    y: Math.min(scene.height - keepY, Math.max(-view.h + keepY, view.y)),
  };
}

export const panBy = (view: View, dx: number, dy: number, scene: Bounds): View => clampView({ ...view, x: view.x + dx, y: view.y + dy }, scene);

/** Alinha ao canto ou ao centro das casas (múltiplos de meia casa). */
export function snapToHalfGrid(value: number, grid: number): number {
  const half = grid / 2;
  return Math.round(value / half) * half;
}

export const tokenRadius = (size: number, grid: number): number => (Math.max(0.25, size) * grid * 0.9) / 2;

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return (words.length === 1 ? words[0]!.slice(0, 2) : words[0]![0]! + words[1]![0]!).toUpperCase();
}

/** Cor do texto com contraste suficiente sobre a cor do token. */
export function readableOn(hex: string): '#fff' | '#111' {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#fff';
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111' : '#fff';
}

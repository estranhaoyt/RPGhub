import { prefGet, prefSet } from './prefs';
import { APPEARANCE_THEMES, type AppearanceTheme } from './appearance';

/** Páginas do programa que podem ter estilo próprio. */
export const STYLE_PAGES = [
  { id: 'launcher', label: 'Ecrã principal' },
  { id: 'editor', label: 'Editor de campanha e sistema' },
  { id: 'table', label: 'Mesa (mestre)' },
  { id: 'player', label: 'Mesa do jogador' },
  { id: 'mapmaker', label: 'Criador de mapas' },
  { id: 'charmaker', label: 'Criador de fichas' },
] as const;
export type PageId = (typeof STYLE_PAGES)[number]['id'];

export const COLOR_VARS = [
  ['--d-bg', 'Fundo'],
  ['--d-surface', 'Painéis'],
  ['--d-surface2', 'Painéis (segundo nível)'],
  ['--d-ink', 'Texto'],
  ['--d-muted', 'Texto discreto'],
  ['--d-line', 'Linhas e bordas'],
  ['--d-accent', 'Destaque'],
  ['--d-accent-ink', 'Texto sobre destaque'],
  ['--d-gm', 'Cor do mestre'],
] as const;

export interface PageStyle {
  vars: Record<string, string>;
  font?: string;
  /** Percentagem do tamanho de texto normal (70–160). */
  fontSize?: number;
  /** Raio dos cantos em px (0–32). */
  radius?: number;
  /** Código CSS livre para esta página. */
  css?: string;
}

export interface StylePack {
  kind: 'rpg-style';
  formatVersion: 1;
  name: string;
  theme?: AppearanceTheme;
  /** Aplicado a todas as páginas. */
  global: PageStyle;
  pages: Partial<Record<PageId, PageStyle>>;
}

export const EMPTY_PACK: StylePack = { kind: 'rpg-style', formatVersion: 1, name: 'Sem estilo extra', global: { vars: {} }, pages: {} };

const MAX_CSS = 100_000;
const VAR_NAME = /^--[a-zA-Z0-9-]{1,48}$/;
const VAR_VALUE = /^[^;{}<>\\]{1,200}$/;
const FONT = /^[^;{}<>\\]{1,200}$/;
const PAGE_IDS = new Set<string>(STYLE_PAGES.map((p) => p.id));

/** O CSS livre pode mudar tudo o que se vê, mas não pode carregar nada de fora nem sair do <style>. */
export function cleanCss(css: unknown): string {
  if (typeof css !== 'string') return '';
  return css
    .slice(0, MAX_CSS)
    .replace(/<\/?style[^>]*>/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)\s*(?!data:image\/)[^)]*\)/gi, 'none')
    .replace(/expression\s*\(/gi, '(');
}

function cleanPage(raw: unknown): PageStyle {
  const out: PageStyle = { vars: {} };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (r.vars && typeof r.vars === 'object') {
    for (const [k, v] of Object.entries(r.vars as Record<string, unknown>).slice(0, 80)) {
      if (VAR_NAME.test(k) && typeof v === 'string' && VAR_VALUE.test(v)) out.vars[k] = v.trim();
    }
  }
  if (typeof r.font === 'string' && r.font.trim() && FONT.test(r.font)) out.font = r.font.trim();
  if (typeof r.fontSize === 'number' && Number.isFinite(r.fontSize)) out.fontSize = Math.min(160, Math.max(70, Math.round(r.fontSize)));
  if (typeof r.radius === 'number' && Number.isFinite(r.radius)) out.radius = Math.min(32, Math.max(0, Math.round(r.radius)));
  const css = cleanCss(r.css);
  if (css.trim()) out.css = css;
  return out;
}

/** Valida um ficheiro de estilo vindo de fora. Devolve null se não for um estilo do programa. */
export function parseStylePack(text: string): StylePack | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'rpg-style') return null;
  const pages: StylePack['pages'] = {};
  if (r.pages && typeof r.pages === 'object') {
    for (const [id, value] of Object.entries(r.pages as Record<string, unknown>)) if (PAGE_IDS.has(id)) pages[id as PageId] = cleanPage(value);
  }
  const theme = typeof r.theme === 'string' && r.theme in APPEARANCE_THEMES ? (r.theme as AppearanceTheme) : undefined;
  return {
    kind: 'rpg-style',
    formatVersion: 1,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : 'Estilo importado',
    ...(theme ? { theme } : {}),
    global: cleanPage(r.global),
    pages,
  };
}

export const serializeStylePack = (pack: StylePack): string => JSON.stringify(pack, null, 2);

export const isEmptyPage = (p?: PageStyle): boolean => !p || (!Object.keys(p.vars).length && !p.font && p.fontSize === undefined && p.radius === undefined && !p.css?.trim());

/** Elementos que formam a "raiz" visual de cada página. */
const ROOTS = '.app, .atelier-home, .skin-root';
const SURFACES = '.btn, .button-solid, .button-outline, input, select, textarea, .panel-surface, .asset-card, .metric, .quick-panel, .resume-card, .dropdown, .theme-popover, .chip, .msg, .mm-modal';

function rulesFor(scope: string, page: PageStyle): string {
  const out: string[] = [];
  const roots = `${scope} :is(${ROOTS})`;
  // As páginas claras (Atlas, Maré) usam as variáveis genéricas; por isso cada cor --d-* também define a sua equivalente.
  const ALIAS: Record<string, string> = { '--d-bg': '--bg', '--d-surface': '--surface', '--d-surface2': '--surface-2', '--d-ink': '--ink', '--d-muted': '--muted', '--d-line': '--line', '--d-accent': '--accent', '--d-accent-ink': '--accent-ink', '--d-gm': '--gm' };
  const vars = Object.entries(page.vars).flatMap(([k, v]) => [`${k}: ${v} !important;`, ...(ALIAS[k] ? [`${ALIAS[k]}: ${v} !important;`] : [])]).join(' ');
  if (vars) out.push(`${roots} { ${vars} }`);
  if (page.font) out.push(`${roots}, ${roots} :is(button, input, select, textarea) { font-family: ${page.font} !important; }`);
  if (page.fontSize !== undefined) out.push(`${scope} { font-size: ${page.fontSize}% !important; }`);
  if (page.radius !== undefined) out.push(`${scope} :is(${SURFACES}) { border-radius: ${page.radius}px !important; }`);
  if (page.css?.trim()) out.push(page.css);
  return out.join('\n');
}

/** Transforma o estilo em CSS. Cada página fica limitada pelo atributo data-page do <html>. */
export function buildStyleCss(pack: StylePack): string {
  const parts: string[] = [];
  const g = rulesFor('html', pack.global);
  if (g) parts.push(`/* global */\n${g}`);
  for (const { id } of STYLE_PAGES) {
    const page = pack.pages[id];
    if (isEmptyPage(page)) continue;
    parts.push(`/* ${id} */\n${rulesFor(`html[data-page="${id}"]`, page!)}`);
  }
  return parts.join('\n\n');
}

export function readStylePack(): StylePack | null {
  const raw = prefGet('rpgstyle');
  return raw ? parseStylePack(raw) : null;
}

export function writeStylePack(pack: StylePack): void {
  try { prefSet('rpgstyle', serializeStylePack(pack)); } catch { /* fica só nesta sessão */ }
}

// ---- Biblioteca de estilos guardados com nome ----
export interface SavedPack { id: string; name: string; pack: StylePack }
export const MAX_SAVED_PACKS = 20;
const LIBRARY_KEY = 'stylepacks';
const MAX_LIBRARY_BYTES = 560_000;

/** Lê a lista de estilos guardados; cada um passa outra vez pela limpeza, por isso nada de fora do formato entra. */
export function parsePackLibrary(raw: string | null): SavedPack[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out: SavedPack[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const { id, name, pack } = item as { id?: unknown; name?: unknown; pack?: unknown };
      const clean = parseStylePack(JSON.stringify(pack));
      if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() || !clean) continue;
      out.push({ id: id.slice(0, 40), name: name.trim().slice(0, 60), pack: clean });
      if (out.length >= MAX_SAVED_PACKS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export const readPackLibrary = (): SavedPack[] => parsePackLibrary(prefGet(LIBRARY_KEY));

/** Guarda a lista. Devolve false se não couber (muitos estilos com muito CSS). */
export function writePackLibrary(list: SavedPack[]): boolean {
  const text = JSON.stringify(list.slice(0, MAX_SAVED_PACKS));
  if (text.length > MAX_LIBRARY_BYTES) return false;
  prefSet(LIBRARY_KEY, text);
  return true;
}

/** Junta um estilo à lista: o mesmo nome (sem contar maiúsculas) substitui o anterior. */
export function addToLibrary(list: SavedPack[], name: string, pack: StylePack, id = `sp_${Date.now().toString(36)}`): SavedPack[] {
  const clean = name.trim().slice(0, 60);
  const key = clean.toLowerCase();
  const rest = list.filter((s) => s.name.toLowerCase() !== key);
  return [...rest, { id, name: clean, pack: { ...pack, name: clean } }].slice(-MAX_SAVED_PACKS);
}

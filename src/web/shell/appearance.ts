import { prefGet, prefSet } from './prefs';

export type AppearanceTheme = 'atlas' | 'forest' | 'moonlit' | 'ocean' | 'ember';

export interface AppearanceSettings {
  theme: AppearanceTheme;
  accent: string;
  secondary: string;
  /** Substituições opcionais; vazio = usa a cor do tema. */
  background?: string;
  surface?: string;
  text?: string;
}

export interface AppearanceThemePreset {
  label: string;
  description: string;
  background: string;
  surface: string;
  surface2: string;
  accent: string;
  secondary: string;
  text: string;
}

/**
 * Temas completos da aplicação. Cada opção altera o fundo, as superfícies,
 * o contraste, as bordas e as cores de acento — não é um simples modo claro/escuro.
 */
export const APPEARANCE_THEMES: Record<AppearanceTheme, AppearanceThemePreset> = {
  atlas: {
    label: 'Atlas',
    description: 'Papel natural, floresta e cobre',
    background: '#e8e2d5',
    surface: '#fbf7ed',
    surface2: '#f0e9da',
    accent: '#98441f',
    secondary: '#203b34',
    text: '#1f2b24',
  },
  forest: {
    label: 'Bosque',
    description: 'Verde profundo e ouro envelhecido',
    background: '#0f1a14',
    surface: '#172720',
    surface2: '#1f352b',
    accent: '#dcae62',
    secondary: '#82ad91',
    text: '#edf3ec',
  },
  moonlit: {
    label: 'Arcano',
    description: 'Índigo, ametista e prata',
    background: '#11122a',
    surface: '#1b1d3a',
    surface2: '#25284c',
    accent: '#b99cf2',
    secondary: '#91a9dc',
    text: '#eeeefb',
  },
  ocean: {
    label: 'Maré',
    description: 'Azul mineral e névoa costeira',
    background: '#dce9e9',
    surface: '#f5fbfa',
    surface2: '#eaf3f2',
    accent: '#1f6b75',
    secondary: '#315b72',
    text: '#14262e',
  },
  ember: {
    label: 'Brasa',
    description: 'Carvão, vinho e cobre vivo',
    background: '#1a1211',
    surface: '#281b19',
    surface2: '#362522',
    accent: '#f0995f',
    secondary: '#bd7770',
    text: '#f6ece7',
  },
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'atlas',
  accent: APPEARANCE_THEMES.atlas.accent,
  secondary: APPEARANCE_THEMES.atlas.secondary,
};

const STORAGE_KEY = 'appearance';
const LEGACY_STORAGE_KEY = 'rpg-gestor.appearance.v2';
const HEX = /^#[0-9a-fA-F]{6}$/;
const isTheme = (value: unknown): value is AppearanceTheme => typeof value === 'string' && value in APPEARANCE_THEMES;

function readLegacy(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function readAppearance(): AppearanceSettings {
  try {
    const raw = prefGet(STORAGE_KEY) ?? readLegacy(LEGACY_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return DEFAULT_APPEARANCE;
    const candidate = value as Partial<AppearanceSettings> & { mode?: unknown };
    // O antigo modo claro/escuro é ignorado. Conservamos as cores personalizadas,
    // mas a escolha passa a ser sempre um tema completo.
    const theme = isTheme(candidate.theme) ? candidate.theme : 'atlas';
    const optional = (v: unknown) => (typeof v === 'string' && HEX.test(v) ? v : undefined);
    // Destaques antigos dos temas claros tinham pouco contraste: quem nunca os mudou passa a usar os novos.
    const LEGACY: Partial<Record<AppearanceTheme, string[]>> = { atlas: ['#b96543', '#a4502f'], ocean: ['#287e89'] };
    if (typeof candidate.accent === 'string' && LEGACY[theme]?.includes(candidate.accent.toLowerCase())) candidate.accent = APPEARANCE_THEMES[theme].accent;
    return {
      theme,
      background: optional(candidate.background),
      surface: optional(candidate.surface),
      text: optional(candidate.text),
      accent: typeof candidate.accent === 'string' && HEX.test(candidate.accent) ? candidate.accent : APPEARANCE_THEMES[theme].accent,
      secondary: typeof candidate.secondary === 'string' && HEX.test(candidate.secondary) ? candidate.secondary : APPEARANCE_THEMES[theme].secondary,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function writeAppearance(settings: AppearanceSettings): void {
  try {
    prefSet(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // A personalização continua ativa durante esta sessão mesmo quando o armazenamento está indisponível.
  }
}

export function foregroundFor(hex: string): string {
  const value = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return '#17231c';
  const channels = [0, 2, 4].map((i) => {
    const c = Number.parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  const whiteContrast = 1.05 / (luminance + 0.05);
  const blackContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= blackContrast ? '#fffaf1' : '#17231c';
}

const mix = (a: string, b: string, amount: number): string => {
  const parse = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const to = (x: number, y: number) => Math.round(x + (y - x) * amount).toString(16).padStart(2, '0');
  return `#${to(r1!, r2!)}${to(g1!, g2!)}${to(b1!, b2!)}`;
};

/**
 * Se o utilizador mudou alguma cor, devolve o conjunto completo de variáveis (fundo, painéis,
 * texto, linhas, acentos) calculado a partir do tema + substituições. Caso contrário, null.
 */
export function skinTokens(settings: AppearanceSettings): Record<string, string> | null {
  const preset = APPEARANCE_THEMES[settings.theme];
  const background = settings.background ?? preset.background;
  const surface = settings.surface ?? preset.surface;
  const text = settings.text ?? preset.text;
  const accent = settings.accent;
  const secondary = settings.secondary;
  const custom = background !== preset.background || surface !== preset.surface || text !== preset.text || accent !== preset.accent || secondary !== preset.secondary;
  if (!custom) return null;
  const surface2 = mix(surface, text, 0.08);
  return {
    '--d-bg': background,
    '--d-surface': surface,
    '--d-surface2': surface2,
    '--d-ink': text,
    '--d-muted': mix(text, surface, ((Number.parseInt(background.slice(1), 16) >> 16) * 0.299 + ((Number.parseInt(background.slice(1), 16) >> 8) & 255) * 0.587 + (Number.parseInt(background.slice(1), 16) & 255) * 0.114) < 128 ? 0.38 : 0.22),
    '--d-line': mix(surface, text, 0.2),
    '--d-accent': accent,
    '--d-accent-ink': foregroundFor(accent),
    '--d-gm': secondary,
  };
}

/** Todas as variáveis do tema atual (com as cores personalizadas por cima). Serve as páginas que não são a mesa. */
export function fullTokens(settings: AppearanceSettings): Record<string, string> {
  const preset = APPEARANCE_THEMES[settings.theme];
  const base: AppearanceSettings = { theme: settings.theme, accent: preset.accent, secondary: preset.secondary };
  const own = skinTokens(settings);
  if (own) return own;
  const surface2 = preset.surface2;
  const light = !isDarkTheme(settings);
  return {
    '--d-bg': preset.background,
    '--d-surface': preset.surface,
    '--d-surface2': surface2,
    '--d-ink': preset.text,
    '--d-muted': mix(preset.text, preset.surface, light ? 0.22 : 0.38),
    '--d-line': mix(preset.surface, preset.text, 0.2),
    '--d-accent': base.accent,
    '--d-accent-ink': foregroundFor(base.accent),
    '--d-gm': base.secondary,
  };
}

export const isDarkTheme = (settings: AppearanceSettings): boolean => {
  const bg = (settings.background ?? APPEARANCE_THEMES[settings.theme].background).replace('#', '');
  const n = Number.parseInt(bg, 16);
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) < 128;
};

/** Um estilo guardado pelo utilizador: fica junto aos temas e aplica-se com um clique. */
export interface SavedStyle {
  id: string;
  name: string;
  settings: AppearanceSettings;
}
const STYLES_KEY = 'styles';
const LEGACY_STYLES_KEY = 'rpg-gestor.styles.v1';
const MAX_STYLES = 24;

export function readSavedStyles(): SavedStyle[] {
  try {
    const raw: unknown = JSON.parse(prefGet(STYLES_KEY) ?? readLegacy(LEGACY_STYLES_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((r) => {
      if (!r || typeof r !== 'object') return [];
      const v = r as { id?: unknown; name?: unknown; settings?: Partial<AppearanceSettings> };
      if (typeof v.id !== 'string' || typeof v.name !== 'string' || !v.settings || !isTheme(v.settings.theme)) return [];
      const s = v.settings;
      const theme = s.theme as AppearanceTheme;
      const hex = (x: unknown) => (typeof x === 'string' && HEX.test(x) ? x : undefined);
      const base = APPEARANCE_THEMES[theme];
      const settings: AppearanceSettings = { theme, accent: hex(s.accent) ?? base.accent, secondary: hex(s.secondary) ?? base.secondary };
      for (const key of ['background', 'surface', 'text'] as const) {
        const value = hex(s[key]);
        if (value) settings[key] = value;
      }
      return [{ id: v.id, name: v.name.slice(0, 40), settings }];
    });
  } catch {
    return [];
  }
}

export function writeSavedStyles(styles: SavedStyle[]): void {
  try {
    prefSet(STYLES_KEY, JSON.stringify(styles.slice(0, MAX_STYLES)));
  } catch {
    // sem armazenamento: o estilo só dura nesta sessão
  }
}

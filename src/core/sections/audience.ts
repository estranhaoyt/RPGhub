import { isObject } from '../lib/path';
import type { FileKind } from '../model/common';
import type { NavItem } from './types';

/**
 * Para quem é importante cada parte dos ficheiros.
 *  - `all`: conhecimento da mesa (o que os jogadores podem ver ou deviam conhecer).
 *  - `gm`: preparação e segredos do mestre; nunca devem aparecer a quem joga.
 *
 * É uma classificação de interface (menus, etiquetas, cores). Quem decide o que o servidor envia
 * aos jogadores continua a ser `core/table` (viewFor); aqui só se organiza o que o mestre vê.
 */
export type Audience = 'all' | 'gm';

const CAMPAIGN_AUDIENCE: Record<string, Audience> = {
  characters: 'all',
  shared: 'all',
  locations: 'all',
  quests: 'all',
  journal: 'all',
  history: 'all',
  npcs: 'gm',
  encounters: 'gm',
  gmNotes: 'gm',
  worldState: 'gm',
};

/** Categorias de sistema cujo conteúdo é, por natureza, do mestre (criaturas, NPCs, tabelas aleatórias). */
const GM_ROLES = new Set(['creatures', 'npcs', 'tables']);

const SYSTEM_AUDIENCE: Record<string, Audience> = {
  meta: 'all',
  ruleset: 'all',
  rules: 'all',
  houseRules: 'all',
  chanceTables: 'gm',
  categories: 'gm',
  gmNotes: 'gm',
};

/** Itens que não pertencem a nenhum dos dois grupos (configuração do ficheiro e a própria mesa). */
export const NEUTRAL_NAV = new Set(['meta', 'live']);

export function audienceOf(kind: FileKind, item: NavItem, doc: unknown): Audience {
  if (kind === 'campaign') return CAMPAIGN_AUDIENCE[item.id] ?? 'gm';
  if (item.id in SYSTEM_AUDIENCE) return SYSTEM_AUDIENCE[item.id]!;
  if (item.id.startsWith('coll:')) {
    const key = item.id.slice('coll:'.length);
    const collections = isObject(doc) && isObject(doc.collections) ? doc.collections : {};
    const entry = collections[key];
    const role = isObject(entry) && typeof entry.role === 'string' ? entry.role : '';
    return GM_ROLES.has(role) ? 'gm' : 'all';
  }
  return 'gm'; // na dúvida, esconde: é mais seguro assumir que é do mestre
}

export interface AudienceSplit {
  all: NavItem[];
  gm: NavItem[];
}

/** Divide a navegação de um ficheiro em «para todos» e «só mestre», mantendo a ordem original. */
export function splitByAudience(kind: FileKind, nav: readonly NavItem[], doc: unknown): AudienceSplit {
  const split: AudienceSplit = { all: [], gm: [] };
  for (const item of nav) {
    if (kind === 'campaign' && NEUTRAL_NAV.has(item.id)) continue;
    split[audienceOf(kind, item, doc)].push(item);
  }
  return split;
}

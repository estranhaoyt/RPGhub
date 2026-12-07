import { armorOf, effectiveMax, modifiersOf, stacksOf } from './conditions';
import { entryOf } from './limits';
import type { SheetLimits, RoundEntry, RoundState, RoundView, Sheet, SheetCollection, SheetTurnEffect, TableState, Token } from './types';

/**
 * Modo ronda. Puro: sem Node nem DOM. O servidor chama isto dentro do reducer.
 * Regra de ouro: uma condição só age na ronda de quem a tem (no início ou no fim da sua vez).
 */
export const ROUND_LIMITS = { entries: 60 } as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DICE_OR_NUMBER = /^[0-9dDkKhHlL+\-* ().]{1,40}$/;

export function cleanTurnEffect(raw: unknown): SheetTurnEffect | null {
  if (!isObj(raw)) return null;
  const when = raw.when === 'end' ? 'end' : 'start';
  const kind = raw.kind === 'heal' ? 'heal' : raw.kind === 'skip' ? 'skip' : raw.kind === 'damage' ? 'damage' : null;
  if (!kind) return null;
  const out: SheetTurnEffect = { when, kind };
  if (kind !== 'skip') {
    const amount = typeof raw.amount === 'number' ? String(raw.amount) : typeof raw.amount === 'string' ? raw.amount.trim() : '';
    if (!amount || !DICE_OR_NUMBER.test(amount)) return null;
    out.amount = amount;
    if (typeof raw.resource === 'string' && raw.resource.trim()) out.resource = raw.resource.trim().slice(0, 60);
    if (kind === 'damage' && raw.armor === true) out.armor = true;
  }
  return out;
}

/** Aceita só entradas bem formadas vindas do mestre. */
export function cleanOrder(raw: unknown): RoundEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RoundEntry[] = [];
  for (const r of raw.slice(0, ROUND_LIMITS.entries)) {
    if (!isObj(r) || typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    if (!name) continue;
    seen.add(r.id);
    out.push({
      id: r.id.slice(0, 80),
      name,
      ...(typeof r.tokenId === 'string' && r.tokenId ? { tokenId: r.tokenId.slice(0, 80) } : {}),
      ...(typeof r.characterId === 'string' && r.characterId ? { characterId: r.characterId.slice(0, 80) } : {}),
      ...(isNum(r.initiative) ? { initiative: Math.max(-1000, Math.min(1000, r.initiative)) } : {}),
      ...(r.hidden === true ? { hidden: true } : {}),
    });
  }
  return out;
}

export function roundView(round: RoundState | undefined): RoundView {
  if (!round) return { active: false, number: 1, order: [], currentId: null };
  const order = round.order.filter((e) => !e.hidden);
  const current = round.order[round.current];
  return { active: round.active, number: round.number, order, currentId: round.active && current && !current.hidden ? current.id : null };
}

export interface TurnDeps {
  roll(expr: string): { ok: true; result: { total: number } } | { ok: false; error: string };
}

const resourceIndex = (character: Record<string, unknown>, name: string | undefined): number => {
  const rows = Array.isArray(character.resources) ? character.resources : [];
  if (!rows.length) return -1;
  if (!name) return 0;
  const key = name.trim().toLowerCase();
  return rows.findIndex((r) => isObj(r) && typeof r.name === 'string' && r.name.trim().toLowerCase() === key);
};

const amountOf = (expr: string, deps: TurnDeps): number => {
  if (/^\d+(\.\d+)?$/.test(expr)) return Math.round(Number(expr));
  const out = deps.roll(expr);
  return out.ok ? Math.max(0, Math.round(out.result.total)) : 0;
};

export interface TickResult {
  character: Record<string, unknown>;
  lines: string[];
  /** Perde a vez (só no início da ronda). */
  skip: boolean;
  changed: boolean;
}

/**
 * O que as condições de um personagem fazem num momento da sua ronda.
 * No fim da ronda também passam as rondas de duração; uma condição sem rondas restantes sai da ficha.
 */
export function turnTick(character: Record<string, unknown>, collections: readonly SheetCollection[], when: 'start' | 'end', deps: TurnDeps, who: string): TickResult {
  const rows = Array.isArray(character.conditions) ? (character.conditions as unknown[]) : [];
  const lines: string[] = [];
  let skip = false;
  let resources = Array.isArray(character.resources) ? (character.resources as unknown[]).map((r) => (isObj(r) ? { ...r } : r)) : [];
  let changed = false;
  const keep: unknown[] = [];
  const mods = modifiersOf(character, collections);
  const armor = armorOf(character, collections);

  for (const row of rows) {
    if (!isObj(row)) {
      keep.push(row);
      continue;
    }
    const entry = entryOf(collections, typeof row.ref === 'string' ? row.ref : '');
    const name = entry?.name ?? (typeof row.name === 'string' ? row.name : 'Condição');
    const stacks = stacksOf(row);
    let next: Record<string, unknown> | null = row;
    for (const effect of entry?.turnEffects ?? []) {
      if (effect.when !== when) continue;
      if (effect.kind === 'skip') {
        skip = true;
        lines.push(`${who} perde a vez (${name}).`);
        continue;
      }
      const index = resourceIndex({ resources }, effect.resource);
      if (index < 0) continue;
      const res = resources[index] as Record<string, unknown>;
      const cur = isNum(res.current) ? res.current : 0;
      const max = effectiveMax(String(res.name ?? ''), isNum(res.max) ? res.max : 0, mods);
      const rolled = amountOf(effect.amount ?? '0', deps) * stacks;
      const blocked = effect.kind === 'damage' && effect.armor ? Math.min(rolled, armor) : 0;
      const total = rolled - blocked;
      const value = effect.kind === 'damage' ? Math.max(0, cur - total) : Math.min(max || cur + total, cur + total);
      if (value !== cur) {
        resources = resources.map((r, i) => (i === index ? { ...res, current: value } : r));
        changed = true;
      }
      lines.push(`${name}: ${who} ${effect.kind === 'damage' ? 'perde' : 'recupera'} ${total} de ${String(res.name)}${blocked ? ` (a armadura travou ${blocked})` : ''} (${value}/${max}).`);
    }
    if (when === 'end' && entry?.duration && entry.duration > 0) {
      const left = (isNum(row.left) ? row.left : entry.duration) - 1;
      changed = true;
      if (left <= 0) {
        lines.push(`${name} terminou em ${who}.`);
        next = null;
      } else next = { ...row, left };
    }
    if (next) keep.push(next);
  }
  if (!changed && lines.length === 0) return { character, lines, skip, changed: false };
  return { character: { ...character, ...(resources.length ? { resources } : {}), ...(rows.length ? { conditions: keep } : {}) }, lines, skip, changed };
}

export interface AdvanceResult {
  state: TableState;
  text: string;
  /** Fichas que mudaram, para o mestre as atualizar na campanha. */
  touched: Array<{ characterId: string; playerId: string; character: Record<string, unknown> }>;
}

const sheetOf = (state: TableState, entry: RoundEntry): Sheet | undefined => (entry.characterId ? (state.sheets ?? []).find((s) => s.characterId === entry.characterId) : undefined);

function tickEntry(state: TableState, entry: RoundEntry, when: 'start' | 'end', deps: TurnDeps, lines: string[], touched: AdvanceResult['touched']): { state: TableState; skip: boolean } {
  const sheet = sheetOf(state, entry);
  if (!sheet) return { state, skip: false };
  const out = turnTick(sheet.character, state.sheetSystem ?? [], when, deps, entry.name);
  lines.push(...out.lines);
  if (!out.changed) return { state, skip: out.skip };
  const next: Sheet = { ...sheet, character: out.character };
  const i = touched.findIndex((t) => t.characterId === sheet.characterId);
  const record = { characterId: sheet.characterId, playerId: sheet.playerId, character: out.character };
  if (i >= 0) touched[i] = record;
  else touched.push(record);
  return { state: { ...state, sheets: (state.sheets ?? []).map((s) => (s.characterId === sheet.characterId ? next : s)) }, skip: out.skip };
}

/** O círculo de movimento do personagem passa a ser centrado onde ele está no início da sua vez. */
function resetOrigin(state: TableState, entry: RoundEntry): TableState {
  const mine = (t: Token) => (entry.tokenId ? t.id === entry.tokenId : !!entry.characterId && t.characterId === entry.characterId);
  let changed = false;
  const scenes = state.scenes.map((scene) => {
    if (!scene.tokens.some(mine)) return scene;
    changed = true;
    return { ...scene, tokens: scene.tokens.map((t) => (mine(t) ? { ...t, origin: { x: t.x, y: t.y } } : t)) };
  });
  return changed ? { ...state, scenes } : state;
}

/**
 * Passa a vez. `fromStart`: começa a primeira ronda (não há vez a terminar).
 * Percorre quem perde a vez por condições (no máximo uma volta completa).
 */
export function advanceRound(state: TableState, deps: TurnDeps, fromStart = false): AdvanceResult | { error: string } {
  const round = state.round;
  if (!round || !round.order.length) return { error: 'Escolhe primeiro quem joga e em que ordem.' };
  const lines: string[] = [];
  const touched: AdvanceResult['touched'] = [];
  let s = state;
  let index = fromStart ? -1 : round.current;
  let number = fromStart ? 1 : round.number;
  const order = round.order;
  if (!fromStart) {
    const ended = order[index];
    if (ended) s = tickEntry(s, ended, 'end', deps, lines, touched).state;
  }
  for (let i = 0; i < order.length; i++) {
    index += 1;
    if (index >= order.length) {
      index = 0;
      number += 1;
    }
    const entry = order[index]!;
    s = resetOrigin(s, entry);
    const start = tickEntry(s, entry, 'start', deps, lines, touched);
    s = start.state;
    if (!start.skip) break;
    s = tickEntry(s, entry, 'end', deps, lines, touched).state;
  }
  const who = order[index]!;
  const text = [`Ronda ${number} · vez de ${who.name}`, ...lines].join('\n');
  return { state: { ...s, round: { ...round, active: true, number, current: index } }, text, touched };
}

/** Texto curto de uma consequência («No início da vez: perde 1d4 de Vida»). */
export function describeTurnEffect(effect: SheetTurnEffect): string {
  const when = effect.when === 'start' ? 'No início da vez' : 'No fim da vez';
  if (effect.kind === 'skip') return `${when}: perde a vez`;
  return `${when}: ${effect.kind === 'damage' ? 'perde' : 'recupera'} ${effect.amount ?? '?'} de ${effect.resource || 'recurso'}`;
}

export interface DamageResult {
  character: Record<string, unknown>;
  /** Dano que passou a armadura e foi tirado. */
  taken: number;
  /** Pontos que a armadura travou. */
  blocked: number;
  resource: string;
  current: number;
  max: number;
}

/** Dano a um personagem: a armadura (1 a 20) tira pontos ao golpe, a não ser que se ignore. Devolve null se não há recurso. */
export function applyDamage(character: Record<string, unknown>, collections: readonly SheetCollection[], limits: SheetLimits | undefined, amount: number, resource: string | undefined, ignoreArmor: boolean): DamageResult | null {
  const resources = Array.isArray(character.resources) ? (character.resources as unknown[]) : [];
  const index = resourceIndex({ resources }, resource);
  if (index < 0) return null;
  const res = resources[index] as Record<string, unknown>;
  const cur = isNum(res.current) ? res.current : 0;
  const mods = modifiersOf(character, collections, limits);
  const max = effectiveMax(String(res.name ?? ''), isNum(res.max) ? res.max : 0, mods);
  const hit = Math.max(0, Math.round(amount));
  const blocked = ignoreArmor ? 0 : Math.min(hit, armorOf(character, collections, limits));
  const taken = hit - blocked;
  const current = Math.max(0, cur - taken);
  return { character: { ...character, resources: resources.map((r, i) => (i === index ? { ...res, current } : r)) }, taken, blocked, resource: String(res.name ?? ''), current, max };
}

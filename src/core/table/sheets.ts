import { cleanEffect, effectiveMax, modifiersOf } from './conditions';
import { cleanTurnEffect } from './rounds';
import { SHEET_TABS } from './types';
import type { Sheet, SheetCollection, SheetEntry, SheetLimits, SheetPatch, SheetTab } from './types';

/** Regras das fichas dos jogadores. Puro: sem Node nem DOM. */
export const SHEET_LIMITS = { rows: 100, str: 80, note: 300, notes: 2000, number: 1_000_000_000, json: 120_000, collections: 40, entries: 300 } as const;

export const SECTION_LABEL: Record<string, string> = {
  attributes: 'Atributos',
  skills: 'Perícias',
  resources: 'Recursos',
  conditions: 'Condições',
  abilities: 'Habilidades',
  inventory: 'Inventário',
  currency: 'Moedas',
  name: 'Nome',
  level: 'Nível',
  species: 'Espécie',
  class: 'Classe',
  notes: 'Notas',
};

/** O que o jogador pode mudar com a ficha bloqueada: só os valores de cada coisa. */
export const VALUE_FIELDS: Record<string, readonly string[]> = {
  resources: ['current'],
  currency: ['value'],
  inventory: ['quantity', 'equipped'],
};
const ROW_SECTIONS = ['attributes', 'skills', 'resources', 'conditions', 'abilities', 'inventory', 'currency'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= SHEET_LIMITS.number;
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Linha de uma secção, limpa: só as chaves conhecidas e com o tipo certo. */
export function sanitizeRow(section: string, raw: unknown): Record<string, unknown> | null {
  if (!isObj(raw)) return null;
  const out: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => value !== undefined && (out[key] = value);
  if (section === 'resources') {
    put('name', str(raw.name, 60));
    put('current', isNum(raw.current) ? raw.current : 0);
    put('max', isNum(raw.max) ? raw.max : 0);
    return out.name ? out : null;
  }
  if (section === 'inventory') {
    put('id', str(raw.id, 60));
    put('itemRef', str(raw.itemRef, SHEET_LIMITS.str));
    put('name', str(raw.name, 60));
    put('quantity', isNum(raw.quantity) ? raw.quantity : 1);
    put('equipped', typeof raw.equipped === 'boolean' ? raw.equipped : false);
    put('notes', str(raw.notes, SHEET_LIMITS.note));
    if (isNum(raw.weight)) put('weight', raw.weight);
    return out.itemRef || out.name ? out : null;
  }
  put('ref', str(raw.ref, SHEET_LIMITS.str));
  put('name', str(raw.name, 60));
  if (isNum(raw.value)) put('value', raw.value);
  put('note', str(raw.note, SHEET_LIMITS.note));
  return out.ref || out.name ? out : null;
}

export type PatchCheck = { ok: true } | { ok: false; error: string };
const no = (error: string): PatchCheck => ({ ok: false, error });

/** O que a ficha precisa de saber do sistema para fazer cumprir os limites de pontos. */
export interface PatchRules {
  collections?: readonly SheetCollection[];
  limits?: SheetLimits;
}

/**
 * Pode o jogador fazer esta alteração? Só muda vida, stamina (recursos), quantidade e equipado na mochila, e moedas; tudo o resto é do mestre.
 */
export function checkPatch(character: Record<string, unknown>, patch: SheetPatch, rules: PatchRules = {}): PatchCheck {
  const path = patch.path;
  if (!Array.isArray(path) || path.length === 0 || path.length > 3) return no('Alteração inválida.');
  const [section, index, field] = path as [string, number, string];

  if (path.length === 3) {
    const allowed = VALUE_FIELDS[section as string];
    const rows = (character as Record<string, unknown>)[section as string];
    if (!allowed?.includes(field as string)) return no('Esse campo está bloqueado: só o mestre o pode alterar.');
    if (!Array.isArray(rows) || !Number.isInteger(index) || index < 0 || index >= rows.length || !isObj(rows[index])) return no('Essa linha já não existe.');
    if (field === 'equipped') return typeof patch.value === 'boolean' ? { ok: true } : no('Valor inválido.');
    if (!isNum(patch.value)) return no('O valor tem de ser um número.');
    if (patch.value < 0 && field !== 'current') return no('O valor não pode ser negativo.');
    if (section === 'resources' && field === 'current') {
      // O máximo atual conta as condições (por ex. «Ferido: vida máxima ×0,5»).
      const row = rows[index] as Record<string, unknown>;
      if (isNum(row.max) && typeof row.name === 'string') {
        const max = effectiveMax(row.name, row.max, modifiersOf(character, rules.collections, rules.limits));
        if (patch.value > max) return no(`${row.name} não pode passar de ${max} (máximo atual).`);
      }
    }
    return { ok: true };
  }

  if (path.length === 1 && path[0] === 'inventory') return checkInventory(character.inventory, patch.value, rules);
  return no('Só o mestre pode alterar isso. Tu mudas a vida, a stamina, a mochila e as moedas.');
}

/** O jogador pode acrescentar itens (do sistema, ou um nome livre) e tirar os seus; um item que já tem só muda de quantidade e de equipado. */
function checkInventory(before: unknown, value: unknown, rules: PatchRules): PatchCheck {
  if (!Array.isArray(value) || value.length > SHEET_LIMITS.rows) return no(`No máximo ${SHEET_LIMITS.rows} itens.`);
  const clean = value.map((row) => sanitizeRow('inventory', row));
  if (clean.some((row) => !row)) return no('Há um item inválido.');
  const old = Array.isArray(before) ? before.filter(isObj) : [];
  const itemIds = new Set((rules.collections ?? []).filter((c) => c.role === 'items').flatMap((c) => c.entries.map((e) => e.id)));
  const seen = new Set<string>();
  for (const row of clean as Array<Record<string, unknown>>) {
    const prev = typeof row.id === 'string' ? old.find((o) => o.id === row.id) : undefined;
    if (typeof row.id === 'string') {
      if (seen.has(row.id)) return no('Há itens repetidos.');
      seen.add(row.id);
    }
    if (prev) {
      for (const k of ['itemRef', 'name', 'weight', 'notes']) if (JSON.stringify(prev[k]) !== JSON.stringify(row[k])) return no('Só o mestre muda um item que já tens (podes mudar a quantidade e se está equipado).');
      if ((Number(row.quantity) || 0) < 0) return no('A quantidade não pode ser negativa.');
      continue;
    }
    if (row.weight !== undefined) return no('Só o mestre define o peso de um item.');
    if (typeof row.itemRef === 'string' && row.itemRef && !itemIds.has(row.itemRef)) return no('Esse item não existe no sistema.');
    if (!row.itemRef && !row.name) return no('O item precisa de um nome.');
    if ((Number(row.quantity) || 0) < 0) return no('A quantidade não pode ser negativa.');
    row.equipped = false;
  }
  return { ok: true };
}

/** Normaliza o valor de uma alteração já verificada (o que se grava é sempre a versão limpa). */
export function cleanPatch(patch: SheetPatch): SheetPatch {
  const key = patch.path[0] as string;
  if (patch.path.length === 1 && (ROW_SECTIONS as readonly string[]).includes(key)) return { path: [key], value: (patch.value as unknown[]).map((r) => sanitizeRow(key, r)!) };
  if (patch.path.length === 1 && key === 'name') return { path: [key], value: String(patch.value).trim().slice(0, 60) };
  if (patch.path.length === 1 && (key === 'species' || key === 'class')) return { path: [key], value: String(patch.value).slice(0, SHEET_LIMITS.str) };
  if (patch.path.length === 1 && key === 'notes') return { path: [key], value: String(patch.value).slice(0, SHEET_LIMITS.notes) };
  return { path: [...patch.path], value: patch.value };
}

/** Aplica uma alteração sem mexer no original. */
export function applyPatch<T extends Record<string, unknown>>(character: T, patch: SheetPatch): T {
  const [first, ...rest] = patch.path;
  const copy: Record<string, unknown> = { ...character };
  if (rest.length === 0) {
    copy[first as string] = patch.value;
    return copy as T;
  }
  const rows = Array.isArray(copy[first as string]) ? [...(copy[first as string] as unknown[])] : [];
  const [index, field] = rest as [number, string];
  rows[index] = { ...(rows[index] as Record<string, unknown>), [field]: patch.value };
  copy[first as string] = rows;
  return copy as T;
}

export function systemNames(collections: readonly SheetCollection[] | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of collections ?? []) for (const e of c.entries) map.set(e.id, e.name);
  return map;
}

/** Nome legível de uma linha: o do sistema (por referência), o nome livre, ou a posição. */
export function rowName(row: unknown, names: ReadonlyMap<string, string>, index: number): string {
  if (!isObj(row)) return `n.º ${index + 1}`;
  const ref = (typeof row.ref === 'string' && row.ref) || (typeof row.itemRef === 'string' && row.itemRef) || '';
  return (ref && names.get(ref)) || (typeof row.name === 'string' && row.name) || ref || `n.º ${index + 1}`;
}

const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'sim' : 'não') : v === undefined || v === null ? '—' : String(v));

/** «Força (Atributos): 14 → 16», para a notificação do mestre. */
export function describePatch(before: Record<string, unknown>, patch: SheetPatch, names: ReadonlyMap<string, string>): string {
  const [section, index, field] = patch.path as [string, number, string];
  if (patch.path.length === 3) {
    const rows = before[section] as unknown[] | undefined;
    const row = rows?.[index];
    const old = isObj(row) ? row[field] : undefined;
    const what = field === 'equipped' ? 'equipado' : field === 'quantity' ? 'quantidade' : field === 'current' ? 'atual' : '';
    return `${rowName(row, names, index)} (${SECTION_LABEL[section] ?? section}${what ? `, ${what}` : ''}): ${show(old)} → ${show(patch.value)}`;
  }
  const label = SECTION_LABEL[section] ?? section;
  if (section === 'inventory' && Array.isArray(patch.value)) {
    const was = Array.isArray(before.inventory) ? (before.inventory as unknown[]).filter(isObj) : [];
    const now = (patch.value as unknown[]).filter(isObj);
    const nameOf = (r: Record<string, unknown>) => rowName(r, names, 0);
    const added = now.filter((r) => !was.some((o) => o.id === r.id)).map(nameOf);
    const removed = was.filter((o) => !now.some((r) => r.id === o.id)).map(nameOf);
    return `Mochila: ${[added.length ? `acrescentou ${added.join(', ')}` : '', removed.length ? `tirou ${removed.join(', ')}` : ''].filter(Boolean).join('; ') || 'sem alterações'}`;
  }
  if (Array.isArray(patch.value)) {
    const old = Array.isArray(before[section]) ? (before[section] as unknown[]).length : 0;
    return `${label}: ${old} → ${patch.value.length} ${patch.value.length === 1 ? 'linha' : 'linhas'}`;
  }
  return `${label}: ${show(before[section])} → ${show(patch.value)}`;
}

const DICE_EXPR = /^[0-9dDkKhHlL+\-* ()]{1,40}$/;
export const cleanDice = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() && DICE_EXPR.test(v.trim()) ? v.trim() : undefined);

/** Aceita só índices bem formados vindos do mestre. */
export function sanitizeCollections(raw: unknown): SheetCollection[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, SHEET_LIMITS.collections).flatMap((c) => {
    if (!isObj(c) || typeof c.key !== 'string' || !Array.isArray(c.entries)) return [];
    const entries = c.entries.slice(0, SHEET_LIMITS.entries).flatMap((e) => {
      if (!isObj(e) || typeof e.id !== 'string' || typeof e.name !== 'string') return [];
      const entry: SheetEntry = { id: e.id.slice(0, 80), name: e.name.slice(0, 80) };
      if (isNum(e.max)) entry.max = e.max;
      if (isNum(e.min)) entry.min = e.min;
      if (typeof e.summary === 'string' && e.summary.trim()) entry.summary = e.summary.trim().slice(0, 300);
      if (isNum(e.movement) && e.movement >= 0 && e.movement <= 1000) entry.movement = e.movement;
      if (isNum(e.armor) && e.armor > 0) entry.armor = Math.min(20, Math.round(e.armor));
      if (isNum(e.bonusMax) && e.bonusMax > 0 && e.bonusMax <= 1000) entry.bonusMax = Math.floor(e.bonusMax);
      if (isNum(e.weight) && e.weight > 0 && e.weight <= 100000) entry.weight = Math.round(e.weight * 100) / 100;
      if (Array.isArray(e.effects)) {
        const effects = e.effects.slice(0, 8).flatMap((raw) => cleanEffect(raw) ?? []);
        if (effects.length) entry.effects = effects;
      }
      if (typeof e.image === 'string' && /^[a-f0-9]{16,64}\.(png|jpg|webp|gif)$/.test(e.image)) entry.image = e.image;
      if (isNum(e.duration) && e.duration > 0 && e.duration <= 1000) entry.duration = Math.floor(e.duration);
      if (Array.isArray(e.turnEffects)) {
        const turnEffects = e.turnEffects.slice(0, 8).flatMap((raw) => cleanTurnEffect(raw) ?? []);
        if (turnEffects.length) entry.turnEffects = turnEffects;
      }
      const dice = cleanDice(e.dice);
      if (dice) entry.dice = dice;
      if (typeof e.bonusRef === 'string' && e.bonusRef) entry.bonusRef = e.bonusRef.slice(0, 80);
      if (Array.isArray(e.uses)) {
        const uses = e.uses.slice(0, 12).flatMap((u) => {
          const d = isObj(u) ? cleanDice(u.dice) : undefined;
          if (!isObj(u) || typeof u.name !== 'string' || !u.name.trim() || !d) return [];
          return [{ name: u.name.slice(0, 60), dice: d, ...(typeof u.bonusRef === 'string' && u.bonusRef ? { bonusRef: u.bonusRef.slice(0, 80) } : {}), ...(typeof u.bonusRef2 === 'string' && u.bonusRef2 ? { bonusRef2: u.bonusRef2.slice(0, 80) } : {}), ...(typeof u.bonusRef3 === 'string' && u.bonusRef3 ? { bonusRef3: u.bonusRef3.slice(0, 80) } : {}) }];
        });
        if (uses.length) entry.uses = uses;
      }
      return [entry];
    });
    return [{ key: c.key.slice(0, 60), label: String(c.label ?? c.key).slice(0, 60), role: typeof c.role === 'string' ? c.role.slice(0, 30) : '', entries }];
  });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * O que os OUTROS jogadores podem ver de uma ficha: só os separadores que o dono não escondeu.
 * O filtro corre no servidor; o que fica escondido nunca chega ao cliente de quem não é dono.
 */
export function publicSheet(sheet: Sheet, collections: readonly SheetCollection[]): Sheet {
  const hidden = new Set<SheetTab>((sheet.hidden ?? []).filter((t) => (SHEET_TABS as readonly string[]).includes(t)));
  const c = sheet.character;
  const out: Record<string, unknown> = { id: c.id, name: c.name };
  const used = new Set(['id', 'name', 'image', 'level', 'class', 'species', 'resources', 'attributes', 'skills', 'inventory', 'currency']);
  if (!hidden.has('resumo')) for (const k of ['image', 'level', 'class', 'species', 'resources']) if (k in c) out[k] = c[k];
  if (!hidden.has('atributos') && 'attributes' in c) out.attributes = c.attributes;
  if (!hidden.has('pericias') && 'skills' in c) out.skills = c.skills;
  if (!hidden.has('mochila') && 'currency' in c) out.currency = c.currency;
  if (Array.isArray(c.inventory) && (!hidden.has('mochila') || !hidden.has('armas'))) {
    const isWeapon = (row: unknown) => {
      if (!isRecord(row) || typeof row.itemRef !== 'string') return false;
      for (const col of collections) {
        const entry = col.entries.find((e) => e.id === row.itemRef);
        if (entry) return !!entry.uses?.length;
      }
      return false;
    };
    out.inventory = c.inventory.filter((row) => (isWeapon(row) ? !hidden.has('armas') : !hidden.has('mochila')));
  }
  if (!hidden.has('ficha')) for (const k of Object.keys(c)) if (!used.has(k)) out[k] = c[k];
  return { characterId: sheet.characterId, playerId: sheet.playerId, character: out, hidden: [...hidden] };
}

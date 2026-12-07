import { cleanEffect, limitsFor } from './conditions';
import { cleanDice } from './sheets';
import type { SheetCollection, SheetEffect, SheetEntry, SheetLimits } from './types';

/** Limites de pontos das fichas. Puro: sem Node nem DOM. */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const LIMIT_KEYS = ['attributeMax', 'skillMax', 'attributePoints', 'skillPoints', 'abilityMax', 'bonusMax'] as const;
const MAX_LIMIT = 1_000_000;

/** Só números inteiros positivos; o resto é ignorado (limite não definido = sem limite). */
export function cleanLimits(raw: unknown): SheetLimits {
  const out: SheetLimits = {};
  if (!isObj(raw)) return out;
  for (const key of LIMIT_KEYS) {
    const value = raw[key];
    if (isNum(value) && value > 0 && value <= MAX_LIMIT) out[key] = Math.floor(value);
  }
  // O movimento base conta-se em casas e aceita meias casas (4,5).
  if (isNum(raw.baseMovement) && raw.baseMovement > 0 && raw.baseMovement <= 1000) out.baseMovement = Math.round(raw.baseMovement * 2) / 2;
  // Ataque com as mãos.
  const unarmed = cleanDice(raw.unarmedDice);
  if (unarmed) out.unarmedDice = unarmed;
  const refs = [raw.unarmedBonusRef, raw.unarmedBonusRef2, raw.unarmedBonusRef3].filter((r): r is string => typeof r === 'string' && r.trim() !== '').map((r) => r.slice(0, 80));
  if (refs.length) out.unarmedRefs = refs;
  // Peso: faixas «sob peso / ideal / sobrepeso» e o que cada uma muda.
  if (isNum(raw.weightIdeal) && raw.weightIdeal > 0 && raw.weightIdeal <= MAX_LIMIT) out.weightIdeal = Math.round(raw.weightIdeal * 100) / 100;
  if (isNum(raw.weightMax) && raw.weightMax > 0 && raw.weightMax <= MAX_LIMIT) out.weightMax = Math.round(raw.weightMax * 100) / 100;
  const list = (v: unknown): SheetEffect[] => (Array.isArray(v) ? v.slice(0, 8).flatMap((e) => cleanEffect(e) ?? []) : []);
  const fx = isObj(raw.weightEffects) ? raw.weightEffects : {};
  const under = list(raw.weightUnderEffects ?? fx.under);
  const ideal = list(raw.weightIdealEffects ?? fx.ideal);
  const over = list(raw.weightOverEffects ?? fx.over);
  if (under.length || ideal.length || over.length) out.weightEffects = { ...(under.length ? { under } : {}), ...(ideal.length ? { ideal } : {}), ...(over.length ? { over } : {}) };
  return out;
}

export function entryOf(collections: readonly SheetCollection[] | undefined, ref: unknown): SheetEntry | undefined {
  if (typeof ref !== 'string' || !ref) return undefined;
  for (const c of collections ?? []) {
    const found = c.entries.find((e) => e.id === ref);
    if (found) return found;
  }
  return undefined;
}

export interface Bounds {
  min?: number;
  max?: number;
}

/** Mínimo e máximo de uma linha da ficha: o da própria entrada manda; senão vale o limite geral do sistema. */
export function boundsFor(section: string, row: unknown, collections: readonly SheetCollection[] | undefined, limits: SheetLimits | undefined): Bounds {
  if (section !== 'attributes' && section !== 'skills') return {};
  const entry = entryOf(collections, isObj(row) ? row.ref : undefined);
  const general = section === 'attributes' ? limits?.attributeMax : limits?.skillMax;
  const bounds: Bounds = {};
  const max = isNum(entry?.max) ? entry!.max : general;
  if (isNum(max)) bounds.max = max;
  if (isNum(entry?.min)) bounds.min = entry!.min;
  return bounds;
}

/** Pontos total a distribuir numa secção (só atributos e perícias têm orçamento). */
export const budgetFor = (section: string, limits: SheetLimits | undefined): number | undefined => (section === 'attributes' ? limits?.attributePoints : section === 'skills' ? limits?.skillPoints : undefined);

/** Pontos já gastos numa secção: a soma dos valores das linhas. */
export const pointsUsed = (rows: readonly unknown[]): number => rows.reduce<number>((sum, row) => sum + (isObj(row) && isNum(row.value) ? row.value : 0), 0);

const LABEL: Record<string, string> = { attributes: 'Atributos', skills: 'Perícias', abilities: 'Habilidades' };

/**
 * Verifica uma lista inteira de linhas (ficha em criação): máximos por linha, pontos totais e número de habilidades.
 * Devolve a mensagem do primeiro problema, ou null se estiver tudo dentro dos limites.
 */
export function checkRows(section: string, rows: readonly unknown[], collections: readonly SheetCollection[] | undefined, limits: SheetLimits | undefined, nameOf: (row: unknown, index: number) => string = (_r, i) => `n.º ${i + 1}`): string | null {
  if (section === 'abilities') {
    return isNum(limits?.abilityMax) && rows.length > limits!.abilityMax ? `Habilidades: no máximo ${limits!.abilityMax}.` : null;
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const value = isObj(row) && isNum(row.value) ? row.value : 0;
    const { min, max } = boundsFor(section, row, collections, limits);
    if (max !== undefined && value > max) return `${nameOf(row, i)} não pode passar de ${max}.`;
    if (min !== undefined && value < min) return `${nameOf(row, i)} não pode ficar abaixo de ${min}.`;
  }
  const budget = budgetFor(section, limits);
  if (budget !== undefined) {
    const used = pointsUsed(rows);
    if (used > budget) return `${LABEL[section] ?? section}: gastaste ${used} pontos e o limite é ${budget}.`;
  }
  return null;
}

/** Põe os valores de atributos e perícias dentro dos limites do sistema (para fichas que já vinham fora deles). */
export function clampCharacter(character: Record<string, unknown>, collections: readonly SheetCollection[] | undefined, systemLimits: SheetLimits | undefined): Record<string, unknown> {
  const limits = limitsFor(systemLimits, character);
  let out = character;
  for (const section of ['attributes', 'skills']) {
    const rows = out[section];
    if (!Array.isArray(rows)) continue;
    let touched = false;
    const next = rows.map((row) => {
      if (!isObj(row) || !isNum(row.value)) return row;
      const { min, max } = boundsFor(section, row, collections, limits);
      let value = row.value;
      if (max !== undefined && value > max) value = max;
      if (min !== undefined && value < min) value = min;
      if (value === row.value) return row;
      touched = true;
      return { ...row, value };
    });
    if (touched) out = { ...out, [section]: next };
  }
  return out;
}

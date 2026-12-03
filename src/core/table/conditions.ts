import { boundsFor, entryOf } from './limits';
import type { SheetCollection, SheetEffect, SheetLimits } from './types';

/**
 * Condições com efeitos: o sistema diz o que cada condição faz (menos movimento, +1 numa perícia, metade da vida máxima…)
 * e a ficha aplica-o enquanto o personagem tiver a condição. Puro e testado: sem Node nem DOM.
 */
export const EFFECT_TARGETS = ['movement', 'attribute', 'skill', 'resource', 'tests', 'armor'] as const;
/** Armadura: proteção contra dano, de 0 (nenhuma) a 20. */
export const ARMOR_MAX = 20;
export const EFFECT_MODES = ['add', 'mul'] as const;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Soma e produto acumulados: valor final = (base + add) × mul. */
export interface Mod {
  add: number;
  mul: number;
}
const none = (): Mod => ({ add: 0, mul: 1 });

export interface Modifiers {
  movement: Mod;
  /** Armadura: o que as espécies, carreiras, condições e itens equipados somam ou multiplicam. */
  armor: Mod;
  /** Máximo de cada atributo/perícia da ficha (limite do sistema): o valor final nunca o passa. */
  caps: Map<string, number>;
  /** Bónus (ou penalização) somado a todos os testes. */
  tests: number;
  /** Atributos e perícias, pelo id da entrada do sistema. */
  byRef: Map<string, Mod>;
  /** Máximo dos recursos (Vida, Mana…), pelo nome em minúsculas. */
  resources: Map<string, Mod>;
  /** O que está a mexer na ficha: condição → efeitos, para mostrar ao jogador. */
  active: Array<{ ref: string; name: string; summary?: string; stacks: number; effects: SheetEffect[]; /** De onde vem: a espécie, a carreira ou uma condição. */ source: 'species' | 'class' | 'condition' | 'weight' }>;
}

/** Nível da condição: o «valor» da linha, no mínimo 1 (uma condição sem número conta uma vez). */
export const stacksOf = (row: Record<string, unknown>): number => Math.max(1, isNum(row.value) ? Math.floor(row.value) : 0);

const merge = (into: Mod, effect: SheetEffect, stacks: number) => {
  if (effect.mode === 'mul') into.mul *= Math.pow(effect.value, stacks);
  else into.add += effect.value * stacks;
};
const mod = (map: Map<string, Mod>, key: string): Mod => {
  let m = map.get(key);
  if (!m) map.set(key, (m = none()));
  return m;
};

export type WeightBand = 'under' | 'ideal' | 'over';
export const WEIGHT_LABEL: Record<WeightBand, string> = { under: 'SOB PESO', ideal: 'PESO IDEAL', over: 'SOBREPESO' };

/** Campos da ficha com que SÓ o mestre afina os limites de cada personagem (sobrepõem os do sistema). */
export const CHARACTER_LIMIT_KEYS = ['attributePoints', 'skillPoints', 'abilityMax', 'weightIdeal', 'weightMax'] as const;
export function limitsFor(limits: SheetLimits | undefined, character: Record<string, unknown> | undefined): SheetLimits {
  const out: SheetLimits = { ...(limits ?? {}) };
  if (!character) return out;
  for (const k of CHARACTER_LIMIT_KEYS) {
    const v = character[k];
    if (isNum(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** Peso transportado (soma de quantidade × peso de cada item) e a faixa em que está. Sem limites de peso no sistema, devolve null. */
export function weightLoad(character: Record<string, unknown>, collections: readonly SheetCollection[] | undefined, systemLimits?: SheetLimits): { weight: number; band: WeightBand; ideal: number; max: number } | null {
  const limits = limitsFor(systemLimits, character);
  if (!isNum(limits?.weightMax) && !isNum(limits?.weightIdeal)) return null;
  const items = Array.isArray(character.inventory) ? character.inventory : [];
  let weight = 0;
  for (const row of items) {
    if (!isObj(row)) continue;
    const each = isNum(row.weight) ? row.weight : entryOf(collections, row.itemRef)?.weight ?? 0;
    const qty = isNum(row.quantity) ? Math.max(0, row.quantity) : 1;
    weight += each * qty;
  }
  weight = Math.round(weight * 100) / 100;
  const ideal = limits?.weightIdeal ?? 0;
  const max = limits?.weightMax ?? Number.POSITIVE_INFINITY;
  const band: WeightBand = weight > max ? 'over' : weight < ideal ? 'under' : 'ideal';
  return { weight, band, ideal, max: Number.isFinite(max) ? max : ideal };
}

export function modifiersOf(character: Record<string, unknown>, collections: readonly SheetCollection[] | undefined, limits?: SheetLimits): Modifiers {
  const out: Modifiers = { movement: none(), armor: none(), caps: new Map(), tests: 0, byRef: new Map(), resources: new Map(), active: [] };
  const apply = (entry: { name: string; summary?: string; effects?: SheetEffect[] } | undefined, ref: string, stacks: number, source: 'species' | 'class' | 'condition' | 'weight') => {
    if (!entry?.effects?.length) return;
    out.active.push({ ref, name: entry.name, ...(entry.summary ? { summary: entry.summary } : {}), stacks, effects: entry.effects, source });
    for (const effect of entry.effects) {
      if (effect.target === 'movement') merge(out.movement, effect, stacks);
      else if (effect.target === 'armor') merge(out.armor, effect, stacks);
      else if (effect.target === 'tests') out.tests += effect.mode === 'add' ? effect.value * stacks : 0;
      else if ((effect.target === 'attribute' || effect.target === 'skill') && effect.ref) merge(mod(out.byRef, effect.ref), effect, stacks);
      else if (effect.target === 'resource' && effect.name) merge(mod(out.resources, effect.name.trim().toLowerCase()), effect, stacks);
    }
  };
  // Características da espécie e da carreira/classe: aplicam-se sozinhas, sem ninguém as ativar.
  for (const [key, source] of [['species', 'species'], ['class', 'class']] as const) {
    const ref = typeof character[key] === 'string' ? (character[key] as string) : '';
    if (ref) apply(entryOf(collections, ref), ref, 1, source);
  }
  const rows = Array.isArray(character.conditions) ? character.conditions : [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const ref = typeof row.ref === 'string' ? row.ref : '';
    apply(entryOf(collections, ref), ref, stacksOf(row), 'condition');
  }
  // Peso transportado: a faixa (sob peso, ideal, sobrepeso) aplica os efeitos que o sistema configurou.
  const load = weightLoad(character, collections, limits);
  if (load) {
    const effects = limits?.weightEffects?.[load.band];
    if (effects?.length) apply({ name: WEIGHT_LABEL[load.band], effects }, 'weight', 1, 'weight');
  }
  // O LIMITE DOS BÓNUS é o da SOMA de todos os bónus de um mesmo valor (espécie + carreira + condições), não de cada um.
  for (const [ref, m] of out.byRef) {
    const cap = entryOf(collections, ref)?.bonusMax ?? limits?.bonusMax;
    if (isNum(cap) && m.add > cap) m.add = cap;
  }
  // O valor final de um atributo/perícia nunca passa do máximo que o sistema impõe (da própria entrada ou o geral).
  for (const section of ['attributes', 'skills'] as const) {
    const list = character[section];
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!isObj(row) || typeof row.ref !== 'string') continue;
      const { max } = boundsFor(section, row, collections, limits);
      if (isNum(max)) out.caps.set(row.ref, max);
    }
  }
  return out;
}

/** Armadura total (0 a 20): a da ficha, mais itens equipados, espécie, carreira e condições. */
export function armorOf(character: Record<string, unknown>, collections: readonly SheetCollection[] | undefined, systemLimits?: SheetLimits): number {
  const limits = limitsFor(systemLimits, character);
  // A armadura só existe quando há peças equipadas (1 a 20 cada, somam-se). Espécie, carreira e condições só a aumentam ou diminuem se houver armadura equipada. Mínimo 0, máximo 20.
  let worn = 0;
  for (const row of Array.isArray(character.inventory) ? character.inventory : []) {
    if (!isObj(row) || row.equipped !== true) continue;
    const armor = entryOf(collections, row.itemRef)?.armor;
    if (isNum(armor) && armor > 0) worn += Math.min(ARMOR_MAX, armor);
  }
  if (worn <= 0) return 0;
  const m = modifiersOf(character, collections, limits).armor;
  return Math.max(0, Math.min(ARMOR_MAX, Math.round(applyMod(worn, { add: m.add, mul: m.mul }) + (isNum(character.armorAdjust) ? character.armorAdjust : 0))));
}

export const applyMod = (base: number, m: Mod | undefined): number => (m ? (base + m.add) * m.mul : base);

/** Valor de um atributo ou perícia depois das condições. */
export const effectiveValue = (value: number, ref: string, mods: Modifiers): number => {
  const result = Math.round(applyMod(value, mods.byRef.get(ref)));
  const cap = mods.caps.get(ref);
  return cap !== undefined && result > cap ? cap : result;
};

/** Máximo de um recurso depois das condições. */
export const effectiveMax = (name: string, max: number, mods: Modifiers): number => Math.max(0, Math.round(applyMod(max, mods.resources.get(name.trim().toLowerCase()))));

/**
 * Movimento por turno, em casas, ou undefined se o sistema não define (então não há limite).
 * Base: o que a própria ficha diz, senão a espécie, senão a classe, senão o valor base do sistema; depois as condições.
 */
export const MOVEMENT_DEFAULT = 6;
export function movementOf(character: Record<string, unknown>, collections: readonly SheetCollection[] | undefined, systemLimits?: SheetLimits): number {
  const limits = limitsFor(systemLimits, character);
  // Movimento = base do sistema (casas por turno) + o que a espécie, a carreira, as condições e o peso somam ou tiram. Mínimo 1.
  const base = limits?.baseMovement ?? MOVEMENT_DEFAULT;
  // O mestre pode ajustar o valor atual (+1/−1 na ficha): `movementAdjust`.
  const adjust = isNum(character.movementAdjust) ? character.movementAdjust : 0;
  const moved = Math.max(1, Math.round((applyMod(base, modifiersOf(character, collections, limits).movement) + adjust) * 2) / 2);
  return moved;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n).replace('-', '−'));

/** Texto curto de um efeito («Movimento −2», «Vida máx. ×0,5»). */
export function describeEffect(effect: SheetEffect, names: ReadonlyMap<string, string>): string {
  const what =
    effect.target === 'movement' ? 'Movimento' : effect.target === 'armor' ? 'Armadura' : effect.target === 'tests' ? 'Todos os testes' : effect.target === 'resource' ? `${effect.name ?? 'Recurso'} máx.` : names.get(effect.ref ?? '') ?? effect.ref ?? '?';
  return effect.mode === 'mul' ? `${what} ×${String(effect.value).replace('.', ',')}` : `${what} ${signed(effect.value)}`;
}

/** Limpa um efeito vindo de um ficheiro: alvo e modo conhecidos, valor finito e contido. */
export function cleanEffect(raw: unknown): SheetEffect | null {
  if (!isObj(raw)) return null;
  const target = (EFFECT_TARGETS as readonly unknown[]).includes(raw.target) ? (raw.target as SheetEffect['target']) : null;
  const value = typeof raw.value === 'number' ? raw.value : typeof raw.value === 'string' && raw.value.trim() !== '' ? Number(raw.value) : NaN;
  if (!target || !Number.isFinite(value)) return null;
  const effect: SheetEffect = { target, mode: raw.mode === 'mul' ? 'mul' : 'add', value: Math.max(-1000, Math.min(1000, value)) };
  if (typeof raw.ref === 'string' && raw.ref) effect.ref = raw.ref.slice(0, 80);
  if (typeof raw.name === 'string' && raw.name.trim()) effect.name = raw.name.trim().slice(0, 60);
  if ((target === 'attribute' || target === 'skill') && !effect.ref) return null;
  if (target === 'resource' && !effect.name) return null;
  return effect;
}

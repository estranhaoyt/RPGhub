import { effectiveValue, modifiersOf, type Modifiers } from './conditions';
import type { Sheet, SheetCollection, SheetEntry, SheetLimits } from './types';

/** Testes e usos que uma ficha pode rolar, com o bónus já calculado a partir da própria ficha. Puro e testado. */
export interface RollOption {
  /** Nome que aparece no botão e na conversa («Atletismo»). */
  label: string;
  /** Expressão pronta, sem o bónus manual (ex.: 1d20+3). */
  expr: string;
  /** De onde veio o bónus, para mostrar ao jogador («Perícia +3, Força +2»). */
  breakdown: string;
  /** Só nos testes da ficha: de que secção vem (atributos ou perícias). */
  section?: 'attributes' | 'skills';
  /** Id da entrada do sistema que se está a rolar (perícia, atributo, item, habilidade): as tabelas de acaso ligam-se a ele. */
  ref?: string;
}

const isRow = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Valor da ficha para uma entrada do sistema, procurando em atributos e perícias. */
export function sheetValue(character: Record<string, unknown>, ref: string, mods?: Modifiers): number | null {
  for (const section of ['attributes', 'skills'] as const) {
    const rows = character[section];
    if (!Array.isArray(rows)) continue;
    const row = rows.find((r) => isRow(r) && r.ref === ref);
    if (isRow(row)) return mods ? effectiveValue(num(row.value), ref, mods) : num(row.value);
  }
  return null;
}

const signed = (n: number) => (n === 0 ? '' : n > 0 ? `+${n}` : String(n));

export function withBonus(dice: string, bonus: number, manual = 0): string {
  return `${dice}${signed(bonus + manual)}`;
}

export function findEntry(collections: readonly SheetCollection[], ref: string): { entry: SheetEntry; collection: SheetCollection } | null {
  for (const collection of collections) {
    const entry = collection.entries.find((e) => e.id === ref);
    if (entry) return { entry, collection };
  }
  return null;
}

const nameOf = (collections: readonly SheetCollection[], ref: string) => findEntry(collections, ref)?.entry.name ?? ref;

function bonusFor(character: Record<string, unknown>, collections: readonly SheetCollection[], ref: string | undefined | Array<string | undefined>, extra?: string, limits?: SheetLimits): { bonus: number; parts: string[] } {
  let bonus = 0;
  const parts: string[] = [];
  const mods = modifiersOf(character, collections, limits);
  for (const r of [...(Array.isArray(ref) ? ref : [ref]), extra]) {
    if (!r) continue;
    const v = sheetValue(character, r, mods);
    if (v === null) continue;
    bonus += v;
    if (v !== 0) parts.push(`${nameOf(collections, r)} ${signed(v)}`);
  }
  return { bonus, parts };
}

/** Todos os testes de atributos e perícias da ficha: «Atletismo», «Carisma»… */
export function testsOf(sheet: Sheet, collections: readonly SheetCollection[], defaultDice: string, limits?: SheetLimits): RollOption[] {
  const out: RollOption[] = [];
  for (const section of ['attributes', 'skills'] as const) {
    const rows = sheet.character[section];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!isRow(row)) continue;
      const ref = typeof row.ref === 'string' ? row.ref : '';
      const found = ref ? findEntry(collections, ref) : null;
      const label = found?.entry.name ?? (typeof row.name === 'string' ? row.name : ref);
      if (!label) continue;
      const mods = modifiersOf(sheet.character, collections, limits);
      const own = ref ? effectiveValue(num(row.value), ref, mods) : num(row.value);
      // A perícia soma o seu valor e o do atributo que o sistema lhe associa; um atributo só o seu.
      const { bonus: extra, parts } = bonusFor(sheet.character, collections, found?.entry.bonusRef, undefined, limits);
      const total = own + extra + mods.tests;
      out.push({ section, ...(ref ? { ref } : {}), label, expr: withBonus(found?.entry.dice ?? defaultDice, total), breakdown: [own !== 0 ? `${label} ${signed(own)}` : '', ...parts, mods.tests !== 0 ? `condições ${signed(mods.tests)}` : ''].filter(Boolean).join(', ') || 'sem bónus' });
    }
  }
  return out;
}

export interface WeaponOption {
  rowIndex: number;
  itemName: string;
  quantity: number;
  equipped: boolean;
  uses: Array<RollOption & { use: string }>;
}

/** Os itens da mochila que o sistema diz que se podem usar (têm «usos» com dado), com cada uso já calculado. */
export function weaponsOf(sheet: Sheet, collections: readonly SheetCollection[], limits?: SheetLimits): WeaponOption[] {
  const rows = sheet.character.inventory;
  if (!Array.isArray(rows)) return [];
  const out: WeaponOption[] = [];
  rows.forEach((row, rowIndex) => {
    if (!isRow(row) || typeof row.itemRef !== 'string') return;
    const found = findEntry(collections, row.itemRef);
    if (!found?.entry.uses?.length) return;
    const uses = found.entry.uses.map((u) => {
      const { bonus, parts } = bonusFor(sheet.character, collections, [u.bonusRef, u.bonusRef2, u.bonusRef3], undefined, limits);
      return { use: u.name, ref: String(row.itemRef), label: `${found.entry.name} — ${u.name}`, expr: withBonus(u.dice, bonus), breakdown: parts.join(', ') || 'sem bónus' };
    });
    out.push({ rowIndex, itemName: found.entry.name, quantity: num(row.quantity), equipped: row.equipped === true, uses });
  });
  return out;
}

/** Ataque com as mãos: o sistema define o dado e o que soma. Sem dado definido, não há ataque. */
export function unarmedOf(sheet: Sheet, collections: readonly SheetCollection[], limits?: SheetLimits): (RollOption & { use: string }) | null {
  if (!limits?.unarmedDice) return null;
  const { bonus, parts } = bonusFor(sheet.character, collections, limits.unarmedRefs ?? [], undefined, limits);
  return { use: 'Mãos', label: 'Ataque com as mãos', expr: withBonus(limits.unarmedDice, bonus), breakdown: parts.join(', ') || 'sem bónus' };
}

/** Junta o bónus manual a uma opção já calculada. */
export const rollWithManual = (option: RollOption, manual: number): string => {
  if (!manual) return option.expr;
  const m = /^(.*?)([+-]\d+)?$/.exec(option.expr)!;
  return withBonus(m[1]!, Number(m[2] ?? 0), manual);
};

export interface AbilityOption {
  rowIndex: number;
  name: string;
  summary?: string;
  image?: string;
  note?: string;
  /** Rolagens configuradas no sistema para esta habilidade (vazio = só descritiva). */
  uses: Array<RollOption & { use: string }>;
}

/** As habilidades da ficha, com as rolagens que o sistema lhes deu (dado + bónus da própria ficha). */
export function abilitiesOf(sheet: Sheet, collections: readonly SheetCollection[], limits?: SheetLimits): AbilityOption[] {
  const rows = sheet.character.abilities;
  if (!Array.isArray(rows)) return [];
  const out: AbilityOption[] = [];
  rows.forEach((row, rowIndex) => {
    if (!isRow(row)) return;
    const ref = typeof row.ref === 'string' ? row.ref : '';
    const found = ref ? findEntry(collections, ref) : null;
    const name = found?.entry.name ?? (typeof row.name === 'string' ? row.name : ref);
    if (!name) return;
    const uses = (found?.entry.uses ?? []).map((u) => {
      const { bonus, parts } = bonusFor(sheet.character, collections, [u.bonusRef, u.bonusRef2, u.bonusRef3], undefined, limits);
      return { use: u.name, ...(ref ? { ref } : {}), label: `${name} — ${u.name}`, expr: withBonus(u.dice, bonus), breakdown: parts.join(', ') || 'sem bónus' };
    });
    out.push({ rowIndex, name, ...(found?.entry.summary ? { summary: found.entry.summary } : {}), ...(found?.entry.image ? { image: found.entry.image } : {}), ...(typeof row.note === 'string' && row.note ? { note: row.note } : {}), uses });
  });
  return out;
}

import type { RollResult } from './dice';

/**
 * Tabelas de acaso: intervalos de valores ligados a resultados (magias, itens, consequências…), no estilo da
 * Wild/Chaos Magic. Uma tabela pode ser rolada à mão ou disparar sozinha quando alguém rola dados.
 * Puro: sem Node nem DOM.
 */
export interface ChanceEntry {
  from: number;
  to: number;
  text: string;
  /** Opcional: id de uma entrada do sistema (magia, item, criatura…) a que este intervalo corresponde. */
  ref?: string;
  note?: string;
}

export type ChanceTrigger = 'none' | 'chance' | 'natural';

export interface ChanceTable {
  id: string;
  name: string;
  /** Dado rolado na tabela (ex.: 1d100). */
  dice: string;
  entries: ChanceEntry[];
  trigger: ChanceTrigger;
  /** «chance»: probabilidade, em %, de disparar em cada rolagem. */
  chance?: number;
  /** «natural»: faces que disparam (ex.: 1 ou 1,20) no dado de `sides` faces. */
  values?: number[];
  sides?: number;
  /** Só quando se rola uma destas entradas do sistema (magia, perícia, atributo, item). Vazio = qualquer rolagem. */
  onRefs?: string[];
  /** Antigo: só rolagens cuja etiqueta contenha este texto. */
  onLabel?: string;
  /** O resultado só aparece ao mestre. */
  secret?: boolean;
  active: boolean;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const MAX_TABLES = 40;
export const MAX_ENTRIES = 300;

/** «1, 20, 5-6» → [1, 20, 5, 6]. */
export function parseValues(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.filter(isNum).map(Math.round).slice(0, 100);
  if (!str(raw, 200)) return [];
  const out = new Set<number>();
  for (const part of str(raw, 200).split(/[,;\s]+/)) {
    const range = part.match(/^(-?\d+)\s*[-–]\s*(-?\d+)$/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      for (let n = Math.min(a, b); n <= Math.max(a, b) && out.size < 100; n++) out.add(n);
    } else if (/^-?\d+$/.test(part)) out.add(Number(part));
  }
  return [...out].sort((x, y) => x - y);
}

function cleanEntry(raw: unknown): ChanceEntry | null {
  if (!isObj(raw)) return null;
  const text = str(raw.text, 400);
  const a = isNum(raw.from) ? Math.round(raw.from) : isNum(raw.to) ? Math.round(raw.to) : null;
  if (!text || a === null) return null;
  const b = isNum(raw.to) ? Math.round(raw.to) : a;
  const ref = str(raw.ref, 80);
  const note = str(raw.note, 400);
  return { from: Math.min(a, b), to: Math.max(a, b), text, ...(ref ? { ref } : {}), ...(note ? { note } : {}) };
}

/** Aceita as tabelas como estão na campanha (campos soltos) e devolve só o que o servidor usa. */
export function cleanTables(raw: unknown): ChanceTable[] {
  if (!Array.isArray(raw)) return [];
  const out: ChanceTable[] = [];
  for (const item of raw.slice(0, MAX_TABLES)) {
    if (!isObj(item)) continue;
    const id = str(item.id, 80);
    const name = str(item.name, 80);
    if (!id || !name) continue;
    const entries = (Array.isArray(item.entries) ? item.entries : []).slice(0, MAX_ENTRIES).flatMap((e) => cleanEntry(e) ?? []);
    const trigger: ChanceTrigger = item.trigger === 'chance' || item.trigger === 'natural' ? item.trigger : 'none';
    const chance = isNum(item.chance) ? Math.min(100, Math.max(0, item.chance)) : undefined;
    const values = parseValues(item.values);
    const sides = isNum(item.sides) && item.sides >= 2 && item.sides <= 1000 ? Math.round(item.sides) : 20;
    const onLabel = str(item.onLabel, 60);
    const onRefs = (Array.isArray(item.onRefs) ? item.onRefs : []).map((r) => (isObj(r) ? str(r.ref, 80) : str(r, 80))).filter(Boolean).slice(0, 50);
    out.push({
      id,
      name,
      dice: str(item.dice, 40) || '1d100',
      entries,
      trigger,
      ...(chance !== undefined ? { chance } : {}),
      ...(values.length ? { values } : {}),
      sides,
      ...(onRefs.length ? { onRefs } : {}),
      ...(onLabel ? { onLabel } : {}),
      ...(item.secret === true ? { secret: true } : {}),
      active: item.off !== true && item.active !== false,
    });
  }
  return out;
}

/** Resultado correspondente a um valor (o primeiro intervalo que o contém). */
export function lookup(table: Pick<ChanceTable, 'entries'>, total: number): ChanceEntry | undefined {
  return table.entries.find((e) => total >= e.from && total <= e.to);
}

/** Valores mínimo e máximo de um dado simples (NdS ou NdS±K); `null` se a expressão for mais complexa. */
export function diceRange(expr: string): { min: number; max: number } | null {
  const m = expr.trim().toLowerCase().match(/^(\d*)d(\d+)\s*([+-]\s*\d+)?$/);
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  const sides = Number(m[2]);
  const k = m[3] ? Number(m[3].replace(/\s+/g, '')) : 0;
  return { min: count + k, max: count * sides + k };
}

export interface Coverage {
  range: { min: number; max: number } | null;
  /** Valores que não dão nenhum resultado. */
  gaps: Array<[number, number]>;
  /** Valores que dois resultados disputam. */
  overlaps: Array<[number, number]>;
  /** Intervalos fora dos valores que o dado pode dar. */
  outside: ChanceEntry[];
}

/** Confere a tabela: buracos, sobreposições e intervalos que o dado nunca dá. */
export function coverage(table: Pick<ChanceTable, 'entries' | 'dice'>): Coverage {
  const range = diceRange(table.dice);
  const gaps: Array<[number, number]> = [];
  const overlaps: Array<[number, number]> = [];
  const outside = range ? table.entries.filter((e) => e.to < range.min || e.from > range.max) : [];
  if (range && range.max - range.min <= 5000) {
    const count = new Map<number, number>();
    for (const e of table.entries) for (let n = Math.max(e.from, range.min); n <= Math.min(e.to, range.max); n++) count.set(n, (count.get(n) ?? 0) + 1);
    const runs = (pred: (n: number) => boolean): Array<[number, number]> => {
      const out: Array<[number, number]> = [];
      let start: number | null = null;
      for (let n = range.min; n <= range.max + 1; n++) {
        const hit = n <= range.max && pred(n);
        if (hit && start === null) start = n;
        if (!hit && start !== null) { out.push([start, n - 1]); start = null; }
      }
      return out;
    };
    gaps.push(...runs((n) => !count.has(n)));
    overlaps.push(...runs((n) => (count.get(n) ?? 0) > 1));
  }
  return { range, gaps, overlaps, outside };
}

const fmt = ([a, b]: [number, number]) => (a === b ? String(a) : `${a}–${b}`);
/** Avisos legíveis para o mestre (vazio = tabela certa). */
export function coverageWarnings(table: Pick<ChanceTable, 'entries' | 'dice'>): string[] {
  const c = coverage(table);
  const out: string[] = [];
  if (table.entries.length === 0) out.push('A tabela ainda não tem resultados.');
  if (c.gaps.length) out.push(`Valores sem resultado: ${c.gaps.map(fmt).join(', ')}.`);
  if (c.overlaps.length) out.push(`Valores com dois resultados (ganha o primeiro): ${c.overlaps.map(fmt).join(', ')}.`);
  if (c.outside.length) out.push(`Intervalos que o dado nunca dá: ${c.outside.map((e) => fmt([e.from, e.to])).join(', ')}.`);
  return out;
}

/** O dado natural (sem bónus) mostrou alguma das faces que disparam a tabela? */
export function naturalHit(table: ChanceTable, roll: RollResult): boolean {
  if (!table.values?.length) return false;
  const sides = table.sides ?? 20;
  for (const term of roll.terms) {
    if (term.kind !== 'dice' || term.sides !== sides || term.sign !== 1) continue;
    if (term.rolls.some((value, i) => term.kept[i] !== false && table.values!.includes(value))) return true;
  }
  return false;
}

/** Deve esta tabela disparar para esta rolagem? `chanceRoll` dá 1..100 (só se usa no modo «chance»). */
export function shouldTrigger(table: ChanceTable, roll: RollResult, label: string, ref: string | undefined, chanceRoll: () => number): boolean {
  if (!table.active || table.trigger === 'none') return false;
  if (table.entries.length === 0) return false;
  if (table.onRefs?.length && !(ref && table.onRefs.includes(ref))) return false;
  if (table.onLabel && !label.toLowerCase().includes(table.onLabel.toLowerCase())) return false;
  if (table.trigger === 'natural') return naturalHit(table, roll);
  const chance = table.chance ?? 0;
  return chance > 0 && chanceRoll() <= chance;
}

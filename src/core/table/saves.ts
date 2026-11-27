import { rowName } from './sheets';

/** Pontos de restauro: o que mudaria se se voltasse a um deles. Puro: sem Node nem DOM. */
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const rowsOf = (character: Record<string, unknown>, section: string): Array<Record<string, unknown>> => (Array.isArray(character[section]) ? (character[section] as unknown[]).filter(isObj) : []);
const keyOf = (row: Record<string, unknown>) => String(row.ref ?? row.itemRef ?? row.name ?? row.id ?? '');
const show = (v: unknown) => (v === undefined || v === null ? '—' : String(v));

const SECTIONS: Array<[section: string, field: string]> = [
  ['attributes', 'value'],
  ['skills', 'value'],
  ['conditions', 'value'],
  ['currency', 'value'],
  ['inventory', 'quantity'],
];

/** Frases do tipo «Vida: 4 → 12» com o que mudaria ao restaurar `saved` por cima de `current`. */
export function diffLines(current: Record<string, unknown>, saved: Record<string, unknown>, names: ReadonlyMap<string, string>): string[] {
  const lines: string[] = [];
  for (const [section, field] of SECTIONS) {
    const now = rowsOf(current, section);
    const then = rowsOf(saved, section);
    for (const row of then) {
      const other = now.find((r) => keyOf(r) === keyOf(row));
      const label = rowName(row, names, 0);
      if (!other) lines.push(`${label}: volta a existir`);
      else if (other[field] !== row[field]) lines.push(`${label}: ${show(other[field])} → ${show(row[field])}`);
    }
    for (const row of now) if (!then.some((r) => keyOf(r) === keyOf(row))) lines.push(`${rowName(row, names, 0)}: deixa de existir`);
  }
  const nowRes = rowsOf(current, 'resources');
  for (const row of rowsOf(saved, 'resources')) {
    const other = nowRes.find((r) => r.name === row.name);
    if (other && (other.current !== row.current || other.max !== row.max)) lines.push(`${String(row.name)}: ${show(other.current)}/${show(other.max)} → ${show(row.current)}/${show(row.max)}`);
  }
  return lines;
}

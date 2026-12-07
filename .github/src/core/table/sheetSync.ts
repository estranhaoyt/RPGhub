import { VALUE_FIELDS } from './sheets';

/** JSON com as chaves ordenadas: duas fichas iguais dão sempre o mesmo texto, venham de onde vierem. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const identity = (row: unknown) => (isObj(row) ? String(row.id ?? row.ref ?? row.itemRef ?? row.name ?? '') : '');

/**
 * Ao ligar, a estrutura da ficha é a da campanha do mestre, mas os valores que os jogadores mudaram
 * (e que o mestre pode não ter guardado) vêm do servidor. Só se copia uma linha se for a mesma (mesmo id/ref/nome).
 */
export function mergeServerValues(doc: Record<string, unknown>, server: Record<string, unknown>): Record<string, unknown> {
  let out = doc;
  for (const [section, fields] of Object.entries(VALUE_FIELDS)) {
    const mine = doc[section];
    const theirs = server[section];
    if (!Array.isArray(mine) || !Array.isArray(theirs)) continue;
    let rows = mine;
    mine.forEach((row, i) => {
      const other = theirs[i];
      if (!isObj(row) || !isObj(other) || identity(row) !== identity(other)) return;
      for (const field of fields) {
        if (other[field] !== undefined && other[field] !== row[field]) {
          if (rows === mine) rows = [...mine];
          rows[i] = { ...(rows[i] as Record<string, unknown>), [field]: other[field] };
        }
      }
    });
    if (rows !== mine) out = { ...out, [section]: rows };
  }
  return out;
}

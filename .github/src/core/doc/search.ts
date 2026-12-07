import { isObject, type JsonObject } from '../lib/path';
import { itemsOf, itemTitle, navFor } from '../sections/registry';
import type { FileKind } from '../model/common';

export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'number') out.push(String(value));
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out, depth + 1);
  else if (isObject(value)) for (const v of Object.values(value)) collectStrings(v, out, depth + 1);
}

/** Todos os termos da pesquisa têm de aparecer (sem distinguir maiúsculas nem acentos) em algum valor do item. */
export function itemMatches(item: unknown, query: string): boolean {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const strings: string[] = [];
  collectStrings(item, strings);
  const haystack = normalizeText(strings.join('\n'));
  return terms.every((term) => haystack.includes(term));
}

export function filterIndexes(items: readonly unknown[], query: string): number[] {
  const result: number[] = [];
  items.forEach((item, i) => {
    if (itemMatches(item, query)) result.push(i);
  });
  return result;
}

export interface SearchHit {
  navId: string;
  navLabel: string;
  index: number;
  title: string;
}

/** Pesquisa em todas as secções de lista do documento (personagens, itens, NPCs, ...). */
export function searchDocument(kind: FileKind, doc: JsonObject, query: string, limit = 40): SearchHit[] {
  if (!query.trim()) return [];
  const hits: SearchHit[] = [];
  for (const nav of navFor(kind, doc)) {
    if (nav.type !== 'collection') continue;
    const items = itemsOf(doc, nav.section);
    for (const index of filterIndexes(items, query)) {
      hits.push({ navId: nav.id, navLabel: nav.label, index, title: itemTitle(items[index]!, nav.section) });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

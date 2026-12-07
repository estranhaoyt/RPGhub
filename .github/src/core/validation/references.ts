import { getAt, isObject, type JsonObject, type Path } from '../lib/path';
import type { SystemFile, Entry } from '../model/system';
import type { FieldDescriptor } from '../sections/types';
import { campaignNav } from '../sections/registry';

// ---------------------------------------------------------------------------
// Índice do sistema: id estável -> entrada. Os ids são únicos em toda o sistema.
// ---------------------------------------------------------------------------
export interface IndexedEntry {
  collection: string;
  collectionLabel: string;
  /** Função da categoria (cai para a chave se não tiver função definida). */
  role: string;
  entry: Entry;
}

export function buildSystemIndex(system: SystemFile | null | undefined): Map<string, IndexedEntry> {
  const index = new Map<string, IndexedEntry>();
  const collections = system?.collections;
  if (!isObject(collections)) return index;
  for (const [key, collection] of Object.entries(collections)) {
    if (!isObject(collection) || !Array.isArray(collection.entries)) continue;
    const collectionLabel = typeof collection.label === 'string' && collection.label ? collection.label : key;
    for (const entry of collection.entries) {
      if (isObject(entry) && typeof entry.id === 'string' && !index.has(entry.id)) {
        index.set(entry.id, { collection: key, collectionLabel, role: typeof collection.role === 'string' && collection.role ? collection.role : key, entry: entry as Entry });
      }
    }
  }
  return index;
}

// ---------------------------------------------------------------------------
// Percorrer todos os campos de uma campanha guiado pelo registo de secções
// ---------------------------------------------------------------------------
export interface RefSite {
  path: Path;
  value: string;
  field: FieldDescriptor;
  /** id do item de navegação onde o campo vive (para saltar para ele na UI) */
  navId: string;
}

export interface Visitor {
  ref?(site: RefSite): void;
  listItem?(info: { item: JsonObject; field: FieldDescriptor; path: Path; navId: string }): void;
  /** Lista cujos itens têm "id" (descritor com idPrefix), para detetar ids duplicados. */
  idList?(info: { items: JsonObject[]; path: Path }): void;
}

function walkFields(obj: unknown, fields: readonly FieldDescriptor[], base: Path, navId: string, visitor: Visitor): void {
  if (!isObject(obj)) return;
  for (const field of fields) {
    const value = obj[field.key];
    const path = [...base, field.key];
    if ((field.type === 'ref' || field.type === 'localRef') && typeof value === 'string' && value !== '') {
      visitor.ref?.({ path, value, field, navId });
    } else if (field.type === 'list' && Array.isArray(value) && field.itemFields) {
      const items = value.filter(isObject);
      if (field.idPrefix) visitor.idList?.({ items, path });
      value.forEach((item, i) => {
        if (!isObject(item)) return;
        visitor.listItem?.({ item, field, path: [...path, i], navId });
        walkFields(item, field.itemFields!, [...path, i], navId, visitor);
      });
    }
  }
}

export function walkCampaign(doc: unknown, visitor: Visitor): void {
  for (const nav of campaignNav()) {
    if (nav.type === 'collection') {
      const items = getAt(doc, nav.section.path);
      if (!Array.isArray(items)) continue;
      visitor.idList?.({ items: items.filter(isObject), path: nav.section.path });
      items.forEach((item, i) => walkFields(item, nav.section.fields, [...nav.section.path, i], nav.id, visitor));
    } else if (nav.type === 'form') {
      walkFields(nav.path.length ? getAt(doc, nav.path) : doc, nav.fields, nav.path, nav.id, visitor);
    }
  }
}

/** Todas as referências de uma campanha a uma entrada do sistema (para análise de impacto). */
export function findRefsTo(campaign: unknown, entryId: string): RefSite[] {
  const sites: RefSite[] = [];
  walkCampaign(campaign, {
    ref(site) {
      if (site.field.type === 'ref' && site.value === entryId) sites.push(site);
    },
  });
  return sites;
}

// ---------------------------------------------------------------------------
// Estado da ligação campanha -> sistema
// ---------------------------------------------------------------------------
export type SystemLinkStatus =
  | { state: 'none' }
  | { state: 'missing'; id: string }
  | { state: 'ok'; name: string; revision: number }
  | { state: 'changed'; name: string; seen: number | undefined; revision: number };

export function linkStatus(campaign: unknown, system: SystemFile | null | undefined): SystemLinkStatus {
  const ref = isObject(campaign) && isObject(campaign.systemRef) ? campaign.systemRef : null;
  if (!ref || typeof ref.id !== 'string' || !ref.id) return { state: 'none' };
  if (!system || system.id !== ref.id) return { state: 'missing', id: ref.id };
  const seen = typeof ref.revisionSeen === 'number' ? ref.revisionSeen : undefined;
  const name = system.meta?.name ?? ref.id;
  return seen === system.revision ? { state: 'ok', name, revision: system.revision } : { state: 'changed', name, seen, revision: system.revision };
}

import { newFileId } from '../lib/id';
import { isObject, type JsonObject } from '../lib/path';
import { FORMAT_VERSION, KIND_VALUE } from '../model/common';
import type { SystemFile } from '../model/system';
import type { CampaignFile } from '../model/campaign';
import { DEFAULT_COLLECTIONS } from '../sections/registry';

const iso = (now: Date) => now.toISOString();

export function createSystem(input: { name: string }, now = new Date()): SystemFile {
  const collections: Record<string, { label: string; role: string; entries: [] }> = {};
  for (const [key, label] of DEFAULT_COLLECTIONS) collections[key] = { label, role: key, entries: [] };
  return {
    kind: KIND_VALUE.system,
    formatVersion: FORMAT_VERSION,
    id: newFileId('sys'),
    revision: 0,
    meta: { name: input.name.trim(), createdAt: iso(now), updatedAt: iso(now) },
    rules: [],
    houseRules: [],
    collections,
  };
}

export interface SystemLink {
  id: string;
  name: string;
  revision: number;
  file?: string;
}

export function createCampaign(input: { name: string; system?: SystemLink }, now = new Date()): CampaignFile {
  return {
    kind: KIND_VALUE.campaign,
    formatVersion: FORMAT_VERSION,
    id: newFileId('camp'),
    revision: 0,
    ...(input.system ? { systemRef: referenceTo(input.system) } : {}),
    meta: { name: input.name.trim(), prepStatus: 'draft', createdAt: iso(now), updatedAt: iso(now) },
  };
}

const referenceTo = (system: SystemLink) => ({
  id: system.id,
  name: system.name,
  ...(system.file ? { file: system.file } : {}),
  revisionSeen: system.revision,
});

/** Chamado imediatamente antes de gravar: sobe a revisão e a data de atualização. */
export function touchForSave<T extends JsonObject>(doc: T, now = new Date()): T {
  const revision = typeof doc.revision === 'number' ? doc.revision : 0;
  const meta = isObject(doc.meta) ? doc.meta : {};
  return { ...doc, revision: revision + 1, meta: { ...meta, updatedAt: iso(now) } };
}

/**
 * «Guardar como» cria uma NOVA entidade (novo id), não apenas outro ficheiro com o mesmo id:
 * assim nunca existem dois ficheiros a reclamar ser o mesmo sistema/campanha.
 * Fica registada a origem em `derivedFrom`.
 */
export function forkForSaveAs<T extends JsonObject>(doc: T, newName: string, now = new Date()): T {
  const isSystem = doc.kind === KIND_VALUE.system;
  const meta = isObject(doc.meta) ? doc.meta : {};
  return {
    ...doc,
    id: newFileId(isSystem ? 'sys' : 'camp'),
    revision: 0,
    derivedFrom: { id: doc.id, revision: doc.revision },
    meta: { ...meta, name: newName.trim(), createdAt: iso(now), updatedAt: iso(now) },
  };
}

/** Associa (ou reassocia) uma campanha a um sistema. */
export function linkSystem<T extends JsonObject>(campaign: T, system: SystemLink): T {
  return { ...campaign, systemRef: referenceTo(system) };
}

export function unlinkSystem<T extends JsonObject>(campaign: T): T {
  const { systemRef: _removed, ...rest } = campaign;
  return rest as T;
}

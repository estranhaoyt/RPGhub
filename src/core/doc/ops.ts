import { newRandomId, randomSuffix, uniqueSlug } from '../lib/id';
import { getAt, isObject, removeAt, setAt, type JsonObject, type Path } from '../lib/path';
import { buildSystemIndex } from '../validation/references';
import type { SystemFile } from '../model/system';
import type { FieldDescriptor, SectionDescriptor } from '../sections/types';
import { itemsOf } from '../sections/registry';

/** Ids provisórios de entradas novas: passam a slug do nome quando este é escrito pela primeira vez. */
const PROVISIONAL_ID = /^novo-[0-9a-z]{6}$/;

/** Campos vazios saem do ficheiro, para o JSON ficar limpo — exceto os obrigatórios, que a validação assinala. */
export function cleanValue(value: unknown, required = false): unknown {
  if (required) return value;
  if (value === undefined || value === null || value === '') return undefined;
  if (Array.isArray(value) && value.length === 0) return undefined;
  if (isObject(value) && Object.keys(value).length === 0) return undefined;
  return value;
}

/** Escreve (ou remove, se vazio) o valor de um campo num objeto, preservando todas as outras chaves. */
export function setField<T extends JsonObject>(obj: T, field: FieldDescriptor, value: unknown): T {
  return setOrRemove(obj, field.key, cleanValue(value, field.required));
}

function setOrRemove<T extends JsonObject>(obj: T, key: string, value: unknown): T {
  if (value === undefined) {
    const { [key]: _removed, ...rest } = obj;
    return rest as T;
  }
  return { ...obj, [key]: value };
}

/** Ids em uso no âmbito onde um id novo tem de ser único. */
function takenIds(doc: JsonObject, section: SectionDescriptor, exceptIndex?: number): Set<string> {
  const ids = new Set<string>();
  if (section.path[0] === 'collections') {
    for (const id of buildSystemIndex(doc as SystemFile).keys()) ids.add(id);
    // o índice não distingue o próprio item: remove-o do conjunto
    if (exceptIndex !== undefined) {
      const own = itemsOf(doc, section)[exceptIndex]?.id;
      if (typeof own === 'string') ids.delete(own);
    }
    return ids;
  }
  itemsOf(doc, section).forEach((item, i) => {
    if (i !== exceptIndex && typeof item.id === 'string') ids.add(item.id);
  });
  return ids;
}

export function addItem(doc: JsonObject, section: SectionDescriptor): { doc: JsonObject; index: number } {
  const id = section.idStrategy === 'slug' ? `novo-${randomSuffix(6)}` : newRandomId(section.idPrefix);
  const item: JsonObject = { id };
  for (const field of section.fields) if (field.required && (field.type === 'text' || field.type === 'textarea')) item[field.key] = '';
  const current = getAt(doc, section.path);
  const next = [...(Array.isArray(current) ? current : []), item];
  return { doc: setAt(doc, section.path, next), index: next.length - 1 };
}

export function removeItem(doc: JsonObject, section: SectionDescriptor, index: number): JsonObject {
  return removeAt(doc, [...section.path, index]);
}

export function changeItemField(doc: JsonObject, section: SectionDescriptor, index: number, field: FieldDescriptor, value: unknown): JsonObject {
  const items = getAt(doc, section.path);
  if (!Array.isArray(items) || !isObject(items[index])) return doc;
  const before = items[index] as JsonObject;
  let next = setOrRemove(before, field.key, cleanValue(value, field.required));

  // Primeira vez que o nome é escrito numa entrada nova do sistema: o id passa a ser o slug do nome.
  if (
    section.idStrategy === 'slug' &&
    field.key === section.titleKey &&
    typeof value === 'string' &&
    value.trim() !== '' &&
    (before[field.key] === undefined || before[field.key] === '') &&
    typeof before.id === 'string' &&
    PROVISIONAL_ID.test(before.id)
  ) {
    next = { ...next, id: uniqueSlug(value, takenIds(doc, section, index), section.idPrefix) };
  }
  return setAt(doc, [...section.path, index], next);
}

export function changeFormField(doc: JsonObject, path: Path, field: FieldDescriptor, value: unknown): JsonObject {
  const target = path.length ? getAt(doc, path) : doc;
  const base = isObject(target) ? target : {};
  const next = setOrRemove(base, field.key, cleanValue(value, field.required));
  return path.length ? setAt(doc, path, next) : next;
}

/** Item novo para uma lista aninhada (ex.: inventário de um personagem). */
export function newListItem(field: FieldDescriptor): JsonObject {
  const item: JsonObject = {};
  if (field.idPrefix) item.id = newRandomId(field.idPrefix); // id oculto: os itens são referenciáveis
  for (const sub of field.itemFields ?? []) if (sub.required && (sub.type === 'text' || sub.type === 'textarea')) item[sub.key] = '';
  return item;
}

// ---------------------------------------------------------------------------
// Categorias (coleções) do sistema
// ---------------------------------------------------------------------------
export function addCollection(doc: JsonObject, label: string): { doc: JsonObject; key: string } {
  const existing = isObject(doc.collections) ? doc.collections : {};
  const key = uniqueSlug(label, new Set(Object.keys(existing)), 'categoria');
  return { doc: setAt(doc, ['collections', key], { label: label.trim(), entries: [] }), key };
}

export function renameCollection(doc: JsonObject, key: string, label: string): JsonObject {
  return setAt(doc, ['collections', key, 'label'], label);
}

export function setCollectionRole(doc: JsonObject, key: string, role: string): JsonObject {
  return role ? setAt(doc, ['collections', key, 'role'], role) : removeAt(doc, ['collections', key, 'role']);
}

export function removeCollection(doc: JsonObject, key: string): JsonObject {
  return removeAt(doc, ['collections', key]);
}

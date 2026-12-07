import { serialize, parseJson, type ParseFailure } from '../format/serialize';
import { migrate } from '../format/migrations';
import type { FileKind } from '../model/common';
import { isObject, type JsonObject } from '../lib/path';
import { validateDocument } from '../validation/validate';
import type { Issue } from '../validation/issues';

export interface OpenedDocument {
  /** null quando o texto não é JSON válido: a UI abre o editor de dados brutos. */
  doc: JsonObject | null;
  /** Texto canónico do estado em disco (antes de qualquer migração) — base do "alterações não guardadas". */
  savedText: string;
  parseError: ParseFailure | null;
  migratedFrom?: number;
  /** Ficheiro de formato mais recente: pode ser lido mas não guardado. */
  readOnly: boolean;
  issues: Issue[];
}

export function openFromText(kind: FileKind, text: string): OpenedDocument {
  const parsed = parseJson(text);
  if (!parsed.ok) return { doc: null, savedText: text, parseError: parsed, readOnly: false, issues: [] };
  if (!isObject(parsed.value)) {
    return {
      doc: null,
      savedText: text,
      parseError: { ok: false, message: 'A raiz do ficheiro tem de ser um objeto JSON ({ ... }).' },
      readOnly: false,
      issues: [],
    };
  }
  const original = parsed.value;
  const savedText = serialize(original);
  const migration = migrate(original);
  if (!migration.ok) {
    const issues = [{ severity: 'error' as const, code: migration.tooNew ? 'format-too-new' : 'no-migration', path: ['formatVersion'], message: migration.message }];
    return { doc: original, savedText, parseError: null, readOnly: true, issues };
  }
  return {
    doc: migration.doc,
    savedText,
    parseError: null,
    ...(migration.migratedFrom !== undefined ? { migratedFrom: migration.migratedFrom } : {}),
    readOnly: false,
    issues: validateDocument(migration.doc, { expectedKind: kind }),
  };
}

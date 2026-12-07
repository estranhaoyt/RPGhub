import { migrate } from '../core/format/migrations';
import type { FileSummary } from '../core/format/summary';
import { parseJson } from '../core/format/serialize';
import { isObject } from '../core/lib/path';
import { kindFromValue, type FileKind } from '../core/model/common';
import { countBy } from '../core/validation/issues';
import { validateDocument } from '../core/validation/validate';

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

export function summarize(kind: FileKind, filename: string, data: Buffer, info: { size: number; modifiedAt: string }): FileSummary {
  const base = { filename, kind, size: info.size, modifiedAt: info.modifiedAt, errorCount: 0, warningCount: 0 };
  const parsed = parseJson(data.toString('utf8'));
  if (!parsed.ok) {
    return { ...base, status: 'invalid-json', message: parsed.line ? `${parsed.message} (linha ${parsed.line})` : parsed.message };
  }
  if (!isObject(parsed.value)) return { ...base, status: 'invalid-json', message: 'A raiz do ficheiro não é um objeto JSON.' };

  const raw = parsed.value;
  // Os campos lêem-se do ficheiro já migrado: um ficheiro do formato antigo tem `campaignRef`/`system` em vez de `systemRef`/`ruleset`.
  const migration = migrate(raw);
  const doc = migration.ok ? migration.doc : raw;
  const meta = isObject(doc.meta) ? doc.meta : {};
  const ref = isObject(doc.systemRef) ? doc.systemRef : {};
  const ruleset = isObject(doc.ruleset) ? doc.ruleset : {};
  const description = {
    ...base,
    ...(str(doc.id) ? { docId: str(doc.id)! } : {}),
    ...(str(meta.name) ? { name: str(meta.name)! } : {}),
    ...(typeof doc.revision === 'number' ? { revision: doc.revision } : {}),
    ...(str(meta.updatedAt) ? { updatedAt: str(meta.updatedAt)! } : {}),
    ...(str(ruleset.rulesVersion) ? { rulesVersion: str(ruleset.rulesVersion)! } : {}),
    ...(str(ref.id) ? { systemId: str(ref.id)! } : {}),
    ...(str(ref.name) ? { systemName: str(ref.name)! } : {}),
  };

  const actual = kindFromValue(raw.kind, raw.formatVersion);
  if (actual && actual !== kind) return { ...description, status: 'wrong-kind', message: `Este ficheiro é ${actual === 'system' ? 'um sistema' : 'uma campanha'}, mas está na pasta de ${kind === 'system' ? 'sistemas' : 'campanhas'}.` };

  if (!migration.ok && migration.tooNew) return { ...description, status: 'too-new', message: migration.message };

  const issues = validateDocument(migration.doc, { expectedKind: kind });
  const errorCount = countBy(issues, 'error');
  return { ...description, errorCount, warningCount: countBy(issues, 'warning'), status: errorCount > 0 ? 'has-errors' : 'ok' };
}

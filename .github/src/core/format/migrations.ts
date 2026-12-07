import { FORMAT_VERSION } from '../model/common';
import { isObject, type JsonObject } from '../lib/path';

/**
 * Migrações de formato. `formatVersion` só sobe quando a *estrutura* do ficheiro
 * muda de forma incompatível. Cada migração sobe exatamente uma versão e nunca
 * muta o documento de entrada.
 *
 * Para uma versão nova, acrescenta-se aqui { from: N, to: N+1, up(doc) { ... } }.
 */
export interface Migration {
  from: number;
  to: number;
  up(doc: JsonObject): JsonObject;
}

/** Renomeia chaves sem alterar a ordem das restantes (o ficheiro fica com o mesmo aspeto). */
function renameKeys(doc: JsonObject, names: Record<string, string>): JsonObject {
  return Object.fromEntries(Object.entries(doc).map(([key, value]) => [names[key] ?? key, value]));
}

/**
 * Formato 1 → 2: os nomes trocaram.
 *  - "rpg-campaign" (as regras e categorias) passou a "rpg-system"; o objeto `system` passou a `ruleset`;
 *  - "rpg-session" (personagens, mapa, estado do jogo) passou a "rpg-campaign"; `campaignRef` passou a `systemRef`.
 * Não se perde nenhum campo: só mudam nomes.
 */
const v1ToV2: Migration = {
  from: 1,
  to: 2,
  up(doc) {
    if (doc.kind === 'rpg-campaign') return { ...renameKeys(doc, { system: 'ruleset' }), kind: 'rpg-system' };
    if (doc.kind === 'rpg-session') {
      const renamed = { ...renameKeys(doc, { campaignRef: 'systemRef' }), kind: 'rpg-campaign' } as JsonObject;
      const ref = renamed.systemRef;
      if (isObject(ref) && typeof ref.file === 'string') renamed.systemRef = { ...ref, file: ref.file.replace(/\.campaign\.json$/i, '.system.json') };
      return renamed;
    }
    return doc;
  },
};

export const MIGRATIONS: Migration[] = [v1ToV2];

export type MigrationResult =
  | { ok: true; doc: JsonObject; migratedFrom?: number }
  | { ok: false; doc: JsonObject; tooNew: boolean; message: string };

export function migrate(
  input: unknown,
  registry: Migration[] = MIGRATIONS,
  target: number = FORMAT_VERSION,
): MigrationResult {
  if (!isObject(input)) {
    return { ok: false, doc: {}, tooNew: false, message: 'A raiz do ficheiro tem de ser um objeto JSON.' };
  }
  const original = input.formatVersion;
  // Sem formatVersion numérico não há como migrar: a validação reporta o erro.
  if (typeof original !== 'number' || !Number.isInteger(original)) return { ok: true, doc: input };
  if (original > target) {
    return {
      ok: false,
      doc: input,
      tooNew: true,
      message: `Este ficheiro usa o formato ${original}, mais recente do que esta versão da aplicação (${target}). Abre-o em modo de leitura ou atualiza a aplicação.`,
    };
  }
  let doc: JsonObject = structuredClone(input);
  let version = original;
  while (version < target) {
    const step = registry.find((m) => m.from === version);
    if (!step) {
      return { ok: false, doc: input, tooNew: false, message: `Não existe migração do formato ${version} para ${target}.` };
    }
    doc = { ...step.up(doc), formatVersion: step.to };
    version = step.to;
  }
  return original === target ? { ok: true, doc } : { ok: true, doc, migratedFrom: original };
}

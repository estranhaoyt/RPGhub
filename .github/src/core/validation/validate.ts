import { getAt, isObject, type JsonObject, type Path } from '../lib/path';
import { FORMAT_VERSION, KIND_LABEL, KIND_VALUE, SCHEMAS, kindFromValue, type FileKind } from '../model';
import type { SystemFile } from '../model/system';
import { buildSystemIndex, linkStatus, walkCampaign } from './references';
import type { Issue } from './issues';

export interface ValidateOptions {
  /** Se indicado, recusa ficheiros de outro tipo (sistema vs campanha). */
  expectedKind?: FileKind;
  /** Sistema de referência (para campanhas): permite verificar referências. */
  system?: SystemFile | null;
}

const issue = (severity: Issue['severity'], code: string, path: Path, message: string): Issue => ({ severity, code, path, message });

/**
 * Valida um documento em três camadas:
 *  1. estrutura (Zod) — campos obrigatórios e tipos; só isto e a semântica interna dão erros;
 *  2. consistência interna (ids duplicados, referências locais);
 *  3. consistência com o sistema (referências a entradas que já não existem) — apenas avisos.
 * Campos desconhecidos nunca são um problema: o formato é extensível.
 */
export function validateDocument(doc: unknown, options: ValidateOptions = {}): Issue[] {
  if (!isObject(doc)) return [issue('error', 'not-object', [], 'A raiz do ficheiro tem de ser um objeto JSON.')];

  const kind = kindFromValue(doc.kind, doc.formatVersion);
  if (!kind) {
    return [issue('error', 'unknown-kind', ['kind'], `Falta o campo "kind" ou o valor é desconhecido (esperado "${KIND_VALUE.system}" ou "${KIND_VALUE.campaign}").`)];
  }
  if (options.expectedKind && kind !== options.expectedKind) {
    return [issue('error', 'wrong-kind', ['kind'], `Este ficheiro é ${KIND_LABEL[kind].indefinite}, não ${KIND_LABEL[options.expectedKind].indefinite}.`)];
  }

  const issues: Issue[] = [];
  const version = doc.formatVersion;
  if (typeof version === 'number') {
    if (version > FORMAT_VERSION) {
      issues.push(issue('error', 'format-too-new', ['formatVersion'], `Formato ${version} é mais recente do que o suportado (${FORMAT_VERSION}).`));
    } else if (version < FORMAT_VERSION) {
      issues.push(issue('error', 'outdated-format', ['formatVersion'], `Formato ${version} desatualizado: tem de ser migrado para ${FORMAT_VERSION} antes de guardar.`));
    }
  }

  const parsed = SCHEMAS[kind].safeParse(doc);
  if (!parsed.success) {
    for (const zodIssue of parsed.error.issues) {
      const path = zodIssue.path.map((key) => (typeof key === 'number' ? key : String(key)));
      issues.push(issue('error', zodIssue.code, path, zodIssue.message));
    }
  }

  if (kind === 'system') checkSystem(doc, issues);
  else checkCampaign(doc, issues, options.system ?? null);
  return issues;
}

function checkSystem(doc: JsonObject, issues: Issue[]): void {
  // Os ids das entradas são únicos em TODA o sistema (as campanhas referenciam por id).
  const seen = new Map<string, Path>();
  if (isObject(doc.collections)) {
    for (const [key, collection] of Object.entries(doc.collections)) {
      if (!isObject(collection) || !Array.isArray(collection.entries)) continue;
      collection.entries.forEach((entry, i) => {
        if (!isObject(entry) || typeof entry.id !== 'string' || !entry.id) return;
        const path: Path = ['collections', key, 'entries', i];
        const first = seen.get(entry.id);
        if (first) issues.push(issue('error', 'duplicate-id', [...path, 'id'], `O id "${entry.id}" já é usado noutra entrada do sistema.`));
        else seen.set(entry.id, path);
      });
    }
  }
  for (const key of ['rules', 'houseRules'] as const) reportDuplicates(doc[key], [key], issues);
}

function reportDuplicates(items: unknown, base: Path, issues: Issue[]): void {
  if (!Array.isArray(items)) return;
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id) return;
    if (seen.has(item.id)) issues.push(issue('error', 'duplicate-id', [...base, i, 'id'], `O id "${item.id}" está repetido nesta lista.`));
    seen.add(item.id);
  });
}

function checkCampaign(doc: JsonObject, issues: Issue[], system: SystemFile | null): void {
  // Ids duplicados e itens de lista incompletos.
  walkCampaign(doc, {
    idList({ items, path }) {
      const seen = new Set<string>();
      items.forEach((item, i) => {
        const id = item.id;
        if (typeof id !== 'string' || !id) return;
        if (seen.has(id)) issues.push(issue('error', 'duplicate-id', [...path, i, 'id'], `O id "${id}" está repetido nesta lista.`));
        seen.add(id);
      });
    },
    listItem({ item, field, path }) {
      if (!field.requireAny) return;
      const filled = field.requireAny.some((key) => typeof item[key] === 'string' && (item[key] as string).trim() !== '');
      if (!filled) {
        const names = field.requireAny.map((key) => field.itemFields?.find((f) => f.key === key)?.label ?? key).join(' ou ');
        issues.push(issue('warning', 'item-incomplete', path, `Item sem ${names}.`));
      }
    },
  });

  // Referências locais (dentro da própria campanha) — não precisam do sistema.
  walkCampaign(doc, {
    ref(site) {
      if (site.field.type !== 'localRef' || !site.field.section) return;
      const target = getAt(doc, [site.field.section]);
      const exists = Array.isArray(target) && target.some((item) => isObject(item) && item.id === site.value);
      if (!exists) issues.push(issue('warning', 'orphan-local-ref', site.path, `Referência "${site.value}" não existe nesta campanha.`));
    },
  });

  const link = linkStatus(doc, system);
  if (link.state === 'none') {
    issues.push(issue('info', 'no-system', ['systemRef'], 'Sem sistema associado: as referências a itens, atributos, etc. não podem ser verificadas.'));
    return;
  }
  if (!system) return; // sistema por localizar: a UI mostra o estado "em falta"

  if (link.state === 'missing') {
    issues.push(issue('error', 'system-mismatch', ['systemRef', 'id'], `O sistema carregado (${system.id}) não é o referido por esta campanha.`));
    return;
  }
  if (link.state === 'changed') {
    issues.push(
      issue('info', 'system-changed', ['systemRef', 'revisionSeen'], `O sistema mudou desde a última verificação (revisão ${link.seen ?? 'desconhecida'} → ${link.revision}).`),
    );
  }

  // Referências a entradas do sistema: se o id já não existe, avisa — nunca apaga nada.
  const index = buildSystemIndex(system);
  walkCampaign(doc, {
    ref(site) {
      if (site.field.type === 'ref' && !index.has(site.value)) {
        issues.push(issue('warning', 'orphan-ref', site.path, `A entrada "${site.value}" já não existe no sistema "${system.meta?.name ?? system.id}".`));
      }
    },
  });
}

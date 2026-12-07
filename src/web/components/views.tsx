import { useEffect, useMemo, useRef, useState } from 'react';
import { addCollection, addItem, changeFormField, changeItemField, removeCollection, removeItem, renameCollection, setCollectionRole } from '../../core/doc/ops';
import { linkSystem, unlinkSystem } from '../../core/doc/factories';
import { filterIndexes } from '../../core/doc/search';
import { getAt, isObject, type JsonObject } from '../../core/lib/path';
import { COLLECTION_ROLES, itemsOf, itemTitle } from '../../core/sections/registry';
import type { NavItem } from '../../core/sections/types';
import { linkStatus } from '../../core/validation/references';
import { api } from '../api/client';
import { useApp } from '../state/app';
import { readCharacterForCampaign } from '../state/importCharacter';
import { useEditorContext } from '../context';
import { FieldEditor } from './fields';

type FormNav = Extract<NavItem, { type: 'form' }>;
type CollectionNav = Extract<NavItem, { type: 'collection' }>;

// ---------------------------------------------------------------------------
// Formulário simples (um objeto: informações gerais, sistema, notas, ...)
// ---------------------------------------------------------------------------
export function FormView({ nav }: { nav: FormNav }) {
  const { doc } = useEditorContext();
  const updateDoc = useApp((s) => s.updateDoc);
  const target = nav.path.length ? getAt(doc, nav.path) : doc;
  const values: JsonObject = isObject(target) ? target : {};
  return (
    <section className="pane">
      <h2>{nav.label}</h2>
      {nav.extra === 'systemLink' && <SystemLinkPanel />}
      {nav.fields.map((field) => (
        <FieldEditor key={field.key} field={field} value={values[field.key]} onChange={(value) => updateDoc((d) => changeFormField(d, nav.path, field, value))} />
      ))}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Lista + detalhe (personagens, itens, NPCs, ...)
// ---------------------------------------------------------------------------
export function CollectionView({ nav }: { nav: CollectionNav }) {
  const { doc, kind, issues, readOnly } = useEditorContext();
  const updateDoc = useApp((s) => s.updateDoc);
  const focus = useApp((s) => s.focus);
  const section = nav.section;
  const items = itemsOf(doc, section);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [importProblems, setImportProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const canImport = kind === 'campaign' && section.path[0] === 'characters';

  useEffect(() => {
    if (focus && focus.navId === nav.id) {
      setQuery('');
      setSelected(focus.index);
    }
  }, [focus, nav.id]);

  const visible = useMemo(() => filterIndexes(items, query), [items, query]);
  const severityByIndex = useMemo(() => {
    const map = new Map<number, 'error' | 'warning'>();
    for (const issue of issues) {
      const at = section.path.length;
      if (issue.severity === 'info' || !section.path.every((k, i) => issue.path[i] === k)) continue;
      const index = issue.path[at];
      if (typeof index !== 'number') continue;
      if (issue.severity === 'error' || !map.has(index)) map.set(index, issue.severity);
    }
    return map;
  }, [issues, section.path]);

  const add = () => {
    const result = addItem(doc, section);
    updateDoc(() => result.doc);
    setQuery('');
    setSelected(result.index);
  };

  const importSheet = async (file: File) => {
    setImportProblems([]);
    const result = await readCharacterForCampaign(doc, file);
    if ('problems' in result) return setImportProblems(result.problems);
    updateDoc((d) => ({ ...d, characters: [...((d.characters as JsonObject[]) ?? []), result.character] }));
    setQuery('');
    setSelected(items.length);
  };

  const remove = async (index: number) => {
    const item = items[index];
    if (!item) return;
    let extra = '';
    if (kind === 'system' && section.path[0] === 'collections' && typeof item.id === 'string' && typeof doc.id === 'string') {
      try {
        const { campaigns } = await api.impact(doc.id, item.id);
        if (campaigns.length) {
          extra =
            `\n\nEsta entrada é usada em ${campaigns.length} ${campaigns.length === 1 ? 'campanha' : 'campanhas'}:\n` +
            campaigns.map((s) => `• ${s.campaignName} (${s.places.join('; ')})`).join('\n') +
            '\n\nNada é apagado nas campanhas: essas referências passam a aparecer como avisos.';
        }
      } catch {
        extra = '\n\n(Não foi possível verificar se alguma campanha usa esta entrada.)';
      }
    }
    if (!window.confirm(`Remover "${itemTitle(item, section)}"?${extra}`)) return;
    updateDoc((d) => removeItem(d, section, index));
    setSelected(null);
  };

  const current = selected !== null ? items[selected] : undefined;
  return (
    <div className="split">
      <aside className="list-pane" aria-label={`Lista: ${nav.label}`}>
        <h2>{nav.label}</h2>
        {section.description && <p className="help">{section.description}</p>}
        <input type="search" aria-label={`Pesquisar em ${nav.label}`} placeholder="Pesquisar" value={query} onChange={(e) => setQuery(e.target.value)} />
        {query && <p className="muted small" aria-live="polite">{visible.length === 0 ? 'Nada encontrado' : 'A mostrar resultados da pesquisa'}</p>}
        <ul className="items">
          {visible.map((i) => {
            const item = items[i]!;
            const severity = severityByIndex.get(i);
            return (
              <li key={i}>
                <button type="button" className={`item-btn${selected === i ? ' active' : ''}`} aria-current={selected === i} onClick={() => setSelected(i)}>
                  <span className="item-title">{itemTitle(item, section)}</span>
                  {severity && <span className={`marker ${severity}`}>{severity === 'error' ? 'erro' : 'aviso'}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn" disabled={readOnly} onClick={add}>
          Adicionar {section.singular}
        </button>
        {canImport && (
          <>
            <button type="button" className="btn" disabled={readOnly} onClick={() => fileInput.current?.click()}>Importar ficha (.json)</button>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importSheet(f); }} />
            {importProblems.length > 0 && <div className="note error" role="alert">{importProblems.map((m, i) => <p key={i}>{m}</p>)}</div>}
          </>
        )}
      </aside>
      <section className="detail">
        {current && selected !== null ? (
          <>
            <div className="detail-head">
              <h3>{itemTitle(current, section)}</h3>
              <code className="id" title="Identificador estável: é o que as campanhas usam para referenciar esta entrada">
                {String(current.id ?? '')}
              </code>
              <button type="button" className="btn danger small" disabled={readOnly} onClick={() => void remove(selected)}>
                Remover
              </button>
            </div>
            {section.path[0] === 'characters' && kind === 'campaign' && (
              <div className={`lock-banner${current.locked === true ? ' on' : ''}`}>
                {current.locked === true ? (
                  <>
                    <p>
                      <strong>Ficha concluída e bloqueada.</strong> O que escolheste (atributos, perícias, classe…) já não muda aqui. Os valores (vida, itens, moedas) mudam-se na aba «Personagem» da mesa.
                    </p>
                    <button type="button" className="btn small" disabled={readOnly} onClick={() => window.confirm('Desbloquear a estrutura desta ficha?') && updateDoc((d) => changeItemField(d, section, selected, { key: 'locked', type: 'boolean', label: 'Bloqueada' } as never, false))}>
                      Desbloquear
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      <strong>Ficha em criação.</strong> Escolhe tudo o que a define. Quando terminares, conclui: a estrutura fica bloqueada e só os valores se alteram durante o jogo.
                    </p>
                    <button type="button" className="btn primary small" disabled={readOnly} onClick={() => updateDoc((d) => changeItemField(d, section, selected, { key: 'locked', type: 'boolean', label: 'Bloqueada' } as never, true))}>
                      Concluir e bloquear
                    </button>
                  </>
                )}
              </div>
            )}
            <fieldset className="lock-fields" disabled={readOnly || (section.path[0] === 'characters' && current.locked === true)}>
              {section.fields.map((field) => (
                <FieldEditor key={`${selected}-${field.key}`} field={field} value={current[field.key]} onChange={(value) => updateDoc((d) => changeItemField(d, section, selected, field, value))} />
              ))}
            </fieldset>
          </>
        ) : (
          <div className="empty">
            <p>{items.length === 0 ? `Ainda não há ${nav.label.toLowerCase()}.` : 'Escolhe um item na lista para o editar.'}</p>
            {items.length === 0 && (
              <button type="button" className="btn primary" disabled={readOnly} onClick={add}>
                Adicionar {section.singular}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Categorias do sistema: cada sistema de RPG define as suas
// ---------------------------------------------------------------------------
export function CategoriesView() {
  const { doc, readOnly } = useEditorContext();
  const updateDoc = useApp((s) => s.updateDoc);
  const goTo = useApp((s) => s.goTo);
  const [label, setLabel] = useState('');
  const collections = isObject(doc.collections) ? Object.entries(doc.collections) : [];
  const create = () => {
    if (!label.trim()) return;
    const result = addCollection(doc, label);
    updateDoc(() => result.doc);
    setLabel('');
    goTo(`coll:${result.key}`);
  };
  return (
    <section className="pane">
      <h2>Gerir categorias</h2>
      <p className="help">Cada sistema de RPG tem as suas categorias: acrescenta, renomeia ou remove as que precisares. O identificador (a coluna cinzenta) mantém-se mesmo que renomeies. A <strong>função</strong> diz às campanhas para que serve a categoria: por exemplo, o campo «Atributo» de um personagem só mostra as entradas da categoria com a função «Atributos».</p>
      <table className="table">
        <thead>
          <tr>
            <th>Nome da categoria</th>
            <th>Identificador</th>
            <th>Função</th>
            <th>Entradas</th>
            <th>
              <span className="sr">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {collections.map(([key, value]) => {
            const count = isObject(value) && Array.isArray(value.entries) ? value.entries.length : 0;
            return (
              <tr key={key}>
                <td>
                  <input aria-label={`Nome da categoria ${key}`} value={isObject(value) && typeof value.label === 'string' ? value.label : ''} disabled={readOnly} onChange={(e) => updateDoc((d) => renameCollection(d, key, e.target.value))} />
                </td>
                <td>
                  <code className="id">{key}</code>
                </td>
                <td>
                  <select aria-label={`Função da categoria ${key}`} value={isObject(value) && typeof value.role === 'string' ? value.role : ''} disabled={readOnly} onChange={(e) => updateDoc((d) => setCollectionRole(d, key, e.target.value))}>
                    <option value="">Nenhuma</option>
                    {isObject(value) && typeof value.role === 'string' && value.role && !COLLECTION_ROLES.some(([r]) => r === value.role) && <option value={value.role}>{value.role}</option>}
                    {COLLECTION_ROLES.map(([role, label]) => (
                      <option key={role} value={role}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{count}</td>
                <td>
                  <button
                    type="button"
                    className="btn danger small"
                    disabled={readOnly}
                    onClick={() => {
                      const warn = count > 0 ? ` Vão ser removidas ${count} ${count === 1 ? 'entrada' : 'entradas'}; as campanhas que as usam passam a mostrar avisos de referência.` : '';
                      if (window.confirm(`Remover a categoria "${key}"?${warn}`)) updateDoc((d) => removeCollection(d, key));
                    }}
                  >
                    Remover
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="inline-form">
        <input aria-label="Nome da nova categoria" placeholder="Nova categoria (ex.: Programas, Relíquias)" value={label} disabled={readOnly} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button type="button" className="btn primary" disabled={readOnly || !label.trim()} onClick={create}>
          Adicionar categoria
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Campanha ↔ sistema
// ---------------------------------------------------------------------------
export function SystemLinkPanel() {
  const { doc, system, issues, readOnly } = useEditorContext();
  const workspace = useApp((s) => s.workspace);
  const updateDoc = useApp((s) => s.updateDoc);
  const status = linkStatus(doc, system);
  const ref = isObject(doc.systemRef) ? doc.systemRef : null;
  const systems = (workspace?.systems ?? []).filter((c) => c.docId);
  const orphans = issues.filter((i) => i.code === 'orphan-ref').length;
  const selectedId = typeof ref?.id === 'string' ? ref.id : '';
  const known = systems.some((c) => c.docId === selectedId);

  const choose = (docId: string) => {
    if (!docId) return updateDoc((d) => unlinkSystem(d));
    const entry = systems.find((c) => c.docId === docId);
    if (entry) updateDoc((d) => linkSystem(d, { id: docId, name: entry.name ?? entry.filename, revision: entry.revision ?? 0, file: entry.filename }));
  };
  const acknowledge = () => {
    if (!system) return;
    const file = systems.find((c) => c.docId === system.id)?.filename;
    updateDoc((d) => linkSystem(d, { id: system.id, name: system.meta.name, revision: system.revision, ...(file ? { file } : {}) }));
  };

  return (
    <div className={`link-panel ${status.state}`}>
      <div className="field">
        <label htmlFor="system-select">Sistema de referência</label>
        <select id="system-select" value={selectedId} disabled={readOnly} onChange={(e) => choose(e.target.value)}>
          <option value="">Sem sistema</option>
          {selectedId && !known && (
            <option value={selectedId}>⚠ {typeof ref?.name === 'string' ? ref.name : selectedId} (ficheiro não encontrado)</option>
          )}
          {systems.map((c) => (
            <option key={c.docId} value={c.docId}>
              {c.name ?? c.filename}
            </option>
          ))}
        </select>
      </div>
      {status.state === 'none' && <p className="note">Sem sistema associado, os itens, atributos e condições escrevem-se à mão e não podem ser verificados. Associar um sistema dá-te listas para escolher.</p>}
      {status.state === 'missing' && (
        <p className="note warn">
          Não encontrei o sistema «{typeof ref?.name === 'string' ? ref.name : status.id}» na pasta de sistemas. Os dados da campanha estão intactos, mas as referências não podem ser verificadas. Importa o sistema ou escolhe outra.
        </p>
      )}
      {status.state === 'ok' && (
        <p className="note ok">
          Sistema «{status.name}», revisão {status.revision}. {orphans === 0 ? 'Todas as referências existem.' : `${orphans} ${orphans === 1 ? 'referência aponta' : 'referências apontam'} para entradas que já não existem.`}
        </p>
      )}
      {status.state === 'changed' && (
        <div className="note warn">
          <p>
            O sistema «{status.name}» mudou desde a última verificação (revisão {status.seen ?? '?'} → {status.revision}). As definições (nomes, pesos, regras) já refletem as alterações.{' '}
            {orphans > 0
              ? `${orphans} ${orphans === 1 ? 'referência aponta' : 'referências apontam'} para entradas removidas: revê os avisos em baixo.`
              : 'Nenhuma referência ficou sem destino.'}
          </p>
          <button type="button" className="btn small" disabled={readOnly} onClick={acknowledge}>
            Marcar como verificada
          </button>
        </div>
      )}
    </div>
  );
}

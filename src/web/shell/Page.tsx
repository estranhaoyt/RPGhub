import { useMemo, useState } from 'react';
import { searchDocument } from '../../core/doc/search';
import { itemsOf, itemTitle, locatePath } from '../../core/sections/registry';
import type { NavItem } from '../../core/sections/types';
import { countBy, pathToString, type Issue } from '../../core/validation/issues';
import type { JsonObject } from '../../core/lib/path';
import { useApp } from '../state/app';
import { CategoriesView, CollectionView, FormView } from '../components/views';

export function ActiveView({ nav }: { nav: NavItem }) {
  switch (nav.type) {
    case 'form':
      return <FormView key={nav.id} nav={nav} />;
    case 'collection':
      return <CollectionView key={nav.id} nav={nav} />;
    case 'categories':
      return <CategoriesView key={nav.id} />;
    case 'live':
      return null; // a mesa não é uma página: ocupa o ecrã (ver shell/Shell.tsx)
  }
}

export function SearchBox({ kind, doc }: { kind: 'system' | 'campaign'; doc: JsonObject }) {
  const goTo = useApp((s) => s.goTo);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => searchDocument(kind, doc, query), [kind, doc, query]);
  return (
    <div className="search">
      <input
        type="search"
        aria-label="Pesquisar em todo o ficheiro"
        placeholder="Pesquisar em tudo"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
      />
      {open && query.trim() && (
        <ul className="search-results" role="listbox" aria-label="Resultados">
          {hits.length === 0 && <li className="muted small pad">Sem resultados.</li>}
          {hits.map((hit) => (
            <li key={`${hit.navId}-${hit.index}`}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => {
                  e.preventDefault(); // evita que o blur feche a lista antes do clique
                  goTo(hit.navId, hit.index);
                  setQuery('');
                  setOpen(false);
                }}
              >
                <span>{hit.title}</span>
                <span className="muted small">{hit.navLabel}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function describe(nav: readonly NavItem[], doc: JsonObject, issue: Issue): string {
  const location = locatePath(nav, issue.path);
  const item = nav.find((n) => n.id === location?.navId);
  if (!item) return pathToString(issue.path);
  if (item.type === 'collection' && location?.index !== undefined) {
    const target = itemsOf(doc, item.section)[location.index];
    return `${item.label} › ${target ? itemTitle(target, item.section) : `n.º ${location.index + 1}`}`;
  }
  return item.label;
}

export function IssuesBar({ issues, nav, doc }: { issues: readonly Issue[]; nav: readonly NavItem[]; doc: JsonObject }) {
  const open = useApp((s) => s.issuesOpen);
  const setOpen = useApp((s) => s.setIssuesOpen);
  const goTo = useApp((s) => s.goTo);
  const errors = countBy(issues, 'error');
  const warnings = countBy(issues, 'warning');
  const infos = countBy(issues, 'info');
  if (issues.length === 0) return <div className="issues-bar clear">Sem erros nem avisos.</div>;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="issues-bar">
      <button type="button" className="issues-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {errors > 0 && <span className="chip error">{plural(errors, 'erro', 'erros')}</span>}
        {warnings > 0 && <span className="chip warning">{plural(warnings, 'aviso', 'avisos')}</span>}
        {infos > 0 && <span className="chip info">{plural(infos, 'nota', 'notas')}</span>}
        <span className="muted small">{open ? 'Esconder' : 'Ver detalhes'}</span>
      </button>
      {open && (
        <ul className="issues">
          {issues.map((issue, i) => {
            const location = locatePath(nav, issue.path);
            return (
              <li key={i} className={issue.severity}>
                <button type="button" disabled={!location} title={pathToString(issue.path)} onClick={() => location && goTo(location.navId, location.index)}>
                  <span className={`chip ${issue.severity}`}>{issue.severity === 'error' ? 'Erro' : issue.severity === 'warning' ? 'Aviso' : 'Nota'}</span>
                  <span className="where">{describe(nav, doc, issue)}</span>
                  <span>{issue.message}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

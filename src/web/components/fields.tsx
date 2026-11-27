import { readImage } from '../live/image';
import { gmApi } from '../api/client';
import { useApp } from '../state/app';
import { useEffect, useId, useState } from 'react';
import { formatLooseValue, parseLooseValue } from '../../core/doc/loose';
import { newListItem, setField } from '../../core/doc/ops';
import { isObject, type JsonObject } from '../../core/lib/path';
import { itemsOf, itemTitle, navFor } from '../../core/sections/registry';
import type { FieldDescriptor } from '../../core/sections/types';
import { useEditorContext } from '../context';

interface FieldProps {
  field: FieldDescriptor;
  value: unknown;
  onChange(value: unknown): void;
  /** Ids que já estão noutras linhas da mesma lista: não se oferecem outra vez (um atributo não se repete na ficha). */
  exclude?: ReadonlySet<string>;
}

/** Listas da ficha em que cada entrada do sistema só pode aparecer uma vez (o inventário e os participantes podem repetir). */
const UNIQUE_LISTS = new Set(['attributes', 'skills', 'abilities', 'conditions', 'currency']);

const asText = (value: unknown): string => (value === undefined || value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const isString = (value: unknown): value is string => typeof value === 'string';

function Labelled({ field, id, children }: { field: FieldDescriptor; id: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>
        {field.label}
        {field.required && (
          <span className="req" title="Obrigatório">
            {' '}
            *
          </span>
        )}
      </label>
      {children}
      {field.help && <p className="help">{field.help}</p>}
    </div>
  );
}

export function FieldEditor({ field, value, onChange, exclude }: FieldProps) {
  const { readOnly } = useEditorContext();
  const id = useId();
  switch (field.type) {
    case 'boolean':
      return (
        <div className="field field-check">
          <label className="check">
            <input id={id} type="checkbox" checked={value === true} disabled={readOnly} onChange={(e) => onChange(e.target.checked)} />
            <span>{field.label}</span>
          </label>
          {field.help && <p className="help">{field.help}</p>}
        </div>
      );
    case 'image': {
      const asset = asText(value);
      return (
        <Labelled field={field} id={id}>
          <div className="image-field">
            {asset ? <img src={`/maps/${asset}`} alt="" /> : <span className="image-empty">Sem imagem</span>}
            {!readOnly && (
              <div className="image-actions">
                <label className="btn small image-pick">
                  {asset ? 'Trocar' : 'Escolher imagem'}
                  <input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const image = await readImage(file);
                      const { asset: name } = await gmApi.uploadMap(image.base64);
                      onChange(name);
                    } catch (error) {
                      useApp.getState().toast('error', (error as Error).message);
                    }
                  }} />
                </label>
                {asset && <button type="button" className="btn small" onClick={() => onChange('')}>Tirar</button>}
              </div>
            )}
          </div>
        </Labelled>
      );
    }
    case 'textarea':
      return (
        <Labelled field={field} id={id}>
          <textarea id={id} rows={4} value={asText(value)} disabled={readOnly} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
        </Labelled>
      );
    case 'number':
      return (
        <Labelled field={field} id={id}>
          <NumberInput id={id} value={value} disabled={readOnly} onChange={onChange} />
        </Labelled>
      );
    case 'date': {
      const text = asText(value);
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(text) || text === '';
      // Se o ficheiro tiver uma data em texto livre, mostra-a em vez de a esconder.
      return (
        <Labelled field={field} id={id}>
          <input id={id} type={iso ? 'date' : 'text'} value={text} disabled={readOnly} onChange={(e) => onChange(e.target.value)} />
        </Labelled>
      );
    }
    case 'select': {
      const current = asText(value);
      const known = field.options?.some((o) => o.value === current);
      return (
        <Labelled field={field} id={id}>
          <select id={id} value={current} disabled={readOnly} onChange={(e) => onChange(e.target.value)}>
            <option value="">—</option>
            {field.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            {current && !known && <option value={current}>{current} (valor personalizado)</option>}
          </select>
        </Labelled>
      );
    }
    case 'ref':
      return (
        <Labelled field={field} id={id}>
          <RefSelect id={id} field={field} value={value} onChange={onChange} {...(exclude ? { exclude } : {})} />
        </Labelled>
      );
    case 'localRef':
      return (
        <Labelled field={field} id={id}>
          <LocalRefSelect id={id} field={field} value={value} onChange={onChange} />
        </Labelled>
      );
    case 'tags':
      return <TagsField field={field} value={value} onChange={onChange} />;
    case 'lines':
      return <LinesField field={field} id={id} value={value} onChange={onChange} />;
    case 'keyvalue':
      return <KeyValueField field={field} value={value} onChange={onChange} />;
    case 'list':
      return <ListField field={field} value={value} onChange={onChange} />;
    default:
      return (
        <Labelled field={field} id={id}>
          <input id={id} type="text" value={asText(value)} disabled={readOnly} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
        </Labelled>
      );
  }
}

/** Número com texto local: permite escrever "-" ou "1," a meio sem o campo se corrigir sozinho. */
function NumberInput({ id, value, disabled, onChange }: { id: string; value: unknown; disabled: boolean; onChange(v: unknown): void }) {
  const toText = (v: unknown) => (typeof v === 'number' ? String(v) : asText(v));
  const [text, setText] = useState(toText(value));
  useEffect(() => {
    const parsed = text.trim() === '' ? undefined : Number(text.replace(',', '.'));
    if (parsed !== value && !(Number.isNaN(parsed) && typeof value !== 'number')) setText(toText(value));
  }, [value]);
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      value={text}
      disabled={disabled}
      aria-invalid={text.trim() !== '' && Number.isNaN(Number(text.replace(',', '.')))}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next.trim() === '') onChange(undefined);
        else {
          const n = Number(next.replace(',', '.'));
          if (!Number.isNaN(n)) onChange(n);
        }
      }}
    />
  );
}

function RefSelect({ id, field, value, onChange, exclude }: { id: string; field: FieldDescriptor; value: unknown; onChange(v: unknown): void; exclude?: ReadonlySet<string> }) {
  const { system, index, readOnly } = useEditorContext();
  const [showAll, setShowAll] = useState(false);
  const current = asText(value);
  if (!system) {
    // Sem sistema carregado não há lista: o id continua editável à mão, sem perder o que já lá está.
    return <input id={id} type="text" value={current} disabled={readOnly} placeholder="Associa um sistema para escolher da lista" onChange={(e) => onChange(e.target.value)} />;
  }
  const preferred = field.prefer ?? [];
  const groups = Object.entries(system.collections ?? {}).flatMap(([key, collection]) => {
    const entries = (collection.entries ?? []).filter((e) => isObject(e) && isString(e.id)).map((e) => ({ id: e.id, name: isString(e.name) && e.name ? e.name : e.id }));
    return entries.length ? [{ key, role: collection.role || key, label: collection.label || key, entries }] : [];
  });
  // Só as categorias que servem para este campo (pela "função" de cada categoria); se o sistema não tiver nenhuma, mostra tudo.
  const matching = groups.filter((g) => preferred.includes(g.role));
  const hasMatchingCategory = Object.entries(system.collections ?? {}).some(([key, c]) => preferred.includes(c.role || key));
  const narrowed = !showAll && matching.length > 0;
  const visible = narrowed ? matching : [...groups].sort((a, b) => Number(preferred.includes(b.role)) - Number(preferred.includes(a.role)));
  const shown = new Set(visible.flatMap((g) => g.entries.map((e) => e.id)));
  // O que já está noutra linha da lista não se oferece outra vez (a categoria mostrada não muda).
  const free = (entries: Array<{ id: string; name: string }>) => entries.filter((e) => !(exclude?.has(e.id) && e.id !== current));
  const nothingLeft = !!exclude && visible.every((g) => free(g.entries).length === 0);
  const elsewhere = current && index.has(current) && !shown.has(current) ? index.get(current) : undefined; // aponta para outra categoria: não desaparece
  return (
    <>
      <select id={id} value={current} disabled={readOnly} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {current && !index.has(current) && <option value={current}>⚠ {current} (já não existe no sistema)</option>}
        {elsewhere && (
          <option value={current}>
            {elsewhere.entry.name} ({elsewhere.collectionLabel})
          </option>
        )}
        {visible.length === 1
          ? free(visible[0]!.entries).map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))
          : visible.map((group) => (
              <optgroup key={group.key} label={group.label}>
                {free(group.entries).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </optgroup>
            ))}
      </select>
      {nothingLeft && <p className="help">Já está tudo o que o sistema tem para este campo.</p>}
      {narrowed && groups.length > matching.length && (
        <button type="button" className="link-btn" onClick={() => setShowAll(true)}>
          Mostrar todas as categorias
        </button>
      )}
      {showAll && hasMatchingCategory && (
        <button type="button" className="link-btn" onClick={() => setShowAll(false)}>
          Mostrar só {matching.map((g) => g.label).join(', ')}
        </button>
      )}
      {!hasMatchingCategory && groups.length > 0 && <p className="help">Este sistema não tem uma categoria com a função certa para este campo (define-a em «Gerir categorias»): a mostrar todas.</p>}
      {hasMatchingCategory && matching.length === 0 && <p className="help">A categoria correspondente ainda não tem entradas neste sistema.</p>}
    </>
  );
}

function LocalRefSelect({ id, field, value, onChange }: { id: string; field: FieldDescriptor; value: unknown; onChange(v: unknown): void }) {
  const { doc, kind, readOnly } = useEditorContext();
  const current = asText(value);
  const nav = navFor(kind, doc).find((n) => n.type === 'collection' && n.section.key === field.section);
  const options = nav && nav.type === 'collection' ? itemsOf(doc, nav.section).map((item) => ({ id: asText(item.id), label: itemTitle(item, nav.section) })) : [];
  return (
    <select id={id} value={current} disabled={readOnly} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {current && !options.some((o) => o.id === current) && <option value={current}>⚠ {current} (não existe nesta campanha)</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function TagsField({ field, value, onChange }: FieldProps) {
  const { readOnly } = useEditorContext();
  const tags = Array.isArray(value) ? value.filter(isString) : [];
  const [draft, setDraft] = useState('');
  const commit = () => {
    const tag = draft.trim();
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
    setDraft('');
  };
  return (
    <div className="field" role="group" aria-label={field.label}>
      <span className="label">{field.label}</span>
      <div className="tags">
        {tags.map((tag) => (
          <span className="tag" key={tag}>
            {tag}
            <button type="button" disabled={readOnly} aria-label={`Remover etiqueta ${tag}`} onClick={() => onChange(tags.filter((t) => t !== tag))}>
              ×
            </button>
          </span>
        ))}
        <input
          value={draft}
          disabled={readOnly}
          aria-label={`Nova etiqueta em ${field.label}`}
          placeholder="Escreve e prime Enter"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1));
          }}
        />
      </div>
    </div>
  );
}

function LinesField({ field, id, value, onChange }: FieldProps & { id: string }) {
  const { readOnly } = useEditorContext();
  const lines = Array.isArray(value) ? value.filter(isString) : [];
  const [text, setText] = useState(lines.join('\n'));
  useEffect(() => {
    if (JSON.stringify(text.split('\n').filter((l) => l.trim() !== '')) !== JSON.stringify(lines)) setText(lines.join('\n'));
  }, [value]);
  return (
    <Labelled field={field} id={id}>
      <textarea
        id={id}
        rows={3}
        value={text}
        disabled={readOnly}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split('\n').filter((l) => l.trim() !== ''));
        }}
      />
    </Labelled>
  );
}

function LooseInput({ value, label, disabled, onChange }: { value: unknown; label: string; disabled: boolean; onChange(v: unknown): void }) {
  const [text, setText] = useState(formatLooseValue(value));
  useEffect(() => {
    if (JSON.stringify(parseLooseValue(text)) !== JSON.stringify(value)) setText(formatLooseValue(value));
  }, [value]);
  return (
    <input
      aria-label={label}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseLooseValue(e.target.value));
      }}
    />
  );
}

function KeyValueField({ field, value, onChange }: FieldProps) {
  const { readOnly } = useEditorContext();
  const data: JsonObject = isObject(value) ? value : {};
  const entries = Object.entries(data);
  const rename = (oldKey: string, newKey: string) => {
    if (newKey !== oldKey && newKey in data) return; // chave repetida: ignora
    onChange(Object.fromEntries(entries.map(([k, v]) => [k === oldKey ? newKey : k, v])));
  };
  const addRow = () => {
    let key = 'campo';
    for (let n = 2; key in data; n++) key = `campo-${n}`;
    onChange({ ...data, [key]: '' });
  };
  return (
    <div className="field" role="group" aria-label={field.label}>
      <span className="label">{field.label}</span>
      {field.help && <p className="help">{field.help}</p>}
      {entries.length > 0 && (
        <div className="kv">
          {entries.map(([key, v], i) => (
            <div className="kv-row" key={i}>
              <input aria-label={`Nome do campo ${i + 1}`} value={key} disabled={readOnly} onChange={(e) => rename(key, e.target.value)} />
              <LooseInput
                value={v}
                label={`Valor de ${key}`}
                disabled={readOnly}
                onChange={(next) => onChange(Object.fromEntries(entries.map(([k, old]) => [k, k === key ? next : old])))}
              />
              <button type="button" className="icon-btn" disabled={readOnly} aria-label={`Remover campo ${key}`} onClick={() => onChange(Object.fromEntries(entries.filter(([k]) => k !== key)))}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="btn small" disabled={readOnly} onClick={addRow}>
        Adicionar campo
      </button>
    </div>
  );
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0) && !(isObject(value) && Object.keys(value).length === 0);
}

function ListField({ field, value, onChange }: FieldProps) {
  const { readOnly } = useEditorContext();
  const items = Array.isArray(value) ? value : [];
  const primary = (field.itemFields ?? []).filter((f) => !f.advanced);
  const advanced = (field.itemFields ?? []).filter((f) => f.advanced);
  return (
    <fieldset className="list">
      <legend>
        {field.label}
      </legend>
      {items.map((item, i) => {
        const obj: JsonObject = isObject(item) ? item : {};
        // O que já está noutras linhas desta lista sai das opções (a própria linha mantém a sua escolha).
        const taken = (key: string): ReadonlySet<string> | undefined =>
          UNIQUE_LISTS.has(field.key) ? new Set(items.flatMap((other, j) => (j !== i && isObject(other) && isString(other[key]) && other[key] ? [other[key] as string] : []))) : undefined;
        const update = (sub: FieldDescriptor) => (next: unknown) => onChange(items.map((it, j) => (j === i ? setField(isObject(it) ? it : {}, sub, next) : it)));
        return (
          <div className="list-item" key={isString(obj.id) ? obj.id : i}>
            <div className="list-item-body">
              <div className="list-item-fields">
                {primary.map((sub) => {
                  const exclude = sub.type === 'ref' ? taken(sub.key) : undefined;
                  return <FieldEditor key={sub.key} field={sub} value={obj[sub.key]} onChange={update(sub)} {...(exclude ? { exclude } : {})} />;
                })}
              </div>
              {advanced.length > 0 && (
                <details className="more" open={advanced.some((sub) => hasValue(obj[sub.key])) || undefined}>
                  <summary>Mais campos</summary>
                  <div className="list-item-fields">
                    {advanced.map((sub) => (
                      <FieldEditor key={sub.key} field={sub} value={obj[sub.key]} onChange={update(sub)} />
                    ))}
                  </div>
                </details>
              )}
            </div>
            <button type="button" className="icon-btn" disabled={readOnly} aria-label={`Remover ${field.label.toLowerCase()} n.º ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        );
      })}
      <button type="button" className="btn small" disabled={readOnly} onClick={() => onChange([...items, newListItem(field)])}>
        {field.addLabel ?? 'Adicionar'}
      </button>
    </fieldset>
  );
}

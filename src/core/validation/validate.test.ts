import { describe, expect, it } from 'vitest';
import { createSystem, createCampaign, linkSystem } from '../doc/factories';
import { addItem, changeItemField, newListItem } from '../doc/ops';
import { CAMPAIGN_SECTIONS, collectionSection, campaignNav } from '../sections/registry';
import { hasErrors } from './issues';
import { validateDocument } from './validate';
import type { JsonObject } from '../lib/path';
import type { SystemFile } from '../model/system';
import type { FieldDescriptor } from '../sections/types';

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('validateDocument — estrutura', () => {
  it('um sistema e uma campanha recém-criadas são válidas', () => {
    const system = createSystem({ name: 'Cinzas de Ébano' });
    expect(hasErrors(validateDocument(system, { expectedKind: 'system' }))).toBe(false);
    expect(hasErrors(validateDocument(createCampaign({ name: 'Campanha 1' }), { expectedKind: 'campaign' }))).toBe(false);
  });

  it('identifica campos obrigatórios em falta, com caminho e mensagem em português', () => {
    const doc = { ...createSystem({ name: 'x' }), meta: {} };
    const issues = validateDocument(doc);
    const missing = issues.find((i) => i.path.join('.') === 'meta.name');
    expect(missing?.severity).toBe('error');
    expect(missing?.message).toContain('obrigatório');
  });

  it('identifica tipos errados', () => {
    const doc = { ...createCampaign({ name: 's' }), characters: [{ id: 'a', name: 'Aria', level: 'alto' }] };
    const issue = validateDocument(doc).find((i) => i.path.join('.') === 'characters.0.level');
    expect(issue?.severity).toBe('error');
  });

  it('recusa kind desconhecido e ficheiro do tipo errado', () => {
    expect(codes(validateDocument({ kind: 'outra-coisa' }))).toContain('unknown-kind');
    expect(codes(validateDocument(createCampaign({ name: 's' }), { expectedKind: 'system' }))).toEqual(['wrong-kind']);
    expect(codes(validateDocument(42))).toEqual(['not-object']);
  });

  it('não trata campos desconhecidos como problema (sistemas personalizados)', () => {
    const system = createSystem({ name: 'c' }) as JsonObject;
    const doc = {
      ...system,
      meta: { ...(system.meta as JsonObject), campoExtra: { x: 1 } },
      collections: {
        ...(system.collections as JsonObject),
        hackers: { label: 'Programas', entries: [{ id: 'ice', name: 'Gelo', data: { nivel: 3, formula: '2d6+1' }, extra: true }] },
      },
      algoNovo: [1, 2, 3],
    };
    expect(validateDocument(doc)).toEqual(expect.not.arrayContaining([expect.objectContaining({ severity: 'error' })]));
  });

  it('recusa formatos mais recentes e desatualizados', () => {
    const c = createSystem({ name: 'c' });
    expect(codes(validateDocument({ ...c, formatVersion: 99 }))).toContain('format-too-new');
    expect(codes(validateDocument({ ...c, formatVersion: 0 }))).toContain('outdated-format');
  });
});

describe('validateDocument — consistência interna', () => {
  it('ids duplicados em toda o sistema são erro', () => {
    const c = createSystem({ name: 'c' }) as JsonObject;
    const collections = c.collections as Record<string, { label: string; entries: unknown[] }>;
    const doc = {
      ...c,
      collections: {
        ...collections,
        items: { label: 'Itens', entries: [{ id: 'espada', name: 'Espada' }] },
        creatures: { label: 'Criaturas', entries: [{ id: 'espada', name: 'Espadachim' }] },
      },
    };
    const dup = validateDocument(doc).find((i) => i.code === 'duplicate-id');
    expect(dup?.path.join('.')).toBe('collections.creatures.entries.0.id');
  });

  it('ids duplicados numa lista da campanha são erro', () => {
    const doc = { ...createCampaign({ name: 's' }), npcs: [{ id: 'n1', name: 'A' }, { id: 'n1', name: 'B' }] };
    expect(codes(validateDocument(doc))).toContain('duplicate-id');
  });

  it('referência local a um item que não existe é aviso, não erro', () => {
    const doc = { ...createCampaign({ name: 's' }), npcs: [{ id: 'n1', name: 'A', location: 'loc_inexistente' }] };
    const issue = validateDocument(doc).find((i) => i.code === 'orphan-local-ref');
    expect(issue?.severity).toBe('warning');
  });

  it('item de lista sem ref nem nome é aviso', () => {
    const doc = { ...createCampaign({ name: 's' }), characters: [{ id: 'p', name: 'Aria', attributes: [{ value: 3 }] }] };
    expect(validateDocument(doc).find((i) => i.code === 'item-incomplete')?.severity).toBe('warning');
  });
});

describe('validateDocument — relação campanha ↔ sistema', () => {
  const base0 = createSystem({ name: 'Camp' });
  const system: SystemFile = {
    ...base0,
    revision: 4,
    collections: { ...base0.collections, items: { label: 'Itens', entries: [{ id: 'espada', name: 'Espada' }] } },
  };
  const link = { id: system.id, name: 'Camp', revision: 4 };
  const base = () => linkSystem(createCampaign({ name: 's' }), link);

  it('sem sistema associado devolve apenas informação', () => {
    const issues = validateDocument(createCampaign({ name: 's' }));
    expect(issues.map((i) => i.severity)).toEqual(['info']);
  });

  it('referência existente não gera problemas; inexistente gera aviso (nunca erro nem remoção)', () => {
    const ok = { ...base(), characters: [{ id: 'p', name: 'Aria', inventory: [{ id: 'i1', itemRef: 'espada', quantity: 1 }] }] };
    expect(validateDocument(ok, { system })).toEqual([]);

    const orphan = { ...base(), characters: [{ id: 'p', name: 'Aria', inventory: [{ id: 'i1', itemRef: 'removida' }] }] };
    const issues = validateDocument(orphan, { system });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning', code: 'orphan-ref' });
    expect(issues[0]!.path.join('.')).toBe('characters.0.inventory.0.itemRef');
  });

  it('avisa quando o sistema mudou desde a última verificação', () => {
    const stale = { ...base(), systemRef: { id: system.id, revisionSeen: 2 } };
    expect(codes(validateDocument(stale, { system }))).toContain('system-changed');
  });

  it('é erro usar como referência um sistema com outro id', () => {
    const other = { ...system, id: 'camp_outra' };
    expect(codes(validateDocument(base(), { system: other }))).toContain('system-mismatch');
  });
});

describe('coerência entre o registo de formulários e os schemas', () => {
  it('um item novo de cada secção só tem erros nos campos marcados como obrigatórios', () => {
    for (const section of CAMPAIGN_SECTIONS) {
      const { doc } = addItem(createCampaign({ name: 's' }) as JsonObject, section);
      const errors = validateDocument(doc).filter((i) => i.severity === 'error');
      const required = section.fields.filter((f) => f.required).map((f) => f.key);
      const errorKeys = errors.map((e) => String(e.path[e.path.length - 1]));
      expect(errorKeys.sort(), section.key).toEqual(required.sort());
    }
  });

  it('um item novo de cada lista aninhada só tem erros nos sub-campos obrigatórios', () => {
    let checked = 0;
    const check = (label: string, parent: JsonObject, field: FieldDescriptor, wrap: (value: JsonObject) => JsonObject) => {
      const item = newListItem(field);
      const errors = validateDocument(wrap({ ...parent, [field.key]: [item] })).filter((i) => i.severity === 'error');
      const required = (field.itemFields ?? []).filter((f) => f.required).map((f) => f.key);
      expect(errors.map((e) => String(e.path[e.path.length - 1])).sort(), label).toEqual(required.sort());
      checked++;
    };
    const base = createCampaign({ name: 's' }) as JsonObject;
    for (const section of CAMPAIGN_SECTIONS) {
      const parent: JsonObject = { id: 'p1' };
      for (const f of section.fields) if (f.required) parent[f.key] = 'valor';
      for (const field of section.fields.filter((f) => f.type === 'list')) {
        check(`${section.key}.${field.key}`, parent, field, (p) => ({ ...base, [section.key]: [p] }));
      }
    }
    for (const nav of campaignNav()) {
      if (nav.type !== 'form' || nav.path.length) continue;
      for (const field of nav.fields.filter((f) => f.type === 'list')) check(`root.${field.key}`, {}, field, (p) => ({ ...base, ...p }));
    }
    expect(checked).toBeGreaterThan(8);
  });

  it('as entradas de coleções do sistema exigem apenas nome', () => {
    const c = createSystem({ name: 'c' }) as JsonObject;
    const { doc } = addItem(c, collectionSection('items', 'Itens'));
    const errors = validateDocument(doc).filter((i) => i.severity === 'error');
    expect(errors.map((e) => e.path.join('.'))).toEqual(['collections.items.entries.0.name']);
  });

  it('depois de preencher o nome, o item novo fica válido', () => {
    const section = CAMPAIGN_SECTIONS[0]!;
    const { doc } = addItem(createCampaign({ name: 's' }) as JsonObject, section);
    const filled = changeItemField(doc, section, 0, section.fields[0]!, 'Aria');
    expect(hasErrors(validateDocument(filled))).toBe(false);
  });
});

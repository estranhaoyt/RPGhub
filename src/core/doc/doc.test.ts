import { describe, expect, it } from 'vitest';
import { addCollection, addItem, changeFormField, changeItemField, cleanValue, newListItem, removeCollection, removeItem, renameCollection } from './ops';
import { createSystem, createCampaign, forkForSaveAs, linkSystem, touchForSave, unlinkSystem } from './factories';
import { openFromText } from './open';
import { filterIndexes, itemMatches, searchDocument } from './search';
import { collectionSection, CAMPAIGN_SECTIONS, systemNav, locatePath, campaignNav } from '../sections/registry';
import { serialize } from '../format/serialize';
import { findRefsTo, linkStatus, buildSystemIndex } from '../validation/references';
import type { JsonObject } from '../lib/path';
import { hasErrors } from '../validation/issues';

const systemDoc = () => createSystem({ name: 'Camp' }) as JsonObject;
const items = collectionSection('items', 'Itens');
const entriesOf = (doc: JsonObject, key = 'items') => ((doc.collections as any)[key].entries as JsonObject[]);

describe('ops — entradas do sistema', () => {
  it('uma entrada nova ganha id de slug quando o nome é escrito pela primeira vez', () => {
    let doc = addItem(systemDoc(), items).doc;
    expect(entriesOf(doc)[0]!.id).toMatch(/^novo-/);
    doc = changeItemField(doc, items, 0, items.fields[0]!, 'Espada Longa');
    expect(entriesOf(doc)[0]).toMatchObject({ id: 'espada-longa', name: 'Espada Longa' });
  });

  it('o id nunca muda depois de definido, mesmo ao renomear', () => {
    let doc = addItem(systemDoc(), items).doc;
    doc = changeItemField(doc, items, 0, items.fields[0]!, 'Espada Longa');
    doc = changeItemField(doc, items, 0, items.fields[0]!, 'Lâmina do Alvorecer');
    expect(entriesOf(doc)[0]).toMatchObject({ id: 'espada-longa', name: 'Lâmina do Alvorecer' });
  });

  it('evita colisões de ids em toda o sistema (mesmo noutra coleção)', () => {
    let doc = addItem(systemDoc(), items).doc;
    doc = changeItemField(doc, items, 0, items.fields[0]!, 'Gelo');
    const creatures = collectionSection('creatures', 'Criaturas');
    doc = addItem(doc, creatures).doc;
    doc = changeItemField(doc, creatures, 0, creatures.fields[0]!, 'Gelo');
    expect(entriesOf(doc, 'creatures')[0]!.id).toBe('gelo-2');
  });

  it('campos vazios saem do ficheiro, mas os obrigatórios ficam para a validação os apanhar', () => {
    let doc = addItem(systemDoc(), items).doc;
    const [name, summary] = items.fields;
    doc = changeItemField(doc, items, 0, name!, 'Poção');
    doc = changeItemField(doc, items, 0, summary!, 'Cura 2d4');
    doc = changeItemField(doc, items, 0, summary!, '');
    expect(entriesOf(doc)[0]).not.toHaveProperty('summary');
    doc = changeItemField(doc, items, 0, name!, '');
    expect(entriesOf(doc)[0]).toHaveProperty('name', '');
    expect(hasErrors(openFromText('system', serialize(doc)).issues)).toBe(true);
  });

  it('preserva campos desconhecidos ao editar um item', () => {
    const doc = systemDoc();
    (doc.collections as any).items.entries.push({ id: 'x', name: 'X', desconhecido: { a: [1, 2] } });
    const changed = changeItemField(doc, items, 0, items.fields[0]!, 'Y');
    expect(entriesOf(changed)[0]).toEqual({ id: 'x', name: 'Y', desconhecido: { a: [1, 2] } });
  });

  it('remove itens sem tocar nos outros', () => {
    let doc = addItem(addItem(systemDoc(), items).doc, items).doc;
    doc = changeItemField(doc, items, 1, items.fields[0]!, 'B');
    doc = removeItem(doc, items, 0);
    expect(entriesOf(doc).map((e) => e.name)).toEqual(['B']);
  });
});

describe('ops — categorias, formulários e listas', () => {
  it('cria, renomeia e remove categorias personalizadas', () => {
    let { doc, key } = addCollection(systemDoc(), 'Programas de Hacking');
    expect(key).toBe('programas-de-hacking');
    expect(addCollection(doc, 'Programas de Hacking').key).toBe('programas-de-hacking-2');
    doc = renameCollection(doc, key, 'Programas');
    expect((doc.collections as any)[key].label).toBe('Programas');
    expect(systemNav(doc).some((n) => n.id === `coll:${key}`)).toBe(true);
    doc = removeCollection(doc, key);
    expect(doc.collections).not.toHaveProperty(key);
  });

  it('formulários simples criam o objeto em falta e limpam valores vazios', () => {
    const doc = systemDoc();
    const nameField = { key: 'name', label: 'Nome', type: 'text' as const };
    const withSystem = changeFormField(doc, ['ruleset'], { ...nameField }, 'D&D');
    expect((withSystem.ruleset as any).name).toBe('D&D');
    expect(changeFormField(withSystem, ['ruleset'], nameField, '').ruleset).toEqual({});
  });

  it('cleanValue', () => {
    expect([cleanValue(''), cleanValue([]), cleanValue({}), cleanValue(null), cleanValue(0), cleanValue(false)]).toEqual([undefined, undefined, undefined, undefined, 0, false]);
  });

  it('newListItem só gera id em listas cujos itens o têm', () => {
    const character = CAMPAIGN_SECTIONS[0]!;
    const inventory = character.fields.find((f) => f.key === 'inventory')!;
    const attributes = character.fields.find((f) => f.key === 'attributes')!;
    expect(newListItem(inventory).id).toMatch(/^inv_/);
    expect(newListItem(attributes)).toEqual({});
  });
});

describe('pesquisa', () => {
  it('ignora maiúsculas e acentos e exige todos os termos', () => {
    const item = { name: 'Poção de Cura', summary: 'Recupera vida', data: { custo: 50 } };
    expect(itemMatches(item, 'pocao CURA')).toBe(true);
    expect(itemMatches(item, 'poção 50')).toBe(true);
    expect(itemMatches(item, 'poção veneno')).toBe(false);
    expect(itemMatches(item, '   ')).toBe(true);
  });

  it('filtra índices e pesquisa em todas as secções', () => {
    expect(filterIndexes([{ name: 'A' }, { name: 'Bruxo' }, { name: 'bruxa' }], 'brux')).toEqual([1, 2]);
    const campaign = {
      ...createCampaign({ name: 's' }),
      characters: [{ id: 'p1', name: 'Aria' }],
      npcs: [{ id: 'n1', name: 'Mestre Aria' }, { id: 'n2', name: 'Bruto' }],
    } as JsonObject;
    const hits = searchDocument('campaign', campaign, 'aria');
    expect(hits.map((h) => [h.navId, h.index, h.title])).toEqual([['characters', 0, 'Aria'], ['npcs', 0, 'Mestre Aria']]);
  });
});

describe('fábricas e abertura de ficheiros', () => {
  it('criar um sistema dá categorias sugeridas vazias — sem dados de exemplo', () => {
    const c = createSystem({ name: ' Camp ' }) as any;
    expect(c.meta.name).toBe('Camp');
    expect(c.id).toMatch(/^sys_/);
    expect(Object.values(c.collections).every((col: any) => col.entries.length === 0)).toBe(true);
  });

  it('touchForSave sobe a revisão e a data, sem mutar o original', () => {
    const c = systemDoc();
    const saved = touchForSave(c, new Date('2030-01-01T00:00:00Z'));
    expect(saved).toMatchObject({ revision: 1, meta: { updatedAt: '2030-01-01T00:00:00.000Z', name: 'Camp' } });
    expect(c.revision).toBe(0);
  });

  it('«Guardar como» cria uma nova identidade e regista a origem', () => {
    const original = touchForSave(systemDoc());
    const copy = forkForSaveAs(original, 'Cópia');
    expect(copy.id).not.toBe(original.id);
    expect(copy).toMatchObject({ revision: 0, meta: { name: 'Cópia' }, derivedFrom: { id: original.id, revision: 1 } });
  });

  it('ligar e desligar uma campanha a um sistema', () => {
    const s = linkSystem(createCampaign({ name: 's' }) as JsonObject, { id: 'camp_1', name: 'C', revision: 3, file: 'c.system.json' });
    expect(s.systemRef).toEqual({ id: 'camp_1', name: 'C', file: 'c.system.json', revisionSeen: 3 });
    expect(unlinkSystem(s)).not.toHaveProperty('systemRef');
  });

  it('abrir um ficheiro guardado não o marca como alterado', () => {
    const doc = systemDoc();
    const opened = openFromText('system', serialize(doc));
    expect(serialize(opened.doc)).toBe(opened.savedText);
  });

  it('abrir um ficheiro editado à mão (4 espaços, campos extra) preserva tudo e não parece alterado', () => {
    const handmade = JSON.stringify({ ...systemDoc(), meuCampo: { a: [1] } }, null, 4);
    const opened = openFromText('system', handmade);
    expect(opened.doc).toHaveProperty('meuCampo');
    expect(serialize(opened.doc)).toBe(opened.savedText);
  });

  it('JSON inválido abre sem documento e com o erro localizado', () => {
    const opened = openFromText('campaign', '{ "kind": ');
    expect(opened.doc).toBeNull();
    expect(opened.parseError?.message).toContain('JSON inválido');
    expect(opened.savedText).toBe('{ "kind": ');
  });

  it('formato mais recente abre em modo de leitura', () => {
    const opened = openFromText('system', serialize({ ...systemDoc(), formatVersion: 9 }));
    expect(opened).toMatchObject({ readOnly: true });
    expect(opened.issues[0]?.code).toBe('format-too-new');
  });

  it('ficheiro do tipo errado é recusado pela validação', () => {
    expect(openFromText('system', serialize(createCampaign({ name: 's' }))).issues[0]?.code).toBe('wrong-kind');
  });
});

describe('referências e impacto', () => {
  const system = (() => {
    const c = systemDoc();
    (c.collections as any).items.entries.push({ id: 'espada', name: 'Espada' });
    return { ...c, revision: 2 } as any;
  })();

  it('indexa entradas de qualquer coleção por id', () => {
    const index = buildSystemIndex(system);
    expect(index.get('espada')).toMatchObject({ collection: 'items', collectionLabel: 'Itens e equipamento' });
  });

  it('encontra todas as referências a uma entrada, incluindo em listas aninhadas e no inventário partilhado', () => {
    const campaign = {
      ...createCampaign({ name: 's' }),
      characters: [{ id: 'p', name: 'Aria', inventory: [{ id: 'i', itemRef: 'espada' }, { id: 'j', itemRef: 'outro' }] }],
      sharedInventory: [{ id: 'k', itemRef: 'espada' }],
    };
    const sites = findRefsTo(campaign, 'espada').map((s) => s.path.join('.'));
    expect(sites).toEqual(['characters.0.inventory.0.itemRef', 'sharedInventory.0.itemRef']);
  });

  it('estado da ligação: sem sistema, em falta, ok, alterada', () => {
    const s = createCampaign({ name: 's' });
    expect(linkStatus(s, null)).toEqual({ state: 'none' });
    const linked = linkSystem(s as JsonObject, { id: system.id, name: 'Camp', revision: 2 });
    expect(linkStatus(linked, null)).toMatchObject({ state: 'missing' });
    expect(linkStatus(linked, system)).toMatchObject({ state: 'ok', revision: 2 });
    expect(linkStatus(linked, { ...system, revision: 5 })).toMatchObject({ state: 'changed', seen: 2, revision: 5 });
  });

  it('localiza o separador responsável por um caminho de erro', () => {
    const nav = campaignNav();
    expect(locatePath(nav, ['characters', 2, 'name'])).toEqual({ navId: 'characters', index: 2 });
    expect(locatePath(nav, ['sharedInventory', 0, 'itemRef'])).toEqual({ navId: 'shared' });
    expect(locatePath(nav, ['meta', 'name'])).toEqual({ navId: 'meta' });
    expect(locatePath(systemNav(system), ['collections', 'items', 'entries', 0, 'name'])).toEqual({ navId: 'coll:items', index: 0 });
  });
});

import { formatLooseValue, parseLooseValue } from './loose';

describe('valores livres (dados do sistema)', () => {
  it('infere números, booleanos, texto, JSON e texto forçado com aspas', () => {
    expect(parseLooseValue('12')).toBe(12);
    expect(parseLooseValue('-1.5')).toBe(-1.5);
    expect(parseLooseValue('true')).toBe(true);
    expect(parseLooseValue('1d8+2')).toBe('1d8+2');
    expect(parseLooseValue('007')).toBe('007'); // não perde zeros à esquerda
    expect(parseLooseValue('"5"')).toBe('5');
    expect(parseLooseValue('{"a":[1,2]}')).toEqual({ a: [1, 2] });
    expect(parseLooseValue('{"a":')).toBe('{"a":'); // JSON a meio da escrita não explode
    expect(parseLooseValue('  ')).toBe('');
  });

  it('ida e volta sem mudar o tipo do valor', () => {
    for (const value of ['5', 'true', '1d8', '{"a":1}', 'texto', 5, true, 0, -2.5, { a: [1, { b: 2 }] }, ['x'], '', '007']) {
      expect(parseLooseValue(formatLooseValue(value)), JSON.stringify(value)).toEqual(value);
    }
  });
});

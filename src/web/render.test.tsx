import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { createSystem, createCampaign, linkSystem } from '../core/doc/factories';
import { serialize } from '../core/format/serialize';
import type { JsonObject } from '../core/lib/path';
import { getAt } from '../core/lib/path';
import type { SystemFile } from '../core/model/system';
import { CAMPAIGN_SECTIONS, systemNav, campaignNav } from '../core/sections/registry';
import { buildSystemIndex } from '../core/validation/references';
import { validateDocument } from '../core/validation/validate';
import { EditorContext, type EditorContextValue } from './context';
import { BackupsDialog, NewFileDialog, SaveAsDialog } from './components/dialogs';
import { Shell as EditorScreen } from './shell/Shell';
import { FieldEditor } from './components/fields';
import { Launcher as Home, deleteQuestion } from './components/Launcher';
import { RawEditor } from './components/RawEditor';
import { isDirty, useApp } from './state/app';

const base = createSystem({ name: 'Cinzas de Ébano' });
const system: SystemFile = {
  ...base,
  revision: 3,
  collections: {
    ...base.collections,
    items: { label: 'Itens e equipamento', entries: [{ id: 'espada-longa', name: 'Espada Longa', tags: ['arma'], data: { dano: '1d8', peso: 2 } }] },
    attributes: { label: 'Atributos', entries: [{ id: 'forca', name: 'Força' }] },
    hackers: { label: 'Programas', entries: [{ id: 'gelo', name: 'Gelo', extra: { qualquer: 'coisa' } }] },
  },
  rules: [{ id: 'combate', title: 'Combate', topic: 'combat', text: 'Rolar 2d6.' }],
};

const campaign = {
  ...linkSystem(createCampaign({ name: 'Noite na Torre' }) as JsonObject, { id: system.id, name: system.meta.name, revision: 2 }),
  campoDesconhecido: { x: 1 },
  characters: [
    {
      id: 'pc_1',
      name: 'Aria',
      player: 'Rita',
      level: 3,
      attributes: [{ ref: 'forca', value: 14 }, { ref: 'removida', value: 1 }],
      resources: [{ name: 'PV', current: 8, max: 12 }],
      conditions: [{ name: 'Assustada', note: '2 turnos' }],
      inventory: [{ id: 'inv_1', itemRef: 'espada-longa', quantity: 1, equipped: true, state: { cargas: 3 } }],
      data: { alinhamento: 'caótico' },
    },
  ],
  sharedInventory: [{ id: 'inv_2', name: 'Corda', quantity: 2 }],
  npcs: [{ id: 'npc_1', name: 'Mestre Orvil', location: 'loc_1', relations: [{ target: 'pc_1', kind: 'mentor' }] }],
  locations: [{ id: 'loc_1', name: 'Torre', visited: true, pointsOfInterest: ['Biblioteca', 'Cripta'] }],
  encounters: [{ id: 'enc_1', name: 'Golems', kind: 'combat', participants: [{ ref: 'gelo', count: 2 }], tests: [{ description: 'Abrir a porta', result: '14' }] }],
  quests: [{ id: 'qst_1', title: 'A relíquia', status: 'active', objectives: [{ text: 'Entrar', done: true }] }],
  journal: [{ id: 'jrn_1', kind: 'clue', text: 'Pegadas frescas' }],
  gmNotes: [{ id: 'gmn_1', title: 'Segredo', kind: 'secret', text: 'O vilão é o bibliotecário' }],
  worldState: [{ id: 'wld_1', title: 'Guilda hostil', ref: 'gelo' }],
  history: [{ id: 'his_1', title: 'Sessão 0', number: 0, summary: 'Início' }],
} as JsonObject;

const context = (doc: JsonObject, kind: 'system' | 'campaign', withSystem: SystemFile | null): EditorContextValue => ({
  kind,
  doc,
  system: withSystem,
  index: buildSystemIndex(withSystem),
  issues: validateDocument(doc, { system: withSystem }),
  readOnly: false,
});

/**
 * No SSR o React lê o snapshot de servidor do Zustand, que é o estado INICIAL (no browser lê o atual).
 * Para renderizar estados concretos, o teste escreve também no objeto de estado inicial.
 */
const pristine = { ...useApp.getInitialState() };
const setStore = (partial: Partial<ReturnType<typeof useApp.getState>>) => {
  Object.assign(useApp.getInitialState(), partial);
  useApp.setState(partial);
};

const open = (doc: JsonObject, kind: 'system' | 'campaign', extra: Partial<ReturnType<typeof useApp.getState>> = {}) =>
  setStore({
    current: { kind, filename: `x.${kind}.json`, etag: 'e', doc, savedText: serialize(doc), parseError: null, readOnly: false },
    system: kind === 'campaign' ? system : null,
    navId: 'meta',
    mode: 'form',
    ...extra,
  });

beforeEach(() => {
  Object.assign(useApp.getInitialState(), pristine);
  useApp.setState(pristine, true);
});

describe('renderização — todos os tipos de campo com dados completos', () => {
  it('cada campo de cada secção da campanha renderiza com o valor real, sem exceções', () => {
    const ctx = context(campaign, 'campaign', system);
    let rendered = 0;
    const render = (field: Parameters<typeof FieldEditor>[0]['field'], value: unknown) => {
      const html = renderToString(
        <EditorContext.Provider value={ctx}>
          <FieldEditor field={field} value={value} onChange={() => undefined} />
        </EditorContext.Provider>,
      );
      expect(html.length).toBeGreaterThan(0);
      rendered++;
      return html;
    };
    for (const section of CAMPAIGN_SECTIONS) {
      const item = (getAt(campaign, section.path) as JsonObject[])[0]!;
      for (const field of section.fields) render(field, item[field.key]);
    }
    expect(rendered).toBeGreaterThan(50);
  });

  it('campos vazios/ausentes e valores de tipo inesperado (ficheiros à mão) também renderizam', () => {
    const ctx = context(campaign, 'campaign', system);
    const weird: unknown[] = [undefined, null, 5, 'texto', true, [], {}, [1, 'a', null, { x: 1 }], { a: { b: 1 } }];
    for (const section of CAMPAIGN_SECTIONS) {
      for (const field of section.fields) {
        for (const value of weird) {
          expect(() =>
            renderToString(
              <EditorContext.Provider value={ctx}>
                <FieldEditor field={field} value={value} onChange={() => undefined} />
              </EditorContext.Provider>,
            ),
          ).not.toThrow();
        }
      }
    }
  });

  const characterField = (key: string) => CAMPAIGN_SECTIONS[0]!.fields.find((f) => f.key === key)!;
  const renderField = (field: ReturnType<typeof characterField>, value: unknown, withSystem: SystemFile | null = system) =>
    renderToString(
      <EditorContext.Provider value={context(campaign, 'campaign', withSystem)}>
        <FieldEditor field={field} value={value} onChange={() => undefined} />
      </EditorContext.Provider>,
    );
  const attributesValue = (campaign.characters as JsonObject[])[0]!.attributes;

  it('o seletor mostra só as entradas da categoria certa para o campo (atributos → só atributos)', () => {
    const html = renderField(characterField('attributes'), attributesValue);
    expect(html).toContain('Força');
    expect(html).not.toContain('Espada Longa'); // itens não aparecem num campo de atributo
    expect(html).not.toContain('Programas'); // nem categorias personalizadas sem a função "attributes"
    expect(html).toContain('Mostrar todas as categorias'); // mas dá para ver tudo
    const inventory = renderField(characterField('inventory'), (campaign.characters as JsonObject[])[0]!.inventory);
    expect(inventory).toContain('Espada Longa');
    expect(inventory).not.toContain('Força');
  });

  it('uma referência para uma entrada que já não existe é assinalada em vez de desaparecer', () => {
    const html = renderField(characterField('attributes'), attributesValue);
    expect(html).toContain('removida');
    expect(html).toContain('já não existe no sistema');
  });

  it('a função da categoria decide: uma categoria com outro nome mas função "attributes" aparece no seletor de atributos', () => {
    const custom: SystemFile = {
      ...system,
      collections: { ...system.collections, atributos_cyber: { label: 'Estatísticas', role: 'attributes', entries: [{ id: 'reflexos', name: 'Reflexos' }] } },
    };
    const html = renderField(characterField('attributes'), [{ ref: 'reflexos', value: 3 }], custom);
    expect(html).toContain('Reflexos');
    expect(html).toContain('Força');
  });

  it('se o sistema não tem categoria com a função certa, mostra tudo e explica porquê', () => {
    const bare = createSystem({ name: 'Sem categorias' });
    const noAttributes: SystemFile = { ...bare, collections: { itens: { label: 'Coisas', entries: [{ id: 'faca', name: 'Faca' }] } } };
    const html = renderField(characterField('attributes'), [{ ref: 'faca', value: 1 }], noAttributes);
    expect(html).toContain('Faca');
    expect(html).toContain('define-a em');
  });

  it('as linhas das listas mostram só o essencial; "Mais campos" só abre sozinho se tiver dados', () => {
    const closed = renderField(characterField('attributes'), [{ ref: 'forca', value: 14 }]);
    expect(closed).toContain('Mais campos');
    expect(closed).not.toMatch(/<details class="more" open/);
    const open = renderField(characterField('attributes'), [{ ref: 'forca', value: 14, note: 'bónus racial' }]);
    expect(open).toMatch(/<details class="more" open/);
    // o essencial de um atributo: escolher o atributo e o valor — nada de "Nota" ou "nome livre" à vista
    const primary = closed.slice(0, closed.indexOf('<details'));
    expect(primary).toContain('Atributo');
    expect(primary).toContain('Valor');
    expect(primary).not.toContain('Nota');
    expect(primary).not.toContain('nome livre');
  });

  it('sem sistema carregado, as referências continuam editáveis como texto e o valor existente não se perde', () => {
    const ctx = context(campaign, 'campaign', null);
    const inventory = CAMPAIGN_SECTIONS[0]!.fields.find((f) => f.key === 'inventory')!;
    const html = renderToString(
      <EditorContext.Provider value={ctx}>
        <FieldEditor field={inventory} value={(campaign.characters as JsonObject[])[0]!.inventory} onChange={() => undefined} />
      </EditorContext.Provider>,
    );
    expect(html).toContain('espada-longa');
    expect(html).toContain('Associa um sistema');
  });

  it('as secções do sistema (incluindo categorias personalizadas) renderizam', () => {
    const ctx = context(system as unknown as JsonObject, 'system', null);
    for (const nav of systemNav(system)) {
      if (nav.type === 'form') {
        const target = nav.path.length ? getAt(system, nav.path) : system;
        for (const field of nav.fields) {
          renderToString(
            <EditorContext.Provider value={ctx}>
              <FieldEditor field={field} value={(target as JsonObject | undefined)?.[field.key]} onChange={() => undefined} />
            </EditorContext.Provider>,
          );
        }
      }
    }
    expect(systemNav(system).some((n) => n.id === 'coll:hackers')).toBe(true);
  });
});

describe('renderização — ecrãs completos', () => {
  it('o editor de campanha renderiza todos os separadores, com contagens, estado e painel de problemas', () => {
    for (const nav of campaignNav()) {
      open(campaign, 'campaign', { navId: nav.id });
      const html = renderToString(<EditorScreen />);
      if (nav.id !== 'live') expect(html, nav.id).toContain(nav.label); // a mesa não é uma página: ocupa o ecrã
      expect(html).toContain('Noite na Torre');
    }
    open(campaign, 'campaign');
    const html = renderToString(<EditorScreen />);
    expect(html).toContain('Guardado');
    expect(html).toContain('kind-campaign');
    expect(html).toContain('Segredos'); // menus do topo: «para todos» e «só o mestre» separados
    expect(html).toContain('Mundo');
    // o painel de problemas (nas páginas) resume os avisos da referência órfã e o sistema alterado (rev. 2 → 3)
    open(campaign, 'campaign', { navId: 'characters' });
    const page = renderToString(<EditorScreen />);
    expect(page).toContain('Personagens dos jogadores');
    expect(page).toMatch(/\d+ aviso/);
  });

  it('o editor de sistema renderiza todos os separadores, incluindo categorias e regras', () => {
    const doc = system as unknown as JsonObject;
    for (const nav of systemNav(system)) {
      open(doc, 'system', { navId: nav.id });
      expect(renderToString(<EditorScreen />), nav.id).toContain(nav.label);
    }
    open(doc, 'system', { navId: 'categories' });
    const html = renderToString(<EditorScreen />);
    expect(html).toContain('Programas');
    expect(html).toContain('hackers');
    expect(html).toContain('kind-system');
  });

  it('mostra «Alterações por guardar» quando o documento difere do disco', () => {
    open(campaign, 'campaign');
    setStore({ current: { ...useApp.getState().current!, savedText: '{}\n' } });
    expect(isDirty(useApp.getState().current)).toBe(true);
    expect(renderToString(<EditorScreen />)).toContain('Alterações por guardar');
  });

  it('modo de dados brutos mostra o JSON exato; ficheiro partido abre só com os dados brutos', () => {
    open(campaign, 'campaign', { mode: 'raw' });
    const html = renderToString(<EditorScreen />);
    expect(html).toContain('Dados brutos');
    expect(html).toContain('campoDesconhecido'); // campo que a app não conhece, preservado

    setStore({
      current: { kind: 'campaign', filename: 'p.campaign.json', etag: 'e', doc: null, savedText: '{ "kind": ', parseError: { ok: false, message: 'JSON inválido: x', line: 1, column: 11 }, readOnly: false },
      mode: 'raw',
    });
    const broken = renderToString(<RawEditor />);
    expect(broken).toContain('JSON inválido');
    expect(broken).toContain('Ir para o erro');
    expect(renderToString(<EditorScreen />)).toContain('Dados brutos');
  });

  it('ficheiro de formato novo mostra o aviso de só leitura', () => {
    open(campaign, 'campaign');
    setStore({ current: { ...useApp.getState().current!, readOnly: true } });
    expect(renderToString(<EditorScreen />)).toContain('formato mais recente');
  });

  it('o ecrã inicial lista sistemas e campanhas, sinaliza problemas e referências em falta', () => {
    setStore({
      workspace: {
        root: '/home/rita/RPG-Gestor',
        systems: [
          { filename: 'a.system.json', kind: 'system', size: 1, modifiedAt: '2026-10-01T10:00:00Z', status: 'ok', docId: 'camp_1', name: 'Cinzas de Ébano', rulesVersion: '5.1', revision: 4, errorCount: 0, warningCount: 0 },
          { filename: 'partido.system.json', kind: 'system', size: 1, modifiedAt: '2026-10-01T10:00:00Z', status: 'invalid-json', message: 'JSON inválido (linha 3)', errorCount: 0, warningCount: 0 },
        ],
        campaigns: [
          { filename: 's.campaign.json', kind: 'campaign', size: 1, modifiedAt: '2026-10-02T10:00:00Z', status: 'has-errors', docId: 's1', name: 'Noite 1', systemId: 'camp_inexistente', systemName: 'Outra', errorCount: 2, warningCount: 1 },
        ],
      },
    });
    const html = renderToString(<Home />);
    expect(html).toContain('/home/rita/RPG-Gestor');
    expect(html).toContain('Cinzas de Ébano');
    expect(html).toMatch(/[Vv]ersão|Biblioteca de regras/);
    expect(html).toContain('JSON inválido');
    expect(html).toContain('não encontrado');
    expect(html.replace(/<!-- -->/g, '')).toContain('2 erros'); // o SSR separa nós de texto com comentários
    expect(html).toContain('Importar');
  });

  it('o ecrã inicial vazio explica o que é cada tipo de ficheiro', () => {
    setStore({ workspace: { root: '/x', systems: [], campaigns: [] } });
    const html = renderToString(<Home />);
    expect(html).toContain('REGRAS E REFERÊNCIAS');
    expect(html).toContain('personagens, locais, missões');
  });

  it('os diálogos renderizam', () => {
    setStore({ workspace: { root: '/x', systems: [{ filename: 'a.system.json', kind: 'system', size: 1, modifiedAt: '', status: 'ok', docId: 'c1', name: 'Camp', errorCount: 0, warningCount: 0 }], campaigns: [] } });
    expect(renderToString(<NewFileDialog kind="campaign" onClose={() => undefined} />)).toContain('Camp');
    const systemDialog = renderToString(<NewFileDialog kind="system" onClose={() => undefined} />);
    expect(systemDialog).toContain('Novo sistema');
    expect(systemDialog).not.toContain('Sistema de referência'); // o seletor só existe ao criar campanhas
    open(campaign, 'campaign');
    expect(renderToString(<SaveAsDialog onClose={() => undefined} />)).toContain('Noite na Torre (cópia)');
    expect(renderToString(<BackupsDialog onClose={() => undefined} />)).toContain('Cópias de segurança');
  });
});

describe('eliminar no ecrã inicial', () => {
  const file = (over: Partial<import('../core/format/summary').FileSummary>): import('../core/format/summary').FileSummary => ({
    filename: 'x.system.json', kind: 'system', size: 1, modifiedAt: '2026-10-01T10:00:00Z', status: 'ok', errorCount: 0, warningCount: 0, ...over,
  });

  it('cada linha tem o seu botão Eliminar, com o nome acessível do ficheiro', () => {
    setStore({ workspace: { root: '/x', systems: [file({ name: 'D&D 5e', docId: 's1' })], campaigns: [file({ filename: 'c.campaign.json', kind: 'campaign', name: 'Cinzas', docId: 'c1' })] } });
    const html = renderToString(<Home />);
    expect(html).toContain('aria-label="Eliminar D&amp;D 5e"');
    expect(html).toContain('aria-label="Eliminar Cinzas"');
  });

  it('a confirmação de um sistema diz quantas campanhas o usam e que nada é apagado nelas', () => {
    const system = file({ name: 'D&D 5e', docId: 's1' });
    const campaigns = [file({ kind: 'campaign', name: 'Cinzas', systemId: 's1', docId: 'c1' }), file({ kind: 'campaign', name: 'Outra', systemId: 'nao-e-este', docId: 'c2' })];
    const text = deleteQuestion(system, campaigns);
    expect(text).toContain('1 campanha usa este sistema (Cinzas)');
    expect(text).not.toContain('Outra');
    expect(text).toContain('nada é apagado');
    expect(text).toContain('.trash');
    expect(deleteQuestion(system, [])).not.toContain('usa este sistema');
  });

  it('a confirmação de uma campanha avisa que a mesa ao vivo vai junto', () => {
    expect(deleteQuestion(file({ kind: 'campaign', name: 'Cinzas' }), [])).toContain('mesa ao vivo');
  });
});

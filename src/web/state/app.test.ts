import { promises as fs } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addItem, changeItemField } from '../../core/doc/ops';
import { CAMPAIGN_SECTIONS, collectionSection } from '../../core/sections/registry';
import type { JsonObject } from '../../core/lib/path';
import { hasErrors } from '../../core/validation/issues';
import { linkStatus } from '../../core/validation/references';
import { validateDocument } from '../../core/validation/validate';
import { createApiHandler } from '../../server/api';
import { FileStore } from '../../server/fileStore';
import { isDirty, useApp } from './app';

const realFetch = globalThis.fetch;
let root: string;
let store: FileStore;
let server: http.Server;
let confirmAnswer = true;
const confirm = vi.fn(() => confirmAnswer);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'rpg-gestor-ui-'));
  store = new FileStore(root);
  await store.init();
  const handle = createApiHandler(store);
  server = http.createServer((req, res) => void handle(req, res).then((h) => h || res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => realFetch(new URL(input, base), init));
  confirmAnswer = true;
  confirm.mockClear();
  vi.stubGlobal('window', { confirm });
  useApp.setState(useApp.getInitialState(), true);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  server.closeAllConnections(); // pedidos "fire-and-forget" (refresh) deixariam o close à espera do keep-alive
  await new Promise((r) => server.close(r));
  await fs.rm(root, { recursive: true, force: true });
});

const state = () => useApp.getState();
const doc = () => state().current!.doc as JsonObject;
const onDisk = async (kind: 'system' | 'campaign', filename: string) => JSON.parse(await fs.readFile(path.join(store.dirOf(kind), filename), 'utf8'));
const lastToast = () => state().toasts[state().toasts.length - 1];

async function newSystem(name = 'Cinzas') {
  await state().createFile('system', { name });
  return state().current!.filename;
}

describe('estado do cliente — criar, editar, guardar', () => {
  it('criar abre o ficheiro, limpo e sem alterações por guardar', async () => {
    const filename = await newSystem('Cinzas de Ébano');
    expect(filename).toBe('cinzas-de-ebano.system.json');
    expect(isDirty(state().current)).toBe(false);
    expect(state().mode).toBe('form');
    expect(state().workspace?.systems.map((c) => c.filename)).toContain(filename);
  });

  it('editar marca como alterado; guardar escreve no ficheiro original e limpa o indicador', async () => {
    const filename = await newSystem();
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), description: 'Um mundo em cinzas' } }));
    expect(isDirty(state().current)).toBe(true);
    expect(await onDisk('system', filename).then((d) => d.meta.description)).toBeUndefined(); // ainda não escreveu

    expect(await state().save()).toBe(true);
    expect(isDirty(state().current)).toBe(false);
    const saved = await onDisk('system', filename);
    expect(saved.meta.description).toBe('Um mundo em cinzas');
    expect(saved.revision).toBe(1);
    expect(lastToast()).toMatchObject({ tone: 'success' });
  });

  it('não guarda com erros de validação: o ficheiro fica intacto e a lista de problemas abre', async () => {
    const filename = await newSystem();
    const before = await fs.readFile(path.join(store.dirOf('system'), filename), 'utf8');
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), name: '' } }));
    expect(await state().save()).toBe(false);
    expect(await fs.readFile(path.join(store.dirOf('system'), filename), 'utf8')).toBe(before);
    expect(state().issuesOpen).toBe(true);
    expect(lastToast()).toMatchObject({ tone: 'error' });
  });

  it('conflito: se recusares substituir, o ficheiro externo fica; se aceitares, a versão externa vai para as cópias', async () => {
    const filename = await newSystem();
    const full = path.join(store.dirOf('system'), filename);
    const external = JSON.stringify({ ...(await onDisk('system', filename)), editadoPor: 'humano' }, null, 4);
    await fs.writeFile(full, external);

    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), description: 'minha' } }));
    confirmAnswer = false;
    expect(await state().save()).toBe(false);
    expect(await fs.readFile(full, 'utf8')).toBe(external);
    expect(isDirty(state().current)).toBe(true); // as minhas alterações continuam por guardar

    confirmAnswer = true;
    expect(await state().save()).toBe(true);
    expect((await onDisk('system', filename)).meta.description).toBe('minha');
    const backups = await store.listBackups('system', filename);
    expect(await store.readBackup('system', filename, backups[0]!.id)).toBe(external);
  });

  it('abrir outro ficheiro com alterações por guardar pede confirmação e respeita a recusa', async () => {
    await newSystem('A');
    const second = (await (async () => { await state().closeFile(); await state().createFile('system', { name: 'B' }); return state().current!.filename; })());
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), notes: 'x' } }));
    confirmAnswer = false;
    await state().openFile('system', 'a.system.json');
    expect(state().current!.filename).toBe(second);
    expect(confirm).toHaveBeenCalled();
    confirmAnswer = true;
    await state().openFile('system', 'a.system.json');
    expect(state().current!.filename).toBe('a.system.json');
  });
});

describe('estado do cliente — Guardar como, exportar, importar, cópias, JSON bruto', () => {
  it('«Guardar como» cria um ficheiro novo com nova identidade e deixa o original igual', async () => {
    const filename = await newSystem('Original');
    const original = await fs.readFile(path.join(store.dirOf('system'), filename), 'utf8');
    const originalId = doc().id;
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), notes: 'só na cópia' } }));

    expect(await state().saveAs('Variante')).toBe(true);
    expect(state().current!.filename).toBe('variante.system.json');
    expect(doc().id).not.toBe(originalId);
    expect(doc().derivedFrom).toMatchObject({ id: originalId });
    expect(isDirty(state().current)).toBe(false);
    expect(await fs.readFile(path.join(store.dirOf('system'), filename), 'utf8')).toBe(original);
    expect((await onDisk('system', 'variante.system.json')).meta.notes).toBe('só na cópia');
  });

  it('exportar descarrega o documento atual (mesmo sem guardar) e recusa documentos com erros', async () => {
    await newSystem('Exp');
    const blobs: Blob[] = [];
    const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', { createElement: () => anchor, body: { append: vi.fn() } });
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (blobs.push(b as Blob), 'blob:teste'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), notes: 'não guardado' } }));
    state().exportCurrent();
    expect(anchor.download).toBe('exp.system.json');
    expect(JSON.parse(await blobs[0]!.text()).meta.notes).toBe('não guardado');

    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), name: '' } }));
    state().exportCurrent();
    expect(blobs).toHaveLength(1);
    expect(lastToast()).toMatchObject({ tone: 'error' });
  });

  it('importar ficheiros: abre o único importado; erros em ficheiros maus não impedem os bons', async () => {
    const good = JSON.stringify({ kind: 'rpg-campaign', formatVersion: 2, id: 'camp_x', revision: 0, meta: { name: 'Importada' }, extra: { keep: true } });
    await state().importFiles([new File(['{ partido'], 'mau.json'), new File([good], 'bom.json')]);
    expect(state().current?.filename).toBe('importada.campaign.json');
    expect(doc().extra).toEqual({ keep: true });
    expect(state().toasts.some((t) => t.tone === 'error' && t.text.includes('mau.json'))).toBe(true);
  });

  it('cópias de segurança: carregar uma cópia entra como alteração por guardar', async () => {
    const filename = await newSystem();
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), notes: 'v2' } }));
    await state().save();
    state().updateDoc((d) => ({ ...d, meta: { ...(d.meta as JsonObject), notes: 'v3' } }));
    await state().save();
    const { backups } = await (await import('../api/client')).api.backups('system', filename);
    expect(backups.length).toBe(2);
    await state().loadBackup(backups[0]!.id); // a mais recente: a versão v2
    expect((doc().meta as JsonObject).notes).toBe('v2');
    expect(isDirty(state().current)).toBe(true);
    expect((await onDisk('system', filename)).meta.notes).toBe('v3'); // disco intacto até guardar
  });

  it('ficheiro com JSON inválido abre nos dados brutos; corrigir e aplicar permite guardar', async () => {
    await fs.writeFile(path.join(store.dirOf('campaign'), 'partido.campaign.json'), '{ "kind": "rpg-campaign",\n "id": }');
    await state().openFile('campaign', 'partido.campaign.json');
    expect(state().current!.doc).toBeNull();
    expect(state().current!.parseError?.line).toBe(2);
    expect(state().mode).toBe('raw');
    expect(state().setMode('form')).toBe(false); // sem documento não há formulários

    const bad = state().applyRaw('{ ainda partido');
    expect(bad.ok).toBe(false);
    const fixed = JSON.stringify({ kind: 'rpg-campaign', formatVersion: 2, id: 's1', revision: 0, meta: { name: 'Reparada' } });
    expect(state().applyRaw(fixed).ok).toBe(true);
    expect(isDirty(state().current)).toBe(true);
    expect(await state().save()).toBe(true);
    expect((await onDisk('campaign', 'partido.campaign.json')).meta.name).toBe('Reparada');
  });

  it('formato mais recente abre em modo de leitura e nunca grava', async () => {
    await fs.writeFile(path.join(store.dirOf('system'), 'futuro.system.json'), JSON.stringify({ kind: 'rpg-system', formatVersion: 9, id: 'c', revision: 0, meta: { name: 'F' } }));
    await state().openFile('system', 'futuro.system.json');
    expect(state().current!.readOnly).toBe(true);
    state().updateDoc((d) => ({ ...d, meta: { name: 'alterado' } }));
    expect((doc().meta as JsonObject).name).toBe('F'); // edições ignoradas
    expect(await state().save()).toBe(false);
  });
});

describe('estado do cliente — relação campanha ↔ sistema', () => {
  const systemWithSword = async () => {
    const filename = await newSystem('Camp');
    const items = collectionSection('items', 'Itens');
    let next = addItem(doc(), items).doc;
    next = changeItemField(next, items, 0, items.fields[0]!, 'Espada Longa');
    state().updateDoc(() => next);
    await state().save();
    return filename;
  };

  it('a campanha criada com sistema carrega-a, as listas usam os ids estáveis, e não há avisos', async () => {
    const systemFile = await systemWithSword();
    const systemId = doc().id;
    state().closeFile();
    await state().refresh();
    await state().createFile('campaign', { name: 'Noite 1', systemFilename: systemFile });
    await vi.waitFor(() => expect(state().system).not.toBeNull());
    expect((doc().systemRef as JsonObject).id).toBe(systemId);

    const characters = CAMPAIGN_SECTIONS[0]!;
    let next = addItem(doc(), characters).doc;
    next = changeItemField(next, characters, 0, characters.fields[0]!, 'Aria');
    next = { ...next, characters: [{ ...(next.characters as JsonObject[])[0]!, inventory: [{ id: 'inv_1', itemRef: 'espada-longa', quantity: 1 }] }] };
    state().updateDoc(() => next);
    expect(validateDocument(doc(), { system: state().system })).toEqual([]);
    expect(await state().save()).toBe(true);
  });

  it('remover uma entrada do sistema: a campanha mostra aviso, mantém os dados e a ligação fica «alterada»', async () => {
    const systemFile = await systemWithSword();
    state().closeFile();
    await state().createFile('campaign', { name: 'Noite 1', systemFilename: systemFile });
    await vi.waitFor(() => expect(state().system).not.toBeNull());
    state().updateDoc((d) => ({ ...d, sharedInventory: [{ id: 'inv_1', itemRef: 'espada-longa', quantity: 2 }] }));
    await state().save();
    const campaignFile = state().current!.filename;

    // O mestre apaga a espada no sistema e guarda (revisão sobe).
    await state().openFile('system', systemFile);
    const items = collectionSection('items', 'Itens');
    const { removeItem } = await import('../../core/doc/ops');
    state().updateDoc((d) => removeItem(d, items, 0));
    await state().save();

    await state().openFile('campaign', campaignFile);
    await vi.waitFor(() => expect(state().system).not.toBeNull());
    const issues = validateDocument(doc(), { system: state().system });
    expect(issues.map((i) => [i.severity, i.code])).toEqual(expect.arrayContaining([['warning', 'orphan-ref'], ['info', 'system-changed']]));
    expect(hasErrors(issues)).toBe(false); // continua a poder guardar
    expect(doc().sharedInventory).toEqual([{ id: 'inv_1', itemRef: 'espada-longa', quantity: 2 }]); // nada foi apagado
    expect(linkStatus(doc(), state().system)).toMatchObject({ state: 'changed' });
  });

  it('sistema que desapareceu da pasta: estado «em falta», campanha intacta', async () => {
    const systemFile = await systemWithSword();
    state().closeFile();
    await state().createFile('campaign', { name: 'S', systemFilename: systemFile });
    await state().save();
    const campaignFile = state().current!.filename;
    await fs.rm(path.join(store.dirOf('system'), systemFile));
    state().closeFile();
    await state().openFile('campaign', campaignFile);
    expect(state().system).toBeNull();
    expect(linkStatus(doc(), state().system)).toMatchObject({ state: 'missing' });
  });
});

describe('estado do cliente — eliminar', () => {
  it('eliminar tira o ficheiro da lista, avisa onde ficou e atualiza o espaço de trabalho', async () => {
    const filename = await newSystem('Descartável');
    state().closeFile();
    await state().refresh();
    expect(state().workspace?.systems.map((s) => s.filename)).toContain(filename);
    expect(await state().deleteFile('system', filename)).toBe(true);
    expect(state().workspace?.systems).toEqual([]);
    expect(lastToast()).toMatchObject({ tone: 'success' });
    expect(lastToast()!.text).toContain('.trash');
    expect(await fs.readdir(path.join(root, '.trash', 'system'))).toHaveLength(1);
  });

  it('eliminar algo que já não existe dá um erro claro, sem rebentar', async () => {
    expect(await state().deleteFile('system', 'nada.system.json')).toBe(false);
    expect(lastToast()).toMatchObject({ tone: 'error' });
  });
});

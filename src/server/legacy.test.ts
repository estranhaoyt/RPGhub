import { promises as fs } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openFromText } from '../core/doc/open';
import { hasErrors } from '../core/validation/issues';
import { validateDocument } from '../core/validation/validate';
import { createApiHandler } from './api';
import { FileStore } from './fileStore';
import { LAYOUT_FILE, migrateLegacyLayout } from './legacy';

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'rpg-gestor-legacy-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

// Ficheiros exatamente como a versão anterior os gravava (formato 1): "campaign" = regras, "session" = estado de jogo.
const OLD_CAMPAIGN = {
  kind: 'rpg-campaign',
  formatVersion: 1,
  id: 'camp_antiga',
  revision: 5,
  meta: { name: 'Cinzas de Ébano', setting: 'Mundo em cinzas' },
  system: { name: 'Sistema X', rulesVersion: '1.2', config: { critico: 'dobro' } },
  collections: { items: { label: 'Itens', entries: [{ id: 'espada', name: 'Espada' }] } },
  campoMeu: { guardado: true },
};
const OLD_SESSION = {
  kind: 'rpg-session',
  formatVersion: 1,
  id: 'sess_antiga',
  revision: 2,
  campaignRef: { id: 'camp_antiga', name: 'Cinzas de Ébano', file: 'cinzas-de-ebano.campaign.json', revisionSeen: 5 },
  meta: { name: 'Noite 1' },
  characters: [{ id: 'pc_1', name: 'Aria', inventory: [{ id: 'inv_1', itemRef: 'espada' }] }],
};
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

async function writeLegacyWorkspace() {
  await fs.mkdir(path.join(root, 'campaigns'), { recursive: true });
  await fs.mkdir(path.join(root, 'sessions'), { recursive: true });
  await fs.writeFile(path.join(root, 'campaigns', 'cinzas-de-ebano.campaign.json'), json(OLD_CAMPAIGN));
  await fs.writeFile(path.join(root, 'sessions', 'noite-1.session.json'), json(OLD_SESSION));
  await fs.mkdir(path.join(root, '.backups', 'campaign', 'cinzas-de-ebano.campaign.json'), { recursive: true });
  await fs.writeFile(path.join(root, '.backups', 'campaign', 'cinzas-de-ebano.campaign.json', '20260101-000000-000.json'), 'copia-regras');
  await fs.mkdir(path.join(root, '.backups', 'session', 'noite-1.session.json'), { recursive: true });
  await fs.writeFile(path.join(root, '.backups', 'session', 'noite-1.session.json', '20260101-000000-000.json'), 'copia-jogo');
}
const read = (...parts: string[]) => fs.readFile(path.join(root, ...parts), 'utf8');
const has = (...parts: string[]) => fs.access(path.join(root, ...parts)).then(() => true, () => false);

describe('migração da organização das pastas', () => {
  it('uma pasta nova só ganha a marca da organização, sem mexer em nada', async () => {
    expect(await migrateLegacyLayout(root)).toEqual({ migrated: false, moved: [] });
    expect(await has(LAYOUT_FILE)).toBe(true);
    expect(await fs.readdir(root)).toEqual([LAYOUT_FILE]);
  });

  it('troca regras → systems/ e estado de jogo → campaigns/, renomeia ficheiros e cópias, sem alterar conteúdos', async () => {
    await writeLegacyWorkspace();
    const result = await migrateLegacyLayout(root);
    expect(result.migrated).toBe(true);
    expect(await read('systems', 'cinzas-de-ebano.system.json')).toBe(json(OLD_CAMPAIGN));
    expect(await read('campaigns', 'noite-1.campaign.json')).toBe(json(OLD_SESSION));
    expect(await read('.backups', 'system', 'cinzas-de-ebano.system.json', '20260101-000000-000.json')).toBe('copia-regras');
    expect(await read('.backups', 'campaign', 'noite-1.campaign.json', '20260101-000000-000.json')).toBe('copia-jogo');
    expect(await has('sessions')).toBe(false);
    expect(await has('campaigns', 'cinzas-de-ebano.campaign.json')).toBe(false); // nada ficou com o nome antigo nem foi misturado
  });

  it('é idempotente: voltar a correr não faz nada', async () => {
    await writeLegacyWorkspace();
    await migrateLegacyLayout(root);
    expect(await migrateLegacyLayout(root)).toEqual({ migrated: false, moved: [] });
    expect(await read('campaigns', 'noite-1.campaign.json')).toBe(json(OLD_SESSION));
  });

  it('retoma uma migração interrompida a meio (sem marca): termina sem perder nem misturar ficheiros', async () => {
    await writeLegacyWorkspace();
    await fs.rename(path.join(root, 'campaigns'), path.join(root, 'systems')); // só o passo 1 chegou a correr
    await migrateLegacyLayout(root);
    expect(await read('systems', 'cinzas-de-ebano.system.json')).toBe(json(OLD_CAMPAIGN));
    expect(await read('campaigns', 'noite-1.campaign.json')).toBe(json(OLD_SESSION));
  });

  it('estado ambíguo (as três pastas): recusa e deixa tudo como estava', async () => {
    await writeLegacyWorkspace();
    await fs.mkdir(path.join(root, 'systems'));
    await expect(migrateLegacyLayout(root)).rejects.toThrow(/ao mesmo tempo/);
    expect(await has(LAYOUT_FILE)).toBe(false);
    expect(await read('campaigns', 'cinzas-de-ebano.campaign.json')).toBe(json(OLD_CAMPAIGN));
    expect(await read('sessions', 'noite-1.session.json')).toBe(json(OLD_SESSION));
  });

  it('nunca sobrepõe: se o nome novo já existir, o ficheiro migrado fica com -2', async () => {
    await fs.mkdir(path.join(root, 'campaigns'), { recursive: true });
    await fs.mkdir(path.join(root, 'systems'), { recursive: true }); // já existe um "x.system.json" na pasta nova
    await fs.rm(path.join(root, 'systems'), { recursive: true });
    await fs.writeFile(path.join(root, 'campaigns', 'x.campaign.json'), 'regras');
    await fs.mkdir(path.join(root, 'sessions'));
    await migrateLegacyLayout(root);
    expect(await read('systems', 'x.system.json')).toBe('regras');
  });
});

describe('ficheiros do formato antigo, de ponta a ponta', () => {
  let server: http.Server;
  let port: number;
  let store: FileStore;
  beforeEach(async () => {
    await writeLegacyWorkspace();
    store = new FileStore(root);
    await store.init(); // migra a organização
    const handle = createApiHandler(store);
    server = http.createServer((req, res) => void handle(req, res).then((h) => h || res.writeHead(404).end()));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const call = async (method: string, urlPath: string, body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}${urlPath}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    return { status: response.status, json: (await response.json()) as any };
  };

  it('a lista mostra o antigo "campaign" como sistema e o antigo "session" como campanha, com a ligação preservada', async () => {
    const { json: listing } = await call('GET', '/api/workspace');
    expect(listing.systems[0]).toMatchObject({ filename: 'cinzas-de-ebano.system.json', kind: 'system', name: 'Cinzas de Ébano', docId: 'camp_antiga', status: expect.stringMatching(/^(ok|has-errors)$/) });
    expect(listing.campaigns[0]).toMatchObject({ filename: 'noite-1.campaign.json', kind: 'campaign', name: 'Noite 1', systemId: 'camp_antiga', systemName: 'Cinzas de Ébano' });
  });

  it('abrir migra em memória (formato 1 → 2), sem perder campos; guardar grava o formato novo e deixa o original numa cópia', async () => {
    const original = await read('systems', 'cinzas-de-ebano.system.json');
    const file = await call('GET', '/api/files/system/cinzas-de-ebano.system.json');
    const opened = openFromText('system', file.json.text);
    expect(opened.migratedFrom).toBe(1);
    expect(opened.doc).toMatchObject({
      kind: 'rpg-system',
      formatVersion: 2,
      id: 'camp_antiga',
      ruleset: { name: 'Sistema X', rulesVersion: '1.2', config: { critico: 'dobro' } },
      campoMeu: { guardado: true },
    });
    expect(opened.doc).not.toHaveProperty('system');
    expect(hasErrors(validateDocument(opened.doc, { expectedKind: 'system' }))).toBe(false);

    const saved = await call('PUT', '/api/files/system/cinzas-de-ebano.system.json', { doc: opened.doc, baseEtag: file.json.etag });
    expect(saved.status).toBe(200);
    expect(JSON.parse(await read('systems', 'cinzas-de-ebano.system.json'))).toMatchObject({ kind: 'rpg-system', formatVersion: 2 });
    const { json: backups } = await call('GET', '/api/files/system/cinzas-de-ebano.system.json/backups');
    const latest = await call('GET', `/api/files/system/cinzas-de-ebano.system.json/backups/${backups.backups[0].id}`);
    expect(latest.json.text).toBe(original); // o formato antigo fica intacto numa cópia
  });

  it('a campanha antiga mantém todas as referências ao sistema e o nome do ficheiro do sistema na pista é atualizado', async () => {
    const file = await call('GET', '/api/files/campaign/noite-1.campaign.json');
    const opened = openFromText('campaign', file.json.text);
    expect(opened.migratedFrom).toBe(1);
    expect(opened.doc).toMatchObject({
      kind: 'rpg-campaign',
      systemRef: { id: 'camp_antiga', file: 'cinzas-de-ebano.system.json', revisionSeen: 5 },
      characters: [{ id: 'pc_1', inventory: [{ itemRef: 'espada' }] }],
    });
    expect(opened.doc).not.toHaveProperty('campaignRef');
    expect(hasErrors(validateDocument(opened.doc, { expectedKind: 'campaign' }))).toBe(false);
  });

  it('a análise de impacto continua a encontrar quem usa uma entrada do sistema antigo', async () => {
    const { json: impact } = await call('GET', '/api/references?systemId=camp_antiga&entryId=espada');
    expect(impact.campaigns).toEqual([]); // o ficheiro ainda está em formato 1 (campaignRef): só conta depois de migrado e guardado
    const file = await call('GET', '/api/files/campaign/noite-1.campaign.json');
    const migrated = openFromText('campaign', file.json.text).doc;
    await call('PUT', '/api/files/campaign/noite-1.campaign.json', { doc: migrated, baseEtag: file.json.etag });
    const after = await call('GET', '/api/references?systemId=camp_antiga&entryId=espada');
    expect(after.json.campaigns).toEqual([{ filename: 'noite-1.campaign.json', campaignName: 'Noite 1', count: 1, places: ['Personagens dos jogadores › Aria'] }]);
  });
});

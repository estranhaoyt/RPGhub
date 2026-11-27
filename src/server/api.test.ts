import { promises as fs } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSystem, createCampaign, linkSystem } from '../core/doc/factories';
import { serialize } from '../core/format/serialize';
import type { JsonObject } from '../core/lib/path';
import { createApiHandler } from './api';
import { FileStore } from './fileStore';

let root: string;
let store: FileStore;
let server: http.Server;
let port: number;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'rpg-gestor-api-'));
  store = new FileStore(root);
  await store.init();
  const handle = createApiHandler(store);
  server = http.createServer((req, res) => {
    handle(req, res).then((handled) => {
      if (!handled) res.writeHead(404).end('fora da API');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(root, { recursive: true, force: true });
});

interface Reply {
  status: number;
  json: any;
}
function call(method: string, urlPath: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, method, path: urlPath, headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}), ...headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown = text;
          try {
            json = JSON.parse(text);
          } catch {
            /* corpo não JSON */
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const createSystemFile = async (name = 'Cinzas') => {
  const doc = createSystem({ name });
  const reply = await call('POST', '/api/files/system', { doc });
  return { doc, ...reply.json } as { doc: ReturnType<typeof createSystem>; filename: string; etag: string };
};

describe('API — criar, listar, abrir, guardar', () => {
  it('cria um sistema, lista-a e devolve o texto exato do ficheiro', async () => {
    const created = await call('POST', '/api/files/system', { doc: createSystem({ name: 'Cinzas de Ébano' }) });
    expect(created.status).toBe(201);
    expect(created.json.filename).toBe('cinzas-de-ebano.system.json');

    const list = await call('GET', '/api/workspace');
    expect(list.json.root).toBe(path.resolve(root));
    expect(list.json.campaigns).toEqual([]);
    expect(list.json.systems[0]).toMatchObject({ filename: 'cinzas-de-ebano.system.json', name: 'Cinzas de Ébano', status: 'ok', revision: 0 });

    const file = await call('GET', '/api/files/system/cinzas-de-ebano.system.json');
    expect(JSON.parse(file.json.text).meta.name).toBe('Cinzas de Ébano');
  });

  it('nomes iguais não se sobrepõem: o segundo ficheiro fica com -2', async () => {
    await createSystemFile('Mesma');
    const second = await createSystemFile('Mesma');
    expect(second.filename).toBe('mesma-2.system.json');
  });

  it('guarda alterações com o ETag certo e rejeita ETag desatualizado', async () => {
    const { doc, filename, etag } = await createSystemFile();
    const changed = { ...doc, revision: 1, meta: { ...doc.meta, description: 'nova' } };
    const saved = await call('PUT', `/api/files/system/${filename}`, { doc: changed, baseEtag: etag });
    expect(saved.status).toBe(200);

    const stale = await call('PUT', `/api/files/system/${filename}`, { doc: changed, baseEtag: etag });
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: 'conflict' });
    expect(typeof stale.json.currentEtag).toBe('string');
  });

  it('não guarda documentos inválidos e o ficheiro em disco fica intacto', async () => {
    const { doc, filename, etag } = await createSystemFile();
    const before = (await call('GET', `/api/files/system/${filename}`)).json.text;
    const broken = { ...doc, meta: { ...doc.meta, name: '' } };
    const reply = await call('PUT', `/api/files/system/${filename}`, { doc: broken, baseEtag: etag });
    expect(reply.status).toBe(422);
    expect(reply.json.issues[0]).toMatchObject({ severity: 'error', path: ['meta', 'name'] });
    expect((await call('GET', `/api/files/system/${filename}`)).json.text).toBe(before);
  });

  it('recusa guardar uma campanha como sistema', async () => {
    const { filename, etag } = await createSystemFile();
    const reply = await call('PUT', `/api/files/system/${filename}`, { doc: createCampaign({ name: 's' }), baseEtag: etag });
    expect(reply.status).toBe(422);
    expect(reply.json.issues[0].code).toBe('wrong-kind');
  });

  it('guarda campos desconhecidos tal como vieram', async () => {
    const { doc, filename, etag } = await createSystemFile();
    const rich = { ...doc, revision: 1, algoNovo: { a: [1, 2, { b: true }] } };
    await call('PUT', `/api/files/system/${filename}`, { doc: rich, baseEtag: etag });
    const back = JSON.parse((await call('GET', `/api/files/system/${filename}`)).json.text);
    expect(back.algoNovo).toEqual({ a: [1, 2, { b: true }] });
  });

  it('cada gravação gera uma cópia de segurança com a versão anterior', async () => {
    const { doc, filename, etag } = await createSystemFile();
    const original = (await call('GET', `/api/files/system/${filename}`)).json.text;
    await call('PUT', `/api/files/system/${filename}`, { doc: { ...doc, revision: 1 }, baseEtag: etag });
    const list = await call('GET', `/api/files/system/${filename}/backups`);
    expect(list.json.backups).toHaveLength(1);
    const backup = await call('GET', `/api/files/system/${filename}/backups/${list.json.backups[0].id}`);
    expect(backup.json.text).toBe(original);
  });
});

describe('API — importar', () => {
  it('guarda o texto original sem o reformatar e deteta o tipo pelo conteúdo', async () => {
    const text = JSON.stringify({ ...createCampaign({ name: 'Noite na Torre' }), meuCampo: 1 }, null, 4); // 4 espaços, à mão
    const reply = await call('POST', '/api/import', { text, filename: 'qualquer-nome.json' });
    expect(reply.status).toBe(201);
    expect(reply.json).toMatchObject({ kind: 'campaign', filename: 'noite-na-torre.campaign.json' });
    expect((await fs.readFile(path.join(store.dirOf('campaign'), reply.json.filename), 'utf8'))).toBe(text);
  });

  it('importar duas vezes o mesmo ficheiro não sobrescreve', async () => {
    const text = serialize(createSystem({ name: 'Repetida' }));
    await call('POST', '/api/import', { text });
    const second = await call('POST', '/api/import', { text });
    expect(second.json.filename).toBe('repetida-2.system.json');
    expect((await call('GET', '/api/workspace')).json.systems).toHaveLength(2);
  });

  it('JSON inválido: erro 400 com a linha do problema, e nada é criado', async () => {
    const reply = await call('POST', '/api/import', { text: '{\n "kind": "rpg-system",\n "id": \n}' });
    expect(reply.status).toBe(400);
    expect(reply.json).toMatchObject({ error: 'invalid-json', line: 4 });
    expect((await call('GET', '/api/workspace')).json.systems).toEqual([]);
  });

  it('ficheiro que não é sistema nem campanha é recusado com mensagem clara', async () => {
    const reply = await call('POST', '/api/import', { text: '{"qualquer":"coisa"}' });
    expect(reply.status).toBe(400);
    expect(reply.json.error).toBe('unknown-kind');
  });

  it('um ficheiro com erros de validação importa-se (sem perdas) e fica sinalizado', async () => {
    const broken = { ...createSystem({ name: 'Quase' }), meta: { description: 'sem nome' } };
    const reply = await call('POST', '/api/import', { text: serialize(broken), filename: 'quase.json' });
    expect(reply.status).toBe(201);
    expect(reply.json.issues.some((i: any) => i.severity === 'error')).toBe(true);
    const listed = (await call('GET', '/api/workspace')).json.systems[0];
    expect(listed).toMatchObject({ status: 'has-errors' });
    expect(listed.errorCount).toBeGreaterThan(0);
  });
});

describe('API — ficheiros problemáticos na pasta', () => {
  it('o listing sinaliza JSON inválido, tipo errado e formato novo, sem rebentar', async () => {
    const dir = store.dirOf('system');
    await fs.writeFile(path.join(dir, 'partido.system.json'), '{ "kind": ');
    await fs.writeFile(path.join(dir, 'campanha-na-pasta-errada.json'), serialize(createCampaign({ name: 'S' })));
    await fs.writeFile(path.join(dir, 'futuro.system.json'), serialize({ ...createSystem({ name: 'F' }), formatVersion: 9 }));
    const byName = Object.fromEntries((await call('GET', '/api/workspace')).json.systems.map((c: any) => [c.filename, c]));
    expect(byName['partido.system.json'].status).toBe('invalid-json');
    expect(byName['campanha-na-pasta-errada.json'].status).toBe('wrong-kind');
    expect(byName['futuro.system.json'].status).toBe('too-new');
  });

  it('um ficheiro com JSON inválido pode ser aberto (texto bruto) para o utilizador o corrigir', async () => {
    await fs.writeFile(path.join(store.dirOf('campaign'), 'partido.campaign.json'), '{ "kind": ');
    const reply = await call('GET', '/api/files/campaign/partido.campaign.json');
    expect(reply.status).toBe(200);
    expect(reply.json.text).toBe('{ "kind": ');
  });
});

describe('API — relação campanha ↔ sistema (análise de impacto)', () => {
  it('lista as campanhas e os sítios que usam uma entrada do sistema', async () => {
    const base = createSystem({ name: 'Camp' });
    const system = { ...base, collections: { ...base.collections, items: { label: 'Itens', entries: [{ id: 'espada', name: 'Espada' }] } } };
    await call('POST', '/api/files/system', { doc: system });
    const campaign = {
      ...linkSystem(createCampaign({ name: 'Noite 1' }) as JsonObject, { id: system.id, name: 'Camp', revision: 0 }),
      characters: [{ id: 'p1', name: 'Aria', inventory: [{ id: 'i1', itemRef: 'espada', quantity: 1 }] }],
    };
    await call('POST', '/api/files/campaign', { doc: campaign });
    const unrelated = { ...createCampaign({ name: 'Outra' }), characters: [{ id: 'p', name: 'Z', inventory: [{ id: 'i', itemRef: 'espada' }] }] };
    await call('POST', '/api/files/campaign', { doc: unrelated }); // sem systemRef: não conta

    const impact = await call('GET', `/api/references?systemId=${system.id}&entryId=espada`);
    expect(impact.json.campaigns).toEqual([
      { filename: 'noite-1.campaign.json', campaignName: 'Noite 1', count: 1, places: ['Personagens dos jogadores › Aria'] },
    ]);
    expect((await call('GET', `/api/references?systemId=${system.id}&entryId=outra-coisa`)).json.campaigns).toEqual([]);
  });
});

describe('API — segurança', () => {
  it('recusa Host que não seja localhost (DNS rebinding)', async () => {
    expect((await call('GET', '/api/workspace', undefined, { Host: 'evil.example.com' })).status).toBe(403);
    expect((await call('GET', '/api/workspace', undefined, { Host: `localhost:${port}` })).status).toBe(200);
  });

  it('recusa pedidos de outros sites (Origin / Sec-Fetch-Site)', async () => {
    expect((await call('GET', '/api/workspace', undefined, { Origin: 'https://evil.example.com' })).status).toBe(403);
    expect((await call('GET', '/api/workspace', undefined, { Origin: 'null' })).status).toBe(403);
    expect((await call('GET', '/api/workspace', undefined, { Origin: `http://localhost:9999` })).status).toBe(403);
    expect((await call('GET', '/api/workspace', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await call('GET', '/api/workspace', undefined, { Origin: `http://127.0.0.1:${port}` })).status).toBe(200);
  });

  it('exige JSON nos pedidos com corpo', async () => {
    const reply = await call('POST', '/api/import', undefined, { 'Content-Type': 'text/plain' });
    expect(reply.status).toBe(415);
  });

  it('recusa nomes de ficheiro com caminhos', async () => {
    expect((await call('GET', '/api/files/system/..%2F..%2Fsegredo.json')).status).toBe(400);
    expect((await call('GET', '/api/files/system/a%5Cb.json')).status).toBe(400);
    expect((await call('POST', '/api/files/system', { doc: createSystem({ name: 'x' }), filename: '../fora.json' })).status).toBe(400);
  });

  it('tipo de ficheiro desconhecido e endereços desconhecidos dão 404; métodos errados dão 405', async () => {
    expect((await call('GET', '/api/files/outra/x.json')).status).toBe(404);
    expect((await call('GET', '/api/nada')).status).toBe(404);
    expect((await call('DELETE', '/api/workspace')).status).toBe(405);
  });

  it('não responde a caminhos fora de /api', async () => {
    const reply = await call('GET', '/qualquer-coisa');
    expect(reply.status).toBe(404);
    expect(reply.json).toBe('fora da API');
  });
});

describe('API — eliminar', () => {
  it('DELETE move o ficheiro para a reciclagem, que fica recuperável, e some da lista', async () => {
    const { filename } = await createSystemFile('Para apagar');
    const before = (await call('GET', `/api/files/system/${filename}`)).json.text;
    const reply = await call('DELETE', `/api/files/system/${filename}`);
    expect(reply.status).toBe(200);
    expect(reply.json.tableTrashed).toBe(false);
    expect((await call('GET', '/api/workspace')).json.systems).toEqual([]);
    expect(await fs.readFile(path.join(root, '.trash', 'system', reply.json.trashedAs), 'utf8')).toBe(before);
    expect((await call('GET', `/api/files/system/${filename}`)).status).toBe(404);
    expect((await call('DELETE', `/api/files/system/${filename}`)).status).toBe(404); // já não existe
  });

  it('eliminar uma campanha leva o estado da mesa ao vivo; um sistema não mexe nas mesas', async () => {
    const doc = createCampaign({ name: 'Noite' });
    const created = (await call('POST', '/api/files/campaign', { doc })).json;
    await fs.mkdir(path.join(root, 'tables'), { recursive: true });
    await fs.writeFile(path.join(root, 'tables', `${doc.id}.table.json`), '{"mesa":true}');
    const reply = await call('DELETE', `/api/files/campaign/${created.filename}`);
    expect(reply.json.tableTrashed).toBe(true);
    await expect(fs.access(path.join(root, 'tables', `${doc.id}.table.json`))).rejects.toThrow();
    expect(await fs.readdir(path.join(root, '.trash', 'tables'))).toHaveLength(1);
  });

  it('elimina também ficheiros partidos ou de outro tipo (para o utilizador limpar a pasta)', async () => {
    await fs.writeFile(path.join(store.dirOf('system'), 'partido.system.json'), '{ "kind": ');
    expect((await call('DELETE', '/api/files/system/partido.system.json')).status).toBe(200);
    expect(await store.listNames('system')).toEqual([]);
  });

  it('recusa nomes com caminhos e tipos desconhecidos', async () => {
    expect((await call('DELETE', '/api/files/system/..%2F..%2Fx.json')).status).toBe(400);
    expect((await call('DELETE', '/api/files/outra/x.json')).status).toBe(404);
  });
});

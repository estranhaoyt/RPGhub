import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { etagOf, FileStore, StoreError } from './fileStore';

let root: string;
let store: FileStore;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'rpg-gestor-'));
  store = new FileStore(root, { backupsKeep: 3 });
  await store.init();
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const rejects = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).code).toBe(code);
  return error as StoreError;
};

describe('FileStore — criar e ler', () => {
  it('cria as pastas e devolve exatamente o que foi escrito, com um ETag coerente', async () => {
    const { etag } = await store.create('system', 'a.system.json', '{"x":1}\n');
    expect(await store.read('system', 'a.system.json')).toMatchObject({ text: '{"x":1}\n', etag });
    expect(etag).toBe(etagOf('{"x":1}\n'));
  });

  it('create nunca substitui um ficheiro existente', async () => {
    await store.create('system', 'a.system.json', 'original');
    await rejects(store.create('system', 'a.system.json', 'outro'), 'exists');
    expect((await store.read('system', 'a.system.json')).text).toBe('original');
  });

  it('createUnique acrescenta -2, -3 em vez de falhar ou substituir', async () => {
    const names = [];
    for (let i = 0; i < 3; i++) names.push((await store.createUnique('campaign', 'noite.campaign.json', `v${i}`)).filename);
    expect(names).toEqual(['noite.campaign.json', 'noite-2.campaign.json', 'noite-3.campaign.json']);
    expect((await store.read('campaign', 'noite.campaign.json')).text).toBe('v0');
  });

  it('ler um ficheiro inexistente dá not-found', async () => {
    await rejects(store.read('system', 'nada.system.json'), 'not-found');
  });

  it('listNames ignora temporários, pastas e ficheiros que não são .json', async () => {
    await store.create('system', 'ok.system.json', '{}');
    await fs.writeFile(path.join(store.dirOf('system'), 'ok.system.json.abc123.tmp'), 'lixo');
    await fs.writeFile(path.join(store.dirOf('system'), 'notas.txt'), 'x');
    await fs.mkdir(path.join(store.dirOf('system'), 'subpasta.json'));
    expect(await store.listNames('system')).toEqual(['ok.system.json']);
  });
});

describe('FileStore — gravar com segurança', () => {
  it('grava, devolve novo ETag e não deixa temporários', async () => {
    const { etag } = await store.create('system', 'c.system.json', 'v1');
    const next = await store.write('system', 'c.system.json', 'v2', etag);
    expect(next.etag).toBe(etagOf('v2'));
    expect((await store.read('system', 'c.system.json')).text).toBe('v2');
    expect((await fs.readdir(store.dirOf('system'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('recusa gravar por cima de alterações feitas fora da app (conflito) e não toca no ficheiro', async () => {
    const { etag } = await store.create('system', 'c.system.json', 'v1');
    await fs.writeFile(path.join(store.dirOf('system'), 'c.system.json'), 'editado à mão');
    const error = await rejects(store.write('system', 'c.system.json', 'v2', etag), 'conflict');
    expect(error.status).toBe(409);
    expect(error.details.currentEtag).toBe(etagOf('editado à mão'));
    expect((await store.read('system', 'c.system.json')).text).toBe('editado à mão');
    expect((await fs.readdir(store.dirOf('system'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('guardar a seguir a um conflito, com o ETag atual, preserva a versão externa nas cópias de segurança', async () => {
    const { etag } = await store.create('system', 'c.system.json', 'v1');
    await fs.writeFile(path.join(store.dirOf('system'), 'c.system.json'), 'versão externa');
    const conflict = await rejects(store.write('system', 'c.system.json', 'v2', etag), 'conflict');
    await store.write('system', 'c.system.json', 'v2', conflict.details.currentEtag as string);
    const backups = await store.listBackups('system', 'c.system.json');
    expect(await store.readBackup('system', 'c.system.json', backups[0]!.id)).toBe('versão externa');
  });

  it('gravar um ficheiro que entretanto desapareceu dá not-found (nunca o recria em silêncio)', async () => {
    const { etag } = await store.create('system', 'c.system.json', 'v1');
    await fs.rm(path.join(store.dirOf('system'), 'c.system.json'));
    await rejects(store.write('system', 'c.system.json', 'v2', etag), 'not-found');
    expect(await store.listNames('system')).toEqual([]);
  });

  it('duas gravações simultâneas com a mesma base: uma ganha, a outra é conflito', async () => {
    const { etag } = await store.create('system', 'c.system.json', 'v0');
    const results = await Promise.allSettled([
      store.write('system', 'c.system.json', 'A', etag),
      store.write('system', 'c.system.json', 'B', etag),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(['A', 'B']).toContain((await store.read('system', 'c.system.json')).text);
  });
});

describe('FileStore — cópias de segurança', () => {
  it('cada gravação guarda a versão anterior; só ficam as N mais recentes', async () => {
    let { etag } = await store.create('campaign', 's.campaign.json', 'v0');
    for (let i = 1; i <= 6; i++) etag = (await store.write('campaign', 's.campaign.json', `v${i}`, etag)).etag;
    const backups = await store.listBackups('campaign', 's.campaign.json');
    expect(backups).toHaveLength(3);
    const contents = await Promise.all(backups.map((b) => store.readBackup('campaign', 's.campaign.json', b.id)));
    expect(contents).toEqual(['v5', 'v4', 'v3']); // mais recente primeiro; v0..v2 foram podadas
  });

  it('não há cópias de segurança de ficheiros nunca substituídos', async () => {
    await store.create('campaign', 's.campaign.json', 'v0');
    expect(await store.listBackups('campaign', 's.campaign.json')).toEqual([]);
  });

  it('com o relógio parado (mesmo milissegundo) a ordem e a poda continuam corretas: ficam as mais recentes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00.123Z'));
    try {
      let { etag } = await store.create('campaign', 's.campaign.json', 'v0');
      for (let i = 1; i <= 6; i++) etag = (await store.write('campaign', 's.campaign.json', `v${i}`, etag)).etag;
      const backups = await store.listBackups('campaign', 's.campaign.json');
      const contents = await Promise.all(backups.map((b) => store.readBackup('campaign', 's.campaign.json', b.id)));
      expect(contents).toEqual(['v5', 'v4', 'v3']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gravações no mesmo milissegundo não se sobrepõem nas cópias', async () => {
    let { etag } = await store.create('campaign', 's.campaign.json', 'v0');
    for (let i = 1; i <= 3; i++) etag = (await store.write('campaign', 's.campaign.json', `v${i}`, etag)).etag;
    const ids = (await store.listBackups('campaign', 's.campaign.json')).map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('FileStore — confinamento de caminhos', () => {
  it('recusa nomes que tentam sair da pasta', async () => {
    for (const bad of ['../fora.json', '..\\fora.json', 'a/b.json', '/etc/passwd.json', 'con.json', '.oculto.json']) {
      await rejects(store.read('system', bad), 'bad-name');
      await rejects(store.create('system', bad, 'x'), 'bad-name');
    }
    expect(await fs.readdir(root)).not.toContain('fora.json');
  });

  it('recusa identificadores de cópia de segurança inválidos', async () => {
    await rejects(store.readBackup('system', 'a.system.json', '../../../etc/passwd'), 'bad-name');
  });
});

describe('FileStore — eliminar (reciclagem)', () => {
  it('move para .trash/<tipo>/ com o conteúdo intacto; deixa de aparecer na lista', async () => {
    await store.create('system', 'a.system.json', 'conteudo-a');
    await store.create('system', 'b.system.json', 'conteudo-b');
    const { trashedAs } = await store.trash('system', 'a.system.json');
    expect(await store.listNames('system')).toEqual(['b.system.json']);
    expect(trashedAs.endsWith('-a.system.json')).toBe(true);
    expect(await fs.readFile(path.join(root, '.trash', 'system', trashedAs), 'utf8')).toBe('conteudo-a');
  });

  it('eliminar duas vezes o mesmo nome (recriado) nunca sobrepõe o que já estava na reciclagem', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00.123Z'));
    try {
      const names: string[] = [];
      for (const content of ['primeiro', 'segundo']) {
        await store.create('campaign', 'x.campaign.json', content);
        names.push((await store.trash('campaign', 'x.campaign.json')).trashedAs);
      }
      expect(new Set(names).size).toBe(2);
      expect(await Promise.all(names.map((n) => fs.readFile(path.join(root, '.trash', 'campaign', n), 'utf8')))).toEqual(['primeiro', 'segundo']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ficheiro inexistente → not-found; nomes perigosos → bad-name; as cópias de segurança ficam', async () => {
    await rejects(store.trash('system', 'nada.system.json'), 'not-found');
    await rejects(store.trash('system', '../fora.json'), 'bad-name');
    let { etag } = await store.create('system', 'c.system.json', 'v0');
    await store.write('system', 'c.system.json', 'v1', etag);
    await store.trash('system', 'c.system.json');
    expect(await store.listBackups('system', 'c.system.json')).toHaveLength(1);
  });

  it('trashAux move o estado da mesa e devolve false se não existir', async () => {
    await fs.mkdir(path.join(root, 'tables'), { recursive: true });
    await fs.writeFile(path.join(root, 'tables', 'camp_1.table.json'), 'mesa');
    expect(await store.trashAux('tables', 'camp_1.table.json')).toBe(true);
    expect(await store.trashAux('tables', 'camp_1.table.json')).toBe(false);
    await rejects(store.trashAux('tables', '../x.table.json'), 'bad-name');
  });
});

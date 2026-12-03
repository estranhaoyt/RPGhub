import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addObject, createMap, paintTerrain, serializeMapProject } from '../core/mapmaker/model';
import { MapStore } from './mapStore';

let root: string;
let store: MapStore;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mapstore-'));
  store = new MapStore(root);
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('MapStore', () => {
  it('lista vazia quando a pasta não existe', async () => {
    expect(await store.list()).toEqual([]);
    expect(await store.get('nada')).toBeNull();
  });

  it('guarda, lê, lista e apaga (para a reciclagem)', async () => {
    let p = createMap({ id: 'm1', name: 'Vale', width: 20, height: 15 });
    p = paintTerrain(p, 3, 3, 6, 2);
    p = addObject(p, { type: 'tree', x: 5, y: 5, id: 'o1' });
    await store.put('m1', JSON.parse(serializeMapProject(p)));
    const got = await store.get('m1');
    expect(got?.name).toBe('Vale');
    expect(got?.ground).toEqual(p.ground);
    expect(got?.objects).toHaveLength(1);
    expect(await store.list()).toMatchObject([{ id: 'm1', name: 'Vale', mode: '2d', width: 20, height: 15 }]);
    expect(await fs.readdir(path.join(root, 'mapas'))).toEqual(['m1.json']);
    expect(await store.delete('m1')).toBe(true);
    expect(await store.delete('m1')).toBe(false);
    expect(await store.get('m1')).toBeNull();
    expect((await fs.readdir(path.join(root, '.trash', 'mapas'))).length).toBe(1);
  });

  it('o id do endereço manda sobre o id do conteúdo', async () => {
    const saved = await store.put('abc', JSON.parse(serializeMapProject(createMap({ id: 'outro' }))));
    expect(saved.id).toBe('abc');
    expect((await store.list())[0]!.id).toBe('abc');
  });

  it('recusa ids inseguros (travessia de pastas, maiúsculas, vazios, longos)', async () => {
    const good = JSON.parse(serializeMapProject(createMap()));
    for (const id of ['../x', '..', '../../etc/passwd', 'a/b', 'a\\b', '', 'A', 'x.json', 'a b', '\0', 'x'.repeat(65), '/abs']) {
      await expect(store.put(id, good)).rejects.toMatchObject({ code: 'bad-name' });
      await expect(store.get(id)).rejects.toMatchObject({ code: 'bad-name' });
      await expect(store.delete(id)).rejects.toMatchObject({ code: 'bad-name' });
    }
    expect(await fs.readdir(root)).toEqual([]); // nada foi criado
  });

  it('recusa mapas inválidos e demasiado grandes; ficheiros danificados dão erro e saem da lista', async () => {
    await expect(store.put('m2', { lixo: true })).rejects.toMatchObject({ status: 400 });
    await expect(store.put('m2', null)).rejects.toMatchObject({ status: 400 });
    const big = JSON.parse(serializeMapProject(createMap({ width: 200, height: 200 })));
    big.objects = Array.from({ length: 5000 }, (_, i) => ({ id: `o${i}`, type: 'tree', x: 1, y: 1, rot: 0, scale: 1, nota: 'x'.repeat(10) }));
    await expect(store.put('grande', big)).resolves.toBeDefined(); // cabe (≈1 MB): campos extra são descartados
    await fs.writeFile(path.join(root, 'mapas', 'partido.json'), '{ isto nao e json');
    await fs.writeFile(path.join(root, 'mapas', 'Estranho.json'), '{}');
    await fs.writeFile(path.join(root, 'mapas', 'leia-me.txt'), 'x');
    await expect(store.get('partido')).rejects.toMatchObject({ code: 'io', status: 422 });
    expect((await store.list()).map((m) => m.id)).toEqual(['grande']);
  });

  it('não deixa ficheiros temporários e cada gravação substitui a anterior', async () => {
    await store.put('m3', JSON.parse(serializeMapProject(createMap({ name: 'A' }))));
    await store.put('m3', JSON.parse(serializeMapProject(createMap({ name: 'B' }))));
    expect((await store.get('m3'))?.name).toBe('B');
    expect(await fs.readdir(path.join(root, 'mapas'))).toEqual(['m3.json']);
  });
});

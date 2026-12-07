import { describe, expect, it } from 'vitest';
import { checkCampaignAgainstSystem, checkCharacterFile, parseCharacterFile, slugId } from './characterfile';
import { buildZip, fileOf, readZip, textOf } from './zip';

const system = {
  meta: { name: 'Sistema X' },
  collections: {
    a: { label: 'Atributos', role: 'attributes', entries: [{ id: 'forca', name: 'Força' }] },
    s: { label: 'Perícias', role: 'skills', entries: [{ id: 'atletismo', name: 'Atletismo' }] },
    e: { label: 'Espécies', role: 'species', entries: [{ id: 'anao', name: 'Anão' }] },
    i: { label: 'Itens', role: 'items', entries: [{ id: 'espada', name: 'Espada' }] },
  },
};
const file = (character: object, sys = 'sys_x') => ({ kind: 'rpg-character', formatVersion: 2, id: 'brynn', systemRef: { id: sys, name: 'Sistema X' }, character: { name: 'Brynn', ...character } });

describe('ficheiro de ficha', () => {
  it('aceita uma ficha compatível e recusa a de outro sistema ou com coisas que não existem', () => {
    const ok = parseCharacterFile(file({ species: 'anao', attributes: [{ ref: 'forca', value: 3 }], inventory: [{ itemRef: 'espada' }], skills: [{ name: 'Lábia' }] }));
    expect('file' in ok && checkCharacterFile(ok.file, system, 'sys_x')).toEqual([]);
    const other = parseCharacterFile(file({}, 'sys_y'));
    expect('file' in other && checkCharacterFile(other.file, system, 'sys_x')[0]).toContain('não de Sistema X');
    const bad = parseCharacterFile(file({ species: 'elfo', skills: [{ ref: 'furtividade' }] }));
    const errs = 'file' in bad ? checkCharacterFile(bad.file, system, 'sys_x') : [];
    expect(errs).toHaveLength(2);
    expect(errs.join(' ')).toContain('Espécie «elfo»');
  });
  it('recusa ficheiros que não são fichas', () => {
    expect('error' in parseCharacterFile({ kind: 'rpg-campaign' })).toBe(true);
    expect('error' in parseCharacterFile(file({ name: '' }))).toBe(true);
  });
  it('campanha: mesmo sistema e fichas compatíveis', () => {
    const camp = { systemRef: { id: 'sys_x' }, characters: [{ name: 'A', class: 'mago' }] };
    expect(checkCampaignAgainstSystem(camp, system, 'sys_x')).toHaveLength(1);
    expect(checkCampaignAgainstSystem({ ...camp, systemRef: { id: 'sys_z', name: 'Z' } }, system, 'sys_x')[0]).toContain('não de Sistema X');
    expect(checkCampaignAgainstSystem({ characters: [] }, system, 'sys_x')[0]).toContain('não diz');
  });
  it('slugId', () => expect(slugId('Brynn Pedraferro!')).toBe('brynn-pedraferro'));
});

describe('zip', () => {
  it('escreve e lê de volta, com acentos', async () => {
    const zip = buildZip([fileOf('campanha.json', '{"a":"ação"}'), fileOf('fichas/brynn.character.json', 'olá')]);
    const back = await readZip(zip);
    expect(back.map((f) => f.name)).toEqual(['campanha.json', 'fichas/brynn.character.json']);
    expect(textOf(back[0]!)).toBe('{"a":"ação"}');
  });
  it('recusa lixo e caminhos perigosos', async () => {
    await expect(readZip(new Uint8Array([1, 2, 3]))).rejects.toThrow(/zip/);
    await expect(readZip(buildZip([fileOf('../fora.json', 'x')]))).rejects.toThrow(/inseguro/);
  });
});

import { addCharacterToCampaign } from './characterfile';
describe('juntar ficha a campanha', () => {
  const system = { collections: { a: { role: 'attributes', entries: [{ id: 'str' }] } } };
  const mk = (sysId: string, attr = 'str', name = 'Ana') => ({ kind: 'rpg-character', formatVersion: 2, id: 'x', systemRef: { id: sysId }, character: { name, attributes: [{ ref: attr, value: 1 }] } }) as never;
  const camp = { systemRef: { id: 's1' }, characters: [{ id: 'pc_1', name: 'Ana' }] };
  it('acrescenta com id e nome novos', () => {
    const r = addCharacterToCampaign(camp, mk('s1'), system, 5);
    expect('campaign' in r).toBe(true);
    if ('campaign' in r) {
      const list = r.campaign.characters as Array<{ id: string; name: string }>;
      expect(list).toHaveLength(2);
      expect(list[1]!.name).toBe('Ana (2)');
      expect(list[1]!.id).not.toBe('pc_1');
    }
  });
  it('recusa outro sistema, itens que não existem e campanha sem sistema', () => {
    expect('problems' in addCharacterToCampaign(camp, mk('s2'), system)).toBe(true);
    expect('problems' in addCharacterToCampaign(camp, mk('s1', 'zzz'), system)).toBe(true);
    expect('problems' in addCharacterToCampaign({ characters: [] }, mk('s1'), system)).toBe(true);
  });
});

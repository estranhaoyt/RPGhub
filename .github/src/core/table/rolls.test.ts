import { describe, expect, it } from 'vitest';
import { rollWithManual, sheetValue, testsOf, unarmedOf, weaponsOf, withBonus } from './rolls';
import type { Sheet, SheetCollection } from './types';

const collections: SheetCollection[] = [
  { key: 'atributos', label: 'Atributos', role: 'attributes', entries: [{ id: 'forca', name: 'Força' }, { id: 'carisma', name: 'Carisma', dice: '1d12' }] },
  { key: 'pericias', label: 'Perícias', role: 'skills', entries: [{ id: 'atletismo', name: 'Atletismo', dice: '1d20', bonusRef: 'forca' }, { id: 'furtividade', name: 'Furtividade' }] },
  { key: 'itens', label: 'Itens', role: 'items', entries: [{ id: 'espada', name: 'Espada Longa', uses: [{ name: 'Golpe', dice: '1d8', bonusRef: 'forca' }, { name: 'Estocada', dice: '1d6' }] }, { id: 'corda', name: 'Corda' }] },
];
const sheet: Sheet = {
  characterId: 'pc_1', playerId: 'p',
  character: {
    attributes: [{ ref: 'forca', value: 2 }, { ref: 'carisma', value: -1 }],
    skills: [{ ref: 'atletismo', value: 3 }, { ref: 'furtividade', value: 0 }, { name: 'Lábia', value: 1 }],
    inventory: [{ id: 'i1', itemRef: 'espada', quantity: 1, equipped: true }, { id: 'i2', itemRef: 'corda', quantity: 2 }],
  },
};

describe('rolagens a partir da ficha', () => {
  it('lê o valor da ficha em atributos e perícias', () => {
    expect(sheetValue(sheet.character, 'forca')).toBe(2);
    expect(sheetValue(sheet.character, 'atletismo')).toBe(3);
    expect(sheetValue(sheet.character, 'nada')).toBeNull();
  });
  it('um atributo rola o dado do sistema com o valor da ficha como bónus', () => {
    const t = testsOf(sheet, collections, '1d20');
    expect(t.find((x) => x.label === 'Carisma')).toMatchObject({ expr: '1d12-1' });
    expect(t.find((x) => x.label === 'Força')).toMatchObject({ expr: '1d20+2' }); // sem dado próprio: usa o padrão do sistema
  });
  it('uma perícia soma o seu valor e o do atributo associado', () => {
    const atletismo = testsOf(sheet, collections, '1d20').find((x) => x.label === 'Atletismo')!;
    expect(atletismo.expr).toBe('1d20+5');
    expect(atletismo.breakdown).toContain('Atletismo +3');
    expect(atletismo.breakdown).toContain('Força +2');
  });
  it('sem bónus não acrescenta nada; linhas só com nome livre também rolam', () => {
    const t = testsOf(sheet, collections, '1d20');
    expect(t.find((x) => x.label === 'Furtividade')!.expr).toBe('1d20');
    expect(t.find((x) => x.label === 'Lábia')!.expr).toBe('1d20+1');
  });
  it('só os itens com «usos» são armas; cada uso traz o seu dado e o bónus da ficha', () => {
    const w = weaponsOf(sheet, collections);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ itemName: 'Espada Longa', equipped: true, quantity: 1 });
    expect(w[0]!.uses.map((u) => [u.use, u.expr])).toEqual([['Golpe', '1d8+2'], ['Estocada', '1d6']]);
    expect(w[0]!.uses[0]!.label).toBe('Espada Longa — Golpe');
  });
  it('o bónus manual soma-se ao da ficha', () => {
    expect(rollWithManual({ label: 'x', expr: '1d8+2', breakdown: '' }, 3)).toBe('1d8+5');
    expect(rollWithManual({ label: 'x', expr: '1d8+2', breakdown: '' }, -2)).toBe('1d8');
    expect(rollWithManual({ label: 'x', expr: '1d20', breakdown: '' }, -1)).toBe('1d20-1');
    expect(withBonus('2d6', 0)).toBe('2d6');
  });
});

describe('mãos e vários bónus', () => {
  it('ataque com as mãos usa o dado e os atributos do sistema; sem dado não existe', () => {
    expect(unarmedOf(sheet, collections, {})).toBeNull();
    const u = unarmedOf(sheet, collections, { unarmedDice: '1d4', unarmedRefs: ['forca', 'atletismo'] })!;
    expect(u.expr).toBe('1d4+5'); // Força 2 + Atletismo 3
    expect(u.use).toBe('Mãos');
  });
  it('uma forma de usar pode somar vários atributos e perícias', () => {
    const cols = collections.map((c) => (c.role === 'items' ? { ...c, entries: [{ id: 'espada', name: 'Espada', uses: [{ name: 'Golpe', dice: '1d8', bonusRef: 'forca', bonusRef2: 'atletismo', bonusRef3: 'carisma' }] }] } : c));
    expect(weaponsOf(sheet, cols)[0]!.uses[0]!.expr).toBe('1d8+4'); // 2 + 3 − 1
  });
});
